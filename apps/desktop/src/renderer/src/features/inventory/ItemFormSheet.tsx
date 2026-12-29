import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Search, X } from 'lucide-react';
import {
  formatBpsRate,
  formatMilliQty,
  INDIAN_GST_SLABS_BPS,
  ITEM_UNITS,
  paiseToDecimalString,
  parseQtyToMilli,
  parseRupeesToPaise,
  searchHsnSac,
  type ItemUnit,
  type ItemWithStockDto,
  type TaxpayerType,
} from '@axiom/shared';

interface ItemFormSheetProps {
  item: ItemWithStockDto | null;
  taxpayerType: TaxpayerType;
  onClose: () => void;
}

export function ItemFormSheet({ item, taxpayerType, onClose }: ItemFormSheetProps) {
  const queryClient = useQueryClient();
  const isEdit = Boolean(item);
  const showGstFields = taxpayerType !== 'UNREGISTERED';

  const [name, setName] = useState(item?.name ?? '');
  const [sku, setSku] = useState(item?.sku ?? '');
  const [hsnSac, setHsnSac] = useState(item?.hsnSac ?? '');
  const [hsnSearchOpen, setHsnSearchOpen] = useState(false);
  const [hsnQuery, setHsnQuery] = useState('');
  const [unit, setUnit] = useState<ItemUnit>(item?.unit ?? 'PCS');
  const [salePriceStr, setSalePriceStr] = useState(
    item ? paiseToDecimalString(item.salePricePaise) : '',
  );
  const [purchasePriceStr, setPurchasePriceStr] = useState(
    item ? paiseToDecimalString(item.purchasePricePaise) : '',
  );
  const [gstRateBps, setGstRateBps] = useState<number>(item?.gstRateBps ?? (showGstFields ? 1800 : 0));
  const [cessStr, setCessStr] = useState(
    item && item.cessRateBps > 0 ? String(item.cessRateBps / 100) : '0',
  );
  const [taxInclusive, setTaxInclusive] = useState(item?.taxInclusive ?? false);
  const [openingStockStr, setOpeningStockStr] = useState('0');
  const [lowStockStr, setLowStockStr] = useState(
    item ? formatMilliQty(item.lowStockThresholdMilli) : '5',
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const hsnMatches = searchHsnSac(hsnQuery, 8);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const salePricePaise = parseRupeesToPaise(salePriceStr || '0');
      const purchasePricePaise = parseRupeesToPaise(purchasePriceStr || '0');
      const lowStockThresholdMilli = parseQtyToMilli(lowStockStr || '0');
      const cessRateBps = Math.max(0, Math.round(Number(cessStr || '0') * 100));

      if (isEdit && item) {
        return window.axiom.inventory.updateItem({
          id: item.id,
          name,
          sku,
          hsnSac,
          unit,
          salePricePaise,
          purchasePricePaise,
          gstRateBps: showGstFields ? gstRateBps : 0,
          cessRateBps: showGstFields ? cessRateBps : 0,
          taxInclusive: showGstFields ? taxInclusive : false,
          lowStockThresholdMilli,
        });
      }

      const openingStockMilli = parseQtyToMilli(openingStockStr || '0');
      return window.axiom.inventory.createItem({
        name,
        sku,
        hsnSac,
        unit,
        salePricePaise,
        purchasePricePaise,
        gstRateBps: showGstFields ? gstRateBps : 0,
        cessRateBps: showGstFields ? cessRateBps : 0,
        taxInclusive: showGstFields ? taxInclusive : false,
        openingStockMilli,
        lowStockThresholdMilli,
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      onClose();
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : 'Failed to save item';
      setErrorMsg(msg.replace(/^Error invoking remote method '[^']+':\s*/, ''));
    },
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    saveMutation.mutate();
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[1px]">
      <div className="flex h-full w-full max-w-lg flex-col border-l border-outline-variant bg-surface-container-low shadow-xl">
        <div className="flex items-center justify-between border-b border-outline-variant px-6 py-4">
          <div>
            <h2 className="text-lg font-semibold text-on-surface">
              {isEdit ? 'Edit Item / SKU' : 'Add New Item / SKU'}
            </h2>
            <p className="text-xs text-on-surface-variant">
              Supports English, हिन्दी &amp; ગુજરાતી item names · Exact integer paise pricing
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close item form"
            className="flex h-9 w-9 items-center justify-center rounded-full text-on-surface-variant hover:bg-surface-container-high"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
          {errorMsg && (
            <div className="flex items-start gap-2 rounded-2xl bg-error-container px-3.5 py-2.5 text-xs text-on-error-container">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <label className="block space-y-1">
            <span className="text-xs font-medium text-on-surface-variant">Item Name *</span>
            <input
              type="text"
              required
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Basmati Rice 5kg / બાસમતી ચોખા / चीनी"
              className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-on-surface-variant">SKU / Code</span>
              <input
                type="text"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                placeholder="RICE-5KG"
                className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 font-mono text-sm text-on-surface focus:border-primary focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-on-surface-variant">Primary Unit *</span>
              <select
                value={unit}
                onChange={(e) => setUnit(e.target.value as ItemUnit)}
                className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none"
              >
                {ITEM_UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* HSN / SAC with Offline Searchable Picker */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-on-surface-variant">HSN / SAC Code</span>
              <button
                type="button"
                onClick={() => setHsnSearchOpen((v) => !v)}
                className="text-xs font-medium text-primary hover:underline"
              >
                {hsnSearchOpen ? 'Hide HSN Lookup' : 'Search Indian HSN/SAC'}
              </button>
            </div>
            <input
              type="text"
              maxLength={8}
              value={hsnSac}
              onChange={(e) => setHsnSac(e.target.value.replace(/\D/g, '').slice(0, 8))}
              placeholder="e.g., 1006 (4–8 digits)"
              className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 font-mono text-sm text-on-surface focus:border-primary focus:outline-none"
            />
            {hsnSearchOpen && (
              <div className="rounded-2xl border border-outline-variant bg-surface-container p-3 space-y-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-on-surface-variant" />
                  <input
                    type="text"
                    value={hsnQuery}
                    onChange={(e) => setHsnQuery(e.target.value)}
                    placeholder="Search rice, cement, soap, mobile, repair..."
                    className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest py-1.5 pr-3 pl-8 text-xs text-on-surface focus:border-primary focus:outline-none"
                  />
                </div>
                <div className="max-h-44 space-y-1 overflow-y-auto">
                  {hsnMatches.map((entry) => (
                    <button
                      key={entry.code}
                      type="button"
                      onClick={() => {
                        setHsnSac(entry.code);
                        if (showGstFields) {
                          setGstRateBps(entry.gstRateBps);
                        }
                        setHsnSearchOpen(false);
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs hover:bg-surface-container-high"
                    >
                      <div className="min-w-0">
                        <span className="font-mono font-semibold text-primary">{entry.code}</span>{' '}
                        <span className="text-on-surface">{entry.description}</span>
                      </div>
                      <span className="shrink-0 rounded-full bg-secondary-container px-2 py-0.5 text-[10px] font-semibold text-on-secondary-container">
                        {formatBpsRate(entry.gstRateBps)}
                      </span>
                    </button>
                  ))}
                  {hsnMatches.length === 0 && (
                    <p className="py-2 text-center text-xs text-on-surface-variant">
                      No matching HSN/SAC code in offline catalog. Enter digits manually above.
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Pricing */}
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-on-surface-variant">
                Sale Price (₹ / {unit}) *
              </span>
              <input
                type="text"
                inputMode="decimal"
                required
                value={salePriceStr}
                onChange={(e) => setSalePriceStr(e.target.value)}
                placeholder="0.00"
                className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 tabular-nums text-sm text-on-surface focus:border-primary focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-on-surface-variant">
                Purchase Cost (₹ / {unit})
              </span>
              <input
                type="text"
                inputMode="decimal"
                value={purchasePriceStr}
                onChange={(e) => setPurchasePriceStr(e.target.value)}
                placeholder="0.00"
                className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 tabular-nums text-sm text-on-surface focus:border-primary focus:outline-none"
              />
            </label>
          </div>

          {/* GST Slabs & Tax Inclusive */}
          {showGstFields && (
            <div className="space-y-3 rounded-2xl border border-outline-variant bg-surface-container p-4">
              <div className="space-y-1.5">
                <span className="text-xs font-medium text-on-surface-variant">Indian GST Slab</span>
                <div className="flex flex-wrap gap-1.5">
                  {INDIAN_GST_SLABS_BPS.map((slab) => (
                    <button
                      key={slab}
                      type="button"
                      onClick={() => setGstRateBps(slab)}
                      className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                        gstRateBps === slab
                          ? 'bg-primary text-on-primary'
                          : 'border border-outline-variant bg-surface-container-lowest text-on-surface hover:bg-surface-container-high'
                      }`}
                    >
                      {formatBpsRate(slab)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 items-center gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-on-surface-variant">
                    Additional Cess (%)
                  </span>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.5"
                    value={cessStr}
                    onChange={(e) => setCessStr(e.target.value)}
                    className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-1.5 tabular-nums text-sm text-on-surface focus:border-primary focus:outline-none"
                  />
                </label>

                <label className="mt-4 flex cursor-pointer items-center gap-2 text-xs font-medium text-on-surface">
                  <input
                    type="checkbox"
                    checked={taxInclusive}
                    onChange={(e) => setTaxInclusive(e.target.checked)}
                    className="h-4 w-4 accent-primary"
                  />
                  <span>Sale price is Tax-Inclusive</span>
                </label>
              </div>
            </div>
          )}

          {/* Stock fields */}
          <div className="grid grid-cols-2 gap-3">
            {!isEdit && (
              <label className="block space-y-1">
                <span className="text-xs font-medium text-on-surface-variant">
                  Opening Stock ({unit})
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={openingStockStr}
                  onChange={(e) => setOpeningStockStr(e.target.value)}
                  placeholder="0"
                  className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 tabular-nums text-sm text-on-surface focus:border-primary focus:outline-none"
                />
              </label>
            )}

            <label className={`block space-y-1 ${isEdit ? 'col-span-2' : ''}`}>
              <span className="text-xs font-medium text-on-surface-variant">
                Low-Stock Alert Threshold ({unit})
              </span>
              <input
                type="text"
                inputMode="decimal"
                value={lowStockStr}
                onChange={(e) => setLowStockStr(e.target.value)}
                placeholder="5"
                className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 tabular-nums text-sm text-on-surface focus:border-primary focus:outline-none"
              />
            </label>
          </div>
        </form>

        <div className="flex items-center justify-end gap-3 border-t border-outline-variant px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full px-4 py-2 text-sm font-medium text-on-surface-variant hover:bg-surface-container-high"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saveMutation.isPending}
            onClick={() => saveMutation.mutate()}
            className="rounded-full bg-primary px-5 py-2 text-sm font-medium text-on-primary hover:opacity-90 disabled:opacity-60"
          >
            {saveMutation.isPending ? 'Saving...' : isEdit ? 'Save Changes' : 'Create Item'}
          </button>
        </div>
      </div>
    </div>
  );
}
