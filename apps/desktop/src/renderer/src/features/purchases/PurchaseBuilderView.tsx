import { useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, ArrowLeft, Plus, Save, Trash2 } from 'lucide-react';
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
  type ItemUnit,
  type ItemWithStockDto,
  type ItcEligibility,
  type PaymentMode,
  type PurchaseDocType,
  type PurchaseDocumentDto,
} from '@axiom/shared';

interface DraftPurchaseLine {
  key: string;
  sourcePoLineId: string | null;
  itemId: string | null;
  description: string;
  hsnSac: string;
  qtyStr: string;
  unit: ItemUnit;
  priceStr: string;
  gstRateBps: number;
}

interface PurchaseBuilderViewProps {
  docType: PurchaseDocType;
  convertFromPo?: PurchaseDocumentDto | null;
  onCancel: () => void;
  onSaved: (doc: PurchaseDocumentDto) => void;
}

function emptyLine(): DraftPurchaseLine {
  return {
    key: `pl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    sourcePoLineId: null,
    itemId: null,
    description: '',
    hsnSac: '',
    qtyStr: '1',
    unit: 'PCS',
    priceStr: '',
    gstRateBps: 1800,
  };
}

export function PurchaseBuilderView({
  docType,
  convertFromPo,
  onCancel,
  onSaved,
}: PurchaseBuilderViewProps) {
  const queryClient = useQueryClient();
  const isPo = docType === 'PURCHASE_ORDER' && !convertFromPo;

  const { data: workspace } = useQuery({
    queryKey: ['workspace'],
    queryFn: () => window.axiom.workspace.get(),
  });

  const { data: suppliers = [] } = useQuery({
    queryKey: ['khata', 'parties', 'suppliers'],
    queryFn: () => window.axiom.khata.listParties({ partyType: 'ALL', limit: 300 }),
  });

  const [partyId, setPartyId] = useState(convertFromPo?.partyId ?? '');
  const [supplierBillNo, setSupplierBillNo] = useState('');
  const [docDateStr, setDocDateStr] = useState(() => new Date().toISOString().slice(0, 10));
  const [expectedDateStr, setExpectedDateStr] = useState('');
  const [supplierState, setSupplierState] = useState(
    convertFromPo?.placeOfSupplyState ?? workspace?.stateCode ?? '24',
  );
  const [itcEligibility, setItcEligibility] = useState<ItcEligibility>(
    workspace?.taxpayerType === 'REGULAR_GST' ? 'ELIGIBLE' : 'INELIGIBLE',
  );
  const [settlementMode, setSettlementMode] = useState<'CREDIT' | 'PARTIAL' | 'FULL'>('CREDIT');
  const [partialPaidStr, setPartialPaidStr] = useState('');
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('BANK');
  const [paymentRef, setPaymentRef] = useState('');
  const [notes, setNotes] = useState(
    convertFromPo ? `Received against ${convertFromPo.docNumber}` : '',
  );
  const [lines, setLines] = useState<DraftPurchaseLine[]>(() => {
    if (convertFromPo) {
      return convertFromPo.lines
        .map((l) => {
          const remaining = Math.max(0, l.qtyMilli - l.receivedQtyMilli);
          return {
            key: `po_${l.id}`,
            sourcePoLineId: l.id,
            itemId: l.itemId,
            description: l.description,
            hsnSac: l.hsnSac,
            qtyStr: formatMilliQty(remaining > 0 ? remaining : l.qtyMilli),
            unit: l.unit,
            priceStr: paiseToDecimalString(l.unitPricePaise),
            gstRateBps: l.gstRateBps,
          };
        });
    }
    return [emptyLine()];
  });

  const [activeRowKey, setActiveRowKey] = useState<string | null>(null);
  const [matches, setMatches] = useState<ItemWithStockDto[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const preview = useMemo(() => {
    try {
      return calculateDocumentTax({
        taxpayerType: 'REGULAR_GST',
        docType: isPo ? 'PURCHASE_ORDER' : 'PURCHASE_BILL',
        businessStateCode: workspace?.stateCode ?? '24',
        placeOfSupplyStateCode: supplierState,
        applyRoundOff: true,
        lines: lines.map((l) => ({
          qtyMilli: Math.max(1, parseQtyToMilli(l.qtyStr || '1')),
          unitPricePaise: Math.max(0, parseRupeesToPaise(l.priceStr || '0')),
          gstRateBps: l.gstRateBps,
        })),
      });
    } catch {
      return null;
    }
  }, [lines, workspace?.stateCode, supplierState, isPo]);

  const grandTotal = preview?.grandTotalPaise ?? 0;
  let paidPaise = 0;
  if (!isPo) {
    if (settlementMode === 'FULL') paidPaise = grandTotal;
    else if (settlementMode === 'PARTIAL') {
      try {
        paidPaise = Math.min(grandTotal, Math.max(0, parseRupeesToPaise(partialPaidStr || '0')));
      } catch {
        paidPaise = 0;
      }
    }
  }

  async function handleDescChange(rowKey: string, val: string) {
    setLines((prev) => prev.map((l) => (l.key === rowKey ? { ...l, description: val, itemId: null } : l)));
    setActiveRowKey(rowKey);
    if (val.trim()) {
      const res = await window.axiom.inventory.searchAutocomplete({ query: val, limit: 8 });
      setMatches(res);
    } else {
      setMatches([]);
    }
  }

  function pickItem(rowKey: string, item: ItemWithStockDto) {
    setLines((prev) =>
      prev.map((l) =>
        l.key === rowKey
          ? {
              ...l,
              itemId: item.id,
              description: item.name,
              hsnSac: item.hsnSac,
              unit: item.unit,
              priceStr: paiseToDecimalString(item.purchasePricePaise || item.salePricePaise),
              gstRateBps: item.gstRateBps,
            }
          : l,
      ),
    );
    setActiveRowKey(null);
    setMatches([]);
  }

  const saveMutation = useMutation({
    mutationFn: () => {
      const validLines = lines
        .filter((l) => l.description.trim().length > 0)
        .map((l) => ({
          sourcePoLineId: l.sourcePoLineId,
          itemId: l.itemId,
          description: l.description.trim(),
          hsnSac: l.hsnSac.trim(),
          qtyMilli: parseQtyToMilli(l.qtyStr || '1'),
          unit: l.unit,
          unitPricePaise: parseRupeesToPaise(l.priceStr || '0'),
          discountType: 'FLAT' as const,
          discountValue: 0,
          gstRateBps: l.gstRateBps,
          cessRateBps: 0,
          taxInclusive: false,
        }));

      if (validLines.length === 0) {
        throw new Error('Add at least one line item.');
      }

      const docDate = docDateStr ? new Date(`${docDateStr}T12:00:00`).getTime() : Date.now();

      if (isPo) {
        if (!partyId) throw new Error('Select a Supplier party for the Purchase Order.');
        return window.axiom.purchases.createPo({
          docDate,
          expectedDeliveryDate: expectedDateStr
            ? new Date(`${expectedDateStr}T12:00:00`).getTime()
            : null,
          partyId,
          placeOfSupplyState: supplierState,
          status: 'SENT',
          notes,
          lines: validLines,
        });
      }

      return window.axiom.purchases.createBill({
        docDate,
        partyId: partyId || null,
        supplierBillNo,
        placeOfSupplyState: supplierState,
        sourcePoId: convertFromPo?.id ?? null,
        itcEligibility,
        applyRoundOff: true,
        amountPaidPaise: paidPaise,
        paymentMode,
        paymentReferenceNo: paymentRef,
        notes,
        lines: validLines,
      });
    },
    onSuccess: (doc) => {
      void queryClient.invalidateQueries({ queryKey: ['purchases'] });
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      void queryClient.invalidateQueries({ queryKey: ['khata'] });
      void queryClient.invalidateQueries({ queryKey: ['reports'] });
      onSaved(doc);
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : 'Failed to save purchase document';
      setErrorMsg(msg.replace(/^Error invoking remote method '[^']+':\s*/, ''));
    },
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    saveMutation.mutate();
  }

  return (
    <form onSubmit={handleSubmit} className="mx-auto max-w-6xl space-y-5 p-6">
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
              {convertFromPo
                ? `Receive Goods from ${convertFromPo.docNumber}`
                : isPo
                  ? 'New Purchase Order (PO)'
                  : 'New Purchase Bill'}
            </h2>
            <p className="text-xs text-on-surface-variant">
              {isPo
                ? 'POs do not alter stock or Supplier Khata until converted to a Purchase Bill.'
                : 'Automatically increments SKU stock, credits Supplier Khata, and records GST ITC.'}
            </p>
          </div>
        </div>

        <button
          type="submit"
          disabled={saveMutation.isPending}
          className="inline-flex items-center gap-2 rounded-full bg-primary px-5 py-2.5 text-sm font-medium text-on-primary hover:opacity-90 disabled:opacity-60"
        >
          <Save className="h-4 w-4" />
          <span>{saveMutation.isPending ? 'Saving...' : isPo ? 'Create PO' : 'Post Purchase Bill'}</span>
        </button>
      </div>

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-2xl bg-error-container px-4 py-3 text-sm text-on-error-container">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Supplier & Metadata */}
      <section className="grid gap-4 rounded-3xl border border-outline-variant bg-surface-container-low p-5 md:grid-cols-4">
        <label className="block space-y-1 md:col-span-2">
          <span className="text-xs font-medium text-on-surface-variant">Supplier / Vendor *</span>
          <select
            value={partyId}
            required={isPo}
            onChange={(e) => {
              const id = e.target.value;
              setPartyId(id);
              const found = suppliers.find((s) => s.id === id);
              if (found) setSupplierState(found.stateCode);
            }}
            className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none"
          >
            <option value="">{isPo ? 'Select Supplier...' : 'Cash Supplier (Paid in Full)'}</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.partyType.toLowerCase()})
              </option>
            ))}
          </select>
        </label>

        {isPo ? (
          <label className="block space-y-1">
            <span className="text-xs font-medium text-on-surface-variant">Expected Delivery</span>
            <input
              type="date"
              value={expectedDateStr}
              onChange={(e) => setExpectedDateStr(e.target.value)}
              className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none"
            />
          </label>
        ) : (
          <label className="block space-y-1">
            <span className="text-xs font-medium text-on-surface-variant">Supplier Invoice No.</span>
            <input
              type="text"
              value={supplierBillNo}
              onChange={(e) => setSupplierBillNo(e.target.value)}
              placeholder="e.g., PT/26-27/412"
              className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 font-mono text-sm text-on-surface focus:border-primary focus:outline-none"
            />
          </label>
        )}

        <label className="block space-y-1">
          <span className="text-xs font-medium text-on-surface-variant">Date *</span>
          <input
            type="date"
            required
            value={docDateStr}
            onChange={(e) => setDocDateStr(e.target.value)}
            className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-on-surface-variant">Supplier State</span>
          <select
            value={supplierState}
            onChange={(e) => setSupplierState(e.target.value)}
            className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none"
          >
            {INDIAN_STATES.map((st) => (
              <option key={st.code} value={st.code}>
                {st.code} — {st.name}
              </option>
            ))}
          </select>
        </label>

        {!isPo && workspace?.taxpayerType === 'REGULAR_GST' && (
          <label className="block space-y-1 md:col-span-2">
            <span className="text-xs font-medium text-on-surface-variant">
              Input Tax Credit (ITC) Eligibility
            </span>
            <select
              value={itcEligibility}
              onChange={(e) => setItcEligibility(e.target.value as ItcEligibility)}
              className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none"
            >
              <option value="ELIGIBLE">Eligible ITC (Claimable in GSTR-3B)</option>
              <option value="INELIGIBLE">Ineligible / Blocked ITC (Sec 17(5) — added to cost)</option>
            </select>
          </label>
        )}
      </section>

      {/* Line Items */}
      <section className="rounded-3xl border border-outline-variant bg-surface-container-low p-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-on-surface">Items</h3>
          <button
            type="button"
            onClick={() => setLines((prev) => [...prev, emptyLine()])}
            className="inline-flex items-center gap-1 rounded-full bg-secondary-container px-3.5 py-1.5 text-xs font-semibold text-on-secondary-container"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Row
          </button>
        </div>

        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-outline-variant text-[11px] font-semibold text-on-surface-variant">
              <th className="pb-2 pr-2 w-[34%]">Item / Description</th>
              <th className="pb-2 px-1.5 w-[10%]">HSN</th>
              <th className="pb-2 px-1.5 w-[10%]">Qty</th>
              <th className="pb-2 px-1.5 w-[10%]">Unit</th>
              <th className="pb-2 px-1.5 w-[14%]">Rate (₹)</th>
              <th className="pb-2 px-1.5 w-[10%]">GST %</th>
              <th className="pb-2 pl-2 text-right w-[10%]">Total</th>
              <th className="pb-2 w-8" />
            </tr>
          </thead>
          <tbody className="divide-y divide-outline-variant">
            {lines.map((line, idx) => {
              const calc = preview?.lines[idx];
              return (
                <tr key={line.key} className="align-top">
                  <td className="relative py-2.5 pr-2">
                    <input
                      type="text"
                      required
                      value={line.description}
                      onChange={(e) => void handleDescChange(line.key, e.target.value)}
                      onBlur={() => setTimeout(() => setActiveRowKey(null), 160)}
                      placeholder="Search SKU or type description..."
                      className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-2.5 py-1.5 text-xs text-on-surface focus:border-primary focus:outline-none"
                    />
                    {activeRowKey === line.key && matches.length > 0 && (
                      <div className="absolute top-11 left-0 z-30 w-80 overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-lowest shadow-xl">
                        {matches.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onMouseDown={() => pickItem(line.key, item)}
                            className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-surface-container-high"
                          >
                            <div className="min-w-0">
                              <div className="truncate font-semibold text-on-surface">{item.name}</div>
                              <div className="text-[10px] text-on-surface-variant">
                                Stock: {formatMilliQty(item.currentStockMilli)} {item.unit}
                              </div>
                            </div>
                            <span className="tabular-nums font-semibold text-primary">
                              {formatPaiseToInr(item.purchasePricePaise || item.salePricePaise)}
                            </span>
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
                          prev.map((l) => (l.key === line.key ? { ...l, hsnSac: e.target.value.replace(/\D/g, '') } : l)),
                        )
                      }
                      className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-2 py-1.5 font-mono text-xs text-on-surface"
                    />
                  </td>
                  <td className="py-2.5 px-1.5">
                    <input
                      type="text"
                      inputMode="decimal"
                      value={line.qtyStr}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((l) => (l.key === line.key ? { ...l, qtyStr: e.target.value } : l)),
                        )
                      }
                      className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-2 py-1.5 tabular-nums text-xs text-on-surface"
                    />
                  </td>
                  <td className="py-2.5 px-1.5">
                    <select
                      value={line.unit}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((l) => (l.key === line.key ? { ...l, unit: e.target.value as ItemUnit } : l)),
                        )
                      }
                      className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-1.5 py-1.5 text-xs text-on-surface"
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
                          prev.map((l) => (l.key === line.key ? { ...l, priceStr: e.target.value } : l)),
                        )
                      }
                      placeholder="0.00"
                      className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-2 py-1.5 tabular-nums text-xs text-on-surface"
                    />
                  </td>
                  <td className="py-2.5 px-1.5">
                    <select
                      value={line.gstRateBps}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((l) => (l.key === line.key ? { ...l, gstRateBps: Number(e.target.value) } : l)),
                        )
                      }
                      className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-1.5 py-1.5 tabular-nums text-xs text-on-surface"
                    >
                      {INDIAN_GST_SLABS_BPS.map((slab) => (
                        <option key={slab} value={slab}>
                          {formatBpsRate(slab)}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="py-2.5 pl-2 text-right tabular-nums font-semibold text-on-surface">
                    {calc ? formatPaiseToInr(calc.lineTotalPaise) : '₹0.00'}
                  </td>
                  <td className="py-2.5 pl-1 text-right">
                    {lines.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setLines((prev) => prev.filter((l) => l.key !== line.key))}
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
      </section>

      {/* Settlement & Totals */}
      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <section className="space-y-3 rounded-3xl border border-outline-variant bg-surface-container-low p-5">
          {!isPo && (
            <>
              <h3 className="text-sm font-semibold text-on-surface">Supplier Payment</h3>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'CREDIT', label: 'Credit (Pay Later)' },
                    { id: 'PARTIAL', label: 'Partial Paid' },
                    { id: 'FULL', label: 'Paid in Full' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSettlementMode(opt.id)}
                    className={`rounded-xl border py-2 text-xs font-semibold ${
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
                    <input
                      type="text"
                      inputMode="decimal"
                      value={partialPaidStr}
                      onChange={(e) => setPartialPaidStr(e.target.value)}
                      placeholder="Amount Paid (₹)"
                      className="rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 tabular-nums text-xs"
                    />
                  )}
                  <select
                    value={paymentMode}
                    onChange={(e) => setPaymentMode(e.target.value as PaymentMode)}
                    className="rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-xs"
                  >
                    <option value="BANK">BANK</option>
                    <option value="UPI">UPI</option>
                    <option value="CASH">CASH</option>
                    <option value="CHEQUE">CHEQUE</option>
                  </select>
                  <input
                    type="text"
                    value={paymentRef}
                    onChange={(e) => setPaymentRef(e.target.value)}
                    placeholder="UTR / Cheque Ref"
                    className="rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-xs"
                  />
                </div>
              )}
            </>
          )}

          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Purchase notes / transport details..."
            className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-xs text-on-surface"
          />
        </section>

        <section className="space-y-2 rounded-3xl border border-outline-variant bg-surface-container-low p-5 text-xs">
          <div className="flex justify-between">
            <span className="text-on-surface-variant">Taxable Value</span>
            <span className="tabular-nums font-medium">
              {formatPaiseToInr(preview?.taxableValuePaise ?? 0)}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-on-surface-variant">
              {preview?.isInterstate ? 'Input IGST' : 'Input CGST + SGST'}
            </span>
            <span className="tabular-nums font-medium">
              {formatPaiseToInr(preview?.totalTaxPaise ?? 0)}
            </span>
          </div>
          <div className="flex justify-between border-t border-outline-variant pt-2.5 text-base font-bold text-on-surface">
            <span>Grand Total</span>
            <span className="tabular-nums">{formatPaiseToInr(grandTotal)}</span>
          </div>
          {!isPo && (
            <div className="flex justify-between text-payable">
              <span>Payable to Supplier Khata</span>
              <span className="tabular-nums font-semibold">
                {formatPaiseToInr(Math.max(0, grandTotal - paidPaise))}
              </span>
            </div>
          )}
        </section>
      </div>
    </form>
  );
}
