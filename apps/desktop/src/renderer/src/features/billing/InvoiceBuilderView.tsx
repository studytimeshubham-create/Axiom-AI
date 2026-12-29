import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowLeft,
  Info,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import {
  calculateDocumentTax,
  formatBpsRate,
  formatMilliQty,
  formatPaiseToInr,
  INDIAN_GST_SLABS_BPS,
  INDIAN_STATES,
  ITEM_UNITS,
  paiseToDecimalString,
  parseQtyToMilli,
  parseRupeesToPaise,
  type DiscountType,
  type ItemUnit,
  type ItemWithStockDto,
  type PaymentMode,
  type SalesDocType,
  type SalesDocumentDto,
} from '@axiom/shared';

interface DraftLine {
  key: string;
  itemId: string | null;
  description: string;
  hsnSac: string;
  qtyStr: string;
  unit: ItemUnit;
  priceStr: string;
  discountType: DiscountType;
  discountStr: string;
  gstRateBps: number;
  cessRateBps: number;
  taxInclusive: boolean;
}

interface InvoiceBuilderViewProps {
  initialDocType?: SalesDocType;
  prefillFromCreditNoteSource?: SalesDocumentDto | null;
  onCancel: () => void;
  onSaved: (doc: SalesDocumentDto) => void;
}

function createEmptyLine(defaultGstBps: number): DraftLine {
  return {
    key: `line_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    itemId: null,
    description: '',
    hsnSac: '',
    qtyStr: '1',
    unit: 'PCS',
    priceStr: '',
    discountType: 'FLAT',
    discountStr: '0',
    gstRateBps: defaultGstBps,
    cessRateBps: 0,
    taxInclusive: false,
  };
}

const MODES: PaymentMode[] = ['CASH', 'UPI', 'BANK', 'CHEQUE'];

export function InvoiceBuilderView({
  initialDocType,
  prefillFromCreditNoteSource,
  onCancel,
  onSaved,
}: InvoiceBuilderViewProps) {
  const queryClient = useQueryClient();

  const { data: workspace } = useQuery({
    queryKey: ['workspace'],
    queryFn: () => window.axiom.workspace.get(),
  });

  const { data: parties = [] } = useQuery({
    queryKey: ['khata', 'parties', 'billing-select'],
    queryFn: () => window.axiom.khata.listParties({ partyType: 'ALL', limit: 300 }),
  });

  const isRegularGst = workspace?.taxpayerType === 'REGULAR_GST';
  const defaultDocType: SalesDocType =
    prefillFromCreditNoteSource
      ? 'CREDIT_NOTE'
      : initialDocType ?? (isRegularGst ? 'TAX_INVOICE' : 'BILL_OF_SUPPLY');

  const [docType, setDocType] = useState<SalesDocType>(defaultDocType);
  const [docDateStr, setDocDateStr] = useState(() => new Date().toISOString().slice(0, 10));
  const [partyId, setPartyId] = useState<string>(prefillFromCreditNoteSource?.partyId ?? '');
  const [walkInName, setWalkInName] = useState(
    prefillFromCreditNoteSource && !prefillFromCreditNoteSource.partyId
      ? prefillFromCreditNoteSource.partyName
      : '',
  );
  const [placeOfSupply, setPlaceOfSupply] = useState<string>(
    prefillFromCreditNoteSource?.placeOfSupplyState ?? workspace?.stateCode ?? '24',
  );
  const [isRcm, setIsRcm] = useState(false);
  const [applyRoundOff, setApplyRoundOff] = useState(true);
  const [settlementMode, setSettlementMode] = useState<'FULL' | 'PARTIAL' | 'CREDIT'>(
    prefillFromCreditNoteSource ? 'CREDIT' : 'FULL',
  );
  const [partialPaidStr, setPartialPaidStr] = useState('');
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('CASH');
  const [paymentRef, setPaymentRef] = useState('');
  const [notes, setNotes] = useState(
    prefillFromCreditNoteSource
      ? `Sales return against ${prefillFromCreditNoteSource.docNumber}`
      : '',
  );
  const [lines, setLines] = useState<DraftLine[]>(() => {
    if (prefillFromCreditNoteSource) {
      return prefillFromCreditNoteSource.lines.map((l, idx) => ({
        key: `cn_${idx}_${l.id}`,
        itemId: l.itemId,
        description: l.description,
        hsnSac: l.hsnSac,
        qtyStr: formatMilliQty(l.qtyMilli),
        unit: l.unit,
        priceStr: paiseToDecimalString(l.unitPricePaise),
        discountType: l.discountType,
        discountStr:
          l.discountType === 'PERCENT'
            ? String(l.discountValue / 100)
            : paiseToDecimalString(l.discountValue),
        gstRateBps: l.gstRateBps,
        cessRateBps: l.cessRateBps,
        taxInclusive: l.taxInclusive,
      }));
    }
    return [createEmptyLine(isRegularGst ? 1800 : 0)];
  });

  // Autocomplete dropdown state for active line
  const [activeAutocompleteRow, setActiveAutocompleteRow] = useState<string | null>(null);
  const [autocompleteResults, setAutocompleteResults] = useState<ItemWithStockDto[]>([]);
  const [formError, setFormError] = useState<string | null>(null);

  const selectedParty = parties.find((p) => p.id === partyId) ?? null;

  useEffect(() => {
    if (selectedParty) {
      setPlaceOfSupply(selectedParty.stateCode);
    } else if (workspace) {
      setPlaceOfSupply(workspace.stateCode);
    }
  }, [selectedParty?.id, selectedParty?.stateCode, workspace?.stateCode]);

  const parsedTaxPreview = useMemo(() => {
    try {
      const taxLines = lines.map((l) => {
        const qtyMilli = Math.max(1, parseQtyToMilli(l.qtyStr || '1'));
        const unitPricePaise = Math.max(0, parseRupeesToPaise(l.priceStr || '0'));
        const discountValue =
          l.discountType === 'PERCENT'
            ? Math.max(0, Math.round(Number(l.discountStr || '0') * 100))
            : Math.max(0, parseRupeesToPaise(l.discountStr || '0'));
        return {
          qtyMilli,
          unitPricePaise,
          discountType: l.discountType,
          discountValue,
          gstRateBps: l.gstRateBps,
          cessRateBps: l.cessRateBps,
          taxInclusive: l.taxInclusive,
        };
      });

      return calculateDocumentTax({
        taxpayerType: workspace?.taxpayerType ?? 'REGULAR_GST',
        docType,
        businessStateCode: workspace?.stateCode ?? '24',
        placeOfSupplyStateCode: placeOfSupply,
        isRcm,
        applyRoundOff,
        lines: taxLines,
      });
    } catch {
      return null;
    }
  }, [lines, workspace?.taxpayerType, workspace?.stateCode, docType, placeOfSupply, isRcm, applyRoundOff]);

  const grandTotalPaise = parsedTaxPreview?.grandTotalPaise ?? 0;
  let effectivePaidPaise = 0;
  if (docType !== 'ESTIMATE' && docType !== 'CREDIT_NOTE') {
    if (settlementMode === 'FULL') {
      effectivePaidPaise = grandTotalPaise;
    } else if (settlementMode === 'PARTIAL') {
      try {
        effectivePaidPaise = Math.min(grandTotalPaise, Math.max(0, parseRupeesToPaise(partialPaidStr || '0')));
      } catch {
        effectivePaidPaise = 0;
      }
    }
  }
  const balanceDuePaise =
    docType === 'ESTIMATE' || docType === 'CREDIT_NOTE'
      ? 0
      : Math.max(0, grandTotalPaise - effectivePaidPaise);

  async function handleDescriptionChange(rowKey: string, value: string) {
    setLines((prev) =>
      prev.map((l) => (l.key === rowKey ? { ...l, description: value, itemId: null } : l)),
    );
    setActiveAutocompleteRow(rowKey);
    if (value.trim().length >= 1) {
      const results = await window.axiom.inventory.searchAutocomplete({
        query: value,
        limit: 8,
      });
      setAutocompleteResults(results);
    } else {
      setAutocompleteResults([]);
    }
  }

  function applyAutocompleteItem(rowKey: string, item: ItemWithStockDto) {
    setLines((prev) =>
      prev.map((l) =>
        l.key === rowKey
          ? {
              ...l,
              itemId: item.id,
              description: item.name,
              hsnSac: item.hsnSac,
              unit: item.unit,
              priceStr: paiseToDecimalString(item.salePricePaise),
              gstRateBps: isRegularGst ? item.gstRateBps : 0,
              cessRateBps: isRegularGst ? item.cessRateBps : 0,
              taxInclusive: item.taxInclusive,
            }
          : l,
      ),
    );
    setActiveAutocompleteRow(null);
    setAutocompleteResults([]);
  }

  const saveMutation = useMutation({
    mutationFn: () => {
      const validLines = lines
        .filter((l) => l.description.trim().length > 0)
        .map((l) => ({
          itemId: l.itemId,
          description: l.description.trim(),
          hsnSac: l.hsnSac.trim(),
          qtyMilli: parseQtyToMilli(l.qtyStr || '1'),
          unit: l.unit,
          unitPricePaise: parseRupeesToPaise(l.priceStr || '0'),
          discountType: l.discountType,
          discountValue:
            l.discountType === 'PERCENT'
              ? Math.max(0, Math.round(Number(l.discountStr || '0') * 100))
              : Math.max(0, parseRupeesToPaise(l.discountStr || '0')),
          gstRateBps: l.gstRateBps,
          cessRateBps: l.cessRateBps,
          taxInclusive: l.taxInclusive,
        }));

      if (validLines.length === 0) {
        throw new Error('Add at least one line item with a description.');
      }

      const docDate = docDateStr ? new Date(`${docDateStr}T12:00:00`).getTime() : Date.now();
      return window.axiom.billing.createDocument({
        docType,
        docDate,
        partyId: partyId || null,
        walkInPartyName: partyId ? undefined : walkInName.trim() || 'Walk-in Cash Customer',
        placeOfSupplyState: placeOfSupply,
        isRcm: isRegularGst ? isRcm : false,
        applyRoundOff,
        sourceDocId: prefillFromCreditNoteSource?.id ?? null,
        amountPaidPaise: effectivePaidPaise,
        paymentMode,
        paymentReferenceNo: paymentRef,
        notes,
        lines: validLines,
      });
    },
    onSuccess: (doc) => {
      void queryClient.invalidateQueries({ queryKey: ['billing'] });
      void queryClient.invalidateQueries({ queryKey: ['khata'] });
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      onSaved(doc);
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : 'Failed to save document';
      setFormError(msg.replace(/^Error invoking remote method '[^']+':\s*/, ''));
    },
  });

  // Keyboard shortcuts: F2 Save, Esc Cancel
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'F2') {
        e.preventDefault();
        if (!saveMutation.isPending) {
          setFormError(null);
          saveMutation.mutate();
        }
      } else if (e.key === 'Escape' && !activeAutocompleteRow) {
        e.preventDefault();
        onCancel();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeAutocompleteRow, onCancel, saveMutation]);

  const availableDocTypes: Array<{ id: SalesDocType; label: string }> = isRegularGst
    ? [
        { id: 'TAX_INVOICE', label: 'Tax Invoice' },
        { id: 'BILL_OF_SUPPLY', label: 'Bill of Supply' },
        { id: 'ESTIMATE', label: 'Estimate / Quote' },
        { id: 'CREDIT_NOTE', label: 'Credit Note (Return)' },
        { id: 'DEBIT_NOTE', label: 'Debit Note' },
      ]
    : [
        { id: 'BILL_OF_SUPPLY', label: 'Bill of Supply / Retail Bill' },
        { id: 'ESTIMATE', label: 'Estimate / Quote' },
        { id: 'CREDIT_NOTE', label: 'Credit Note (Return)' },
        { id: 'DEBIT_NOTE', label: 'Debit Note' },
      ];

  const showGstCols = isRegularGst && docType !== 'BILL_OF_SUPPLY';
  const isInterstate = (workspace?.stateCode ?? '24') !== placeOfSupply;

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    saveMutation.mutate();
  }

  return (
    <form onSubmit={handleSubmit} className="mx-auto max-w-6xl space-y-5 p-6">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="flex h-10 w-10 items-center justify-center rounded-full border border-outline-variant bg-surface-container-low text-on-surface hover:bg-surface-container-high"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div>
            <h2 className="text-xl font-semibold text-on-surface">
              {prefillFromCreditNoteSource
                ? `Credit Note against ${prefillFromCreditNoteSource.docNumber}`
                : 'New Sales Document'}
            </h2>
            <p className="text-xs text-on-surface-variant">
              Keyboard shortcuts: <kbd className="rounded bg-surface-container-highest px-1.5 py-0.5 font-mono">F2</kbd> Save ·{' '}
              <kbd className="rounded bg-surface-container-highest px-1.5 py-0.5 font-mono">Esc</kbd> Back
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {showGstCols && (
            <span
              className={`rounded-full px-3 py-1 text-xs font-semibold ${
                isInterstate
                  ? 'bg-tertiary-container text-on-tertiary-container'
                  : 'bg-secondary-container text-on-secondary-container'
              }`}
            >
              {isInterstate ? 'Interstate · IGST' : 'Intrastate · CGST + SGST'}
            </span>
          )}
          <button
            type="submit"
            disabled={saveMutation.isPending}
            className="inline-flex items-center gap-2 rounded-full bg-primary px-5 py-2.5 text-sm font-medium text-on-primary hover:opacity-90 disabled:opacity-60"
          >
            <Save className="h-4 w-4" />
            <span>{saveMutation.isPending ? 'Saving...' : 'Save Bill (F2)'}</span>
          </button>
        </div>
      </div>

      {workspace?.taxpayerType === 'COMPOSITION' && (
        <div className="flex items-center gap-2 rounded-2xl bg-secondary-container px-4 py-2.5 text-xs font-medium text-on-secondary-container">
          <Info className="h-4 w-4 shrink-0" />
          <span>
            Composition taxable person, not eligible to collect tax on supplies (Bill of Supply mode).
          </span>
        </div>
      )}

      {formError && (
        <div className="flex items-start gap-2 rounded-2xl bg-error-container px-4 py-3 text-sm text-on-error-container">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{formError}</span>
        </div>
      )}

      {/* Document Type & Customer Metadata Card */}
      <section className="space-y-4 rounded-3xl border border-outline-variant bg-surface-container-low p-5">
        <div className="flex flex-wrap gap-2">
          {availableDocTypes.map((dt) => (
            <button
              key={dt.id}
              type="button"
              onClick={() => setDocType(dt.id)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                docType === dt.id
                  ? 'bg-primary text-on-primary'
                  : 'border border-outline-variant bg-surface-container text-on-surface hover:bg-surface-container-high'
              }`}
            >
              {dt.label}
            </button>
          ))}
        </div>

        <div className="grid gap-4 md:grid-cols-4">
          <label className="block space-y-1 md:col-span-2">
            <span className="text-xs font-medium text-on-surface-variant">
              Customer Party (Khata)
            </span>
            <select
              value={partyId}
              onChange={(e) => setPartyId(e.target.value)}
              className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none"
            >
              <option value="">Walk-in Cash Customer (No Khata)</option>
              {parties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.phone ? ` · ${p.phone}` : ''}
                  {p.netBalancePaise > 0
                    ? ` (Lena: ${formatPaiseToInr(p.netBalancePaise)})`
                    : ''}
                </option>
              ))}
            </select>
            {!partyId && (
              <input
                type="text"
                value={walkInName}
                onChange={(e) => setWalkInName(e.target.value)}
                placeholder="Optional walk-in customer name"
                className="mt-2 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-1.5 text-xs text-on-surface focus:border-primary focus:outline-none"
              />
            )}
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-on-surface-variant">
              Place of Supply (State)
            </span>
            <select
              value={placeOfSupply}
              onChange={(e) => setPlaceOfSupply(e.target.value)}
              className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none"
            >
              {INDIAN_STATES.map((st) => (
                <option key={st.code} value={st.code}>
                  {st.code} — {st.name}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-on-surface-variant">Bill Date *</span>
            <input
              type="date"
              required
              value={docDateStr}
              onChange={(e) => setDocDateStr(e.target.value)}
              className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none"
            />
          </label>
        </div>

        {showGstCols && (
          <div className="flex flex-wrap items-center gap-5 pt-1 text-xs">
            <label className="flex cursor-pointer items-center gap-2 text-on-surface">
              <input
                type="checkbox"
                checked={isRcm}
                onChange={(e) => setIsRcm(e.target.checked)}
                className="h-4 w-4 accent-primary"
              />
              <span>Reverse Charge Mechanism (RCM)</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-on-surface">
              <input
                type="checkbox"
                checked={applyRoundOff}
                onChange={(e) => setApplyRoundOff(e.target.checked)}
                className="h-4 w-4 accent-primary"
              />
              <span>Auto Round-Off to nearest ₹1</span>
            </label>
          </div>
        )}
      </section>

      {/* Line Items Table with Fast Item Autocomplete */}
      <section className="rounded-3xl border border-outline-variant bg-surface-container-low p-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-on-surface">Line Items</h3>
          <button
            type="button"
            onClick={() => setLines((prev) => [...prev, createEmptyLine(showGstCols ? 1800 : 0)])}
            className="inline-flex items-center gap-1 rounded-full bg-secondary-container px-3.5 py-1.5 text-xs font-semibold text-on-secondary-container hover:opacity-90"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Row
          </button>
        </div>

        <div className="overflow-x-visible">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-outline-variant text-[11px] font-semibold text-on-surface-variant">
                <th className="pb-2 pr-2 w-[28%]">Item / Description (Type to Search)</th>
                <th className="pb-2 px-1.5 w-[9%]">HSN</th>
                <th className="pb-2 px-1.5 w-[9%]">Qty</th>
                <th className="pb-2 px-1.5 w-[9%]">Unit</th>
                <th className="pb-2 px-1.5 w-[12%]">Rate (₹)</th>
                <th className="pb-2 px-1.5 w-[12%]">Discount</th>
                {showGstCols && <th className="pb-2 px-1.5 w-[9%]">GST %</th>}
                <th className="pb-2 pl-2 text-right w-[10%]">Total (₹)</th>
                <th className="pb-2 w-8" />
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {lines.map((line, idx) => {
                const calcLine = parsedTaxPreview?.lines[idx];
                return (
                  <tr key={line.key} className="align-top">
                    <td className="relative py-2.5 pr-2">
                      <input
                        type="text"
                        required
                        value={line.description}
                        onChange={(e) => void handleDescriptionChange(line.key, e.target.value)}
                        onBlur={() => setTimeout(() => setActiveAutocompleteRow(null), 160)}
                        placeholder="Type SKU or item name..."
                        className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-2.5 py-1.5 text-xs text-on-surface focus:border-primary focus:outline-none"
                      />
                      {activeAutocompleteRow === line.key && autocompleteResults.length > 0 && (
                        <div className="absolute top-11 left-0 z-30 w-80 overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-lowest shadow-xl">
                          {autocompleteResults.map((item) => (
                            <button
                              key={item.id}
                              type="button"
                              onMouseDown={() => applyAutocompleteItem(line.key, item)}
                              className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-surface-container-high"
                            >
                              <div className="min-w-0">
                                <div className="truncate font-semibold text-on-surface">
                                  {item.name}
                                </div>
                                <div className="text-[10px] text-on-surface-variant">
                                  Stock: {formatMilliQty(item.currentStockMilli)} {item.unit}
                                  {item.hsnSac ? ` · HSN ${item.hsnSac}` : ''}
                                </div>
                              </div>
                              <div className="shrink-0 tabular-nums font-semibold text-primary">
                                {formatPaiseToInr(item.salePricePaise)}
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                    </td>

                    <td className="py-2.5 px-1.5">
                      <input
                        type="text"
                        maxLength={8}
                        value={line.hsnSac}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((l) =>
                              l.key === line.key
                                ? { ...l, hsnSac: e.target.value.replace(/\D/g, '').slice(0, 8) }
                                : l,
                            ),
                          )
                        }
                        placeholder="HSN"
                        className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-2 py-1.5 font-mono text-xs text-on-surface focus:border-primary focus:outline-none"
                      />
                    </td>

                    <td className="py-2.5 px-1.5">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={line.qtyStr}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((l) =>
                              l.key === line.key ? { ...l, qtyStr: e.target.value } : l,
                            ),
                          )
                        }
                        className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-2 py-1.5 tabular-nums text-xs text-on-surface focus:border-primary focus:outline-none"
                      />
                    </td>

                    <td className="py-2.5 px-1.5">
                      <select
                        value={line.unit}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((l) =>
                              l.key === line.key ? { ...l, unit: e.target.value as ItemUnit } : l,
                            ),
                          )
                        }
                        className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-1.5 py-1.5 text-xs text-on-surface focus:border-primary focus:outline-none"
                      >
                        {ITEM_UNITS.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                    </td>

                    <td className="py-2.5 px-1.5">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={line.priceStr}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((l) =>
                              l.key === line.key ? { ...l, priceStr: e.target.value } : l,
                            ),
                          )
                        }
                        placeholder="0.00"
                        className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-2 py-1.5 tabular-nums text-xs text-on-surface focus:border-primary focus:outline-none"
                      />
                    </td>

                    <td className="py-2.5 px-1.5">
                      <div className="flex gap-1">
                        <input
                          type="text"
                          inputMode="decimal"
                          value={line.discountStr}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((l) =>
                                l.key === line.key ? { ...l, discountStr: e.target.value } : l,
                              ),
                            )
                          }
                          className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-2 py-1.5 tabular-nums text-xs text-on-surface focus:border-primary focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setLines((prev) =>
                              prev.map((l) =>
                                l.key === line.key
                                  ? { ...l, discountType: l.discountType === 'FLAT' ? 'PERCENT' : 'FLAT' }
                                  : l,
                              ),
                            )
                          }
                          title="Toggle ₹ flat vs % discount"
                          className="shrink-0 rounded-xl border border-outline-variant bg-surface-container px-2 text-[11px] font-semibold text-on-surface"
                        >
                          {line.discountType === 'FLAT' ? '₹' : '%'}
                        </button>
                      </div>
                    </td>

                    {showGstCols && (
                      <td className="py-2.5 px-1.5">
                        <select
                          value={line.gstRateBps}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((l) =>
                                l.key === line.key
                                  ? { ...l, gstRateBps: Number(e.target.value) }
                                  : l,
                              ),
                            )
                          }
                          className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-1.5 py-1.5 tabular-nums text-xs text-on-surface focus:border-primary focus:outline-none"
                        >
                          {INDIAN_GST_SLABS_BPS.map((slab) => (
                            <option key={slab} value={slab}>
                              {formatBpsRate(slab)}
                            </option>
                          ))}
                        </select>
                      </td>
                    )}

                    <td className="py-2.5 pl-2 text-right tabular-nums font-semibold text-on-surface">
                      {calcLine ? formatPaiseToInr(calcLine.lineTotalPaise) : '₹0.00'}
                    </td>

                    <td className="py-2.5 pl-1 text-right">
                      {lines.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setLines((prev) => prev.filter((l) => l.key !== line.key))}
                          aria-label="Remove row"
                          className="flex h-7 w-7 items-center justify-center rounded-full text-on-surface-variant hover:bg-payable-container hover:text-payable"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Settlement & Live Tax Totals Grid */}
      <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
        {/* Payment Settlement & Notes */}
        <section className="space-y-4 rounded-3xl border border-outline-variant bg-surface-container-low p-5">
          {docType !== 'ESTIMATE' && docType !== 'CREDIT_NOTE' ? (
            <>
              <h3 className="text-sm font-semibold text-on-surface">Payment Settlement</h3>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'FULL', label: 'Full Paid' },
                    { id: 'PARTIAL', label: 'Partial Paid' },
                    { id: 'CREDIT', label: 'Full Udhar (Credit)' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSettlementMode(opt.id)}
                    className={`rounded-xl border py-2 text-xs font-semibold transition-colors ${
                      settlementMode === opt.id
                        ? 'border-primary bg-primary-container text-on-primary-container'
                        : 'border-outline-variant bg-surface-container text-on-surface-variant'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {settlementMode !== 'CREDIT' && (
                <div className="grid gap-3 sm:grid-cols-3">
                  {settlementMode === 'PARTIAL' && (
                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-on-surface-variant">
                        Amount Received (₹)
                      </span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={partialPaidStr}
                        onChange={(e) => setPartialPaidStr(e.target.value)}
                        placeholder="0.00"
                        className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 tabular-nums text-sm font-semibold text-on-surface focus:border-primary focus:outline-none"
                      />
                    </label>
                  )}

                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-on-surface-variant">Mode</span>
                    <select
                      value={paymentMode}
                      onChange={(e) => setPaymentMode(e.target.value as PaymentMode)}
                      className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none"
                    >
                      {MODES.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-on-surface-variant">
                      UPI / Ref No.
                    </span>
                    <input
                      type="text"
                      value={paymentRef}
                      onChange={(e) => setPaymentRef(e.target.value)}
                      placeholder="Optional"
                      className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none"
                    />
                  </label>
                </div>
              )}
            </>
          ) : (
            <div className="text-xs text-on-surface-variant">
              {docType === 'ESTIMATE'
                ? 'Estimates do not affect Stock or Khata until converted into an Invoice.'
                : 'Credit Notes automatically restore linked SKU stock and credit the Customer Khata.'}
            </div>
          )}

          <label className="block space-y-1">
            <span className="text-xs font-medium text-on-surface-variant">Invoice Notes / Terms</span>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional delivery note or payment terms..."
              className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-xs text-on-surface focus:border-primary focus:outline-none"
            />
          </label>
        </section>

        {/* Live GST Totals Summary */}
        <section className="space-y-2.5 rounded-3xl border border-outline-variant bg-surface-container-low p-5 text-sm">
          <h3 className="text-sm font-semibold text-on-surface">Tax &amp; Total Summary</h3>
          <div className="space-y-1.5 text-xs">
            <div className="flex justify-between">
              <span className="text-on-surface-variant">Subtotal</span>
              <span className="tabular-nums font-medium">
                {formatPaiseToInr(parsedTaxPreview?.subtotalPaise ?? 0)}
              </span>
            </div>
            {(parsedTaxPreview?.discountPaise ?? 0) > 0 && (
              <div className="flex justify-between text-receivable">
                <span>Discount</span>
                <span className="tabular-nums">
                  -{formatPaiseToInr(parsedTaxPreview?.discountPaise ?? 0)}
                </span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-on-surface-variant">Taxable Value</span>
              <span className="tabular-nums font-medium">
                {formatPaiseToInr(parsedTaxPreview?.taxableValuePaise ?? 0)}
              </span>
            </div>

            {showGstCols && !isInterstate && (
              <>
                <div className="flex justify-between">
                  <span className="text-on-surface-variant">CGST</span>
                  <span className="tabular-nums">
                    {formatPaiseToInr(parsedTaxPreview?.cgstPaise ?? 0)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-on-surface-variant">SGST</span>
                  <span className="tabular-nums">
                    {formatPaiseToInr(parsedTaxPreview?.sgstPaise ?? 0)}
                  </span>
                </div>
              </>
            )}

            {showGstCols && isInterstate && (
              <div className="flex justify-between">
                <span className="text-on-surface-variant">IGST</span>
                <span className="tabular-nums">
                  {formatPaiseToInr(parsedTaxPreview?.igstPaise ?? 0)}
                </span>
              </div>
            )}

            {(parsedTaxPreview?.cessPaise ?? 0) > 0 && (
              <div className="flex justify-between">
                <span className="text-on-surface-variant">GST Cess</span>
                <span className="tabular-nums">
                  {formatPaiseToInr(parsedTaxPreview?.cessPaise ?? 0)}
                </span>
              </div>
            )}

            {(parsedTaxPreview?.roundOffPaise ?? 0) !== 0 && (
              <div className="flex justify-between">
                <span className="text-on-surface-variant">Round-Off</span>
                <span className="tabular-nums">
                  {(parsedTaxPreview?.roundOffPaise ?? 0) > 0 ? '+' : ''}
                  {formatPaiseToInr(parsedTaxPreview?.roundOffPaise ?? 0)}
                </span>
              </div>
            )}
          </div>

          <div className="border-t border-outline-variant pt-3">
            <div className="flex items-center justify-between text-base font-bold text-on-surface">
              <span>Grand Total</span>
              <span className="tabular-nums">{formatPaiseToInr(grandTotalPaise)}</span>
            </div>
            {docType !== 'ESTIMATE' && docType !== 'CREDIT_NOTE' && (
              <div className="mt-2 space-y-1 text-xs">
                <div className="flex justify-between text-receivable">
                  <span>Paid Now ({paymentMode})</span>
                  <span className="tabular-nums font-medium">
                    {formatPaiseToInr(effectivePaidPaise)}
                  </span>
                </div>
                <div className="flex justify-between text-payable">
                  <span>Balance Due to Khata</span>
                  <span className="tabular-nums font-semibold">
                    {formatPaiseToInr(balanceDuePaise)}
                  </span>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </form>
  );
}
