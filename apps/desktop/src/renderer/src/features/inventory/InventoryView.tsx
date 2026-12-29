import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowUpDown,
  Package,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import {
  formatBpsRate,
  formatMilliQty,
  formatPaiseToInr,
  type ItemWithStockDto,
} from '@axiom/shared';
import { ItemFormSheet } from './ItemFormSheet';
import { StockAdjustModal } from './StockAdjustModal';

export function InventoryView() {
  const queryClient = useQueryClient();
  const [searchQuery, setSearchQuery] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [sheetState, setSheetState] = useState<{ open: boolean; item: ItemWithStockDto | null }>({
    open: false,
    item: null,
  });
  const [adjustItem, setAdjustItem] = useState<ItemWithStockDto | null>(null);

  const { data: workspace } = useQuery({
    queryKey: ['workspace'],
    queryFn: () => window.axiom.workspace.get(),
  });

  const { data: summary } = useQuery({
    queryKey: ['inventory', 'summary'],
    queryFn: () => window.axiom.inventory.getSummary(),
  });

  const { data: items = [], isLoading } = useQuery({
    queryKey: ['inventory', 'list', searchQuery, lowStockOnly],
    queryFn: () =>
      window.axiom.inventory.list({
        query: searchQuery,
        lowStockOnly,
        limit: 200,
      }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => window.axiom.inventory.deleteItem(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
    },
  });

  const showGst = workspace?.taxpayerType !== 'UNREGISTERED';

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-6">
      {/* KPI Summary Strip */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-3xl border border-outline-variant bg-surface-container-low p-4">
          <div className="text-xs font-medium text-on-surface-variant">Total Active SKUs</div>
          <div className="mt-1 tabular-nums text-2xl font-semibold text-on-surface">
            {summary?.totalItems ?? 0}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setLowStockOnly((v) => !v)}
          className={`rounded-3xl border p-4 text-left transition-colors ${
            lowStockOnly
              ? 'border-warning bg-warning-container text-warning'
              : 'border-outline-variant bg-surface-container-low hover:bg-surface-container'
          }`}
        >
          <div className="flex items-center justify-between text-xs font-medium">
            <span>Low-Stock Alerts</span>
            <AlertTriangle className="h-4 w-4 text-warning" />
          </div>
          <div className="mt-1 tabular-nums text-2xl font-semibold">
            {summary?.lowStockCount ?? 0}
          </div>
        </button>

        <div className="rounded-3xl border border-outline-variant bg-surface-container-low p-4">
          <div className="text-xs font-medium text-on-surface-variant">Out of Stock</div>
          <div className="mt-1 tabular-nums text-2xl font-semibold text-payable">
            {summary?.outOfStockCount ?? 0}
          </div>
        </div>

        <div className="rounded-3xl border border-outline-variant bg-surface-container-low p-4">
          <div className="text-xs font-medium text-on-surface-variant">
            Stock Valuation (Purchase Cost)
          </div>
          <div className="mt-1 tabular-nums text-2xl font-semibold text-receivable">
            {formatPaiseToInr(summary?.totalStockValuePaise ?? 0)}
          </div>
        </div>
      </div>

      {/* Action & Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-center gap-2.5">
          <div className="relative min-w-[260px] flex-1 max-w-md">
            <Search className="pointer-events-none absolute top-2.5 left-3.5 h-4 w-4 text-on-surface-variant" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search items by name, SKU, or HSN/SAC..."
              className="w-full rounded-full border border-outline-variant bg-surface-container-lowest py-2 pr-4 pl-10 text-sm text-on-surface focus:border-primary focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={() => setLowStockOnly(false)}
            className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
              !lowStockOnly
                ? 'bg-secondary-container text-on-secondary-container'
                : 'border border-outline-variant text-on-surface-variant hover:bg-surface-container-high'
            }`}
          >
            All Items
          </button>
          <button
            type="button"
            onClick={() => setLowStockOnly(true)}
            className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
              lowStockOnly
                ? 'bg-warning-container text-warning'
                : 'border border-outline-variant text-on-surface-variant hover:bg-surface-container-high'
            }`}
          >
            Low Stock ({summary?.lowStockCount ?? 0})
          </button>
        </div>

        <button
          type="button"
          onClick={() => setSheetState({ open: true, item: null })}
          className="inline-flex items-center gap-2 rounded-full bg-primary px-5 py-2.5 text-sm font-medium text-on-primary shadow-xs transition-opacity hover:opacity-90"
        >
          <Plus className="h-4 w-4" />
          <span>Add Item</span>
        </button>
      </div>

      {/* Dense M3 Inventory Data Table */}
      <div className="overflow-hidden rounded-3xl border border-outline-variant bg-surface-container-low">
        {isLoading ? (
          <div className="p-10 text-center text-sm text-on-surface-variant">
            Loading inventory catalog...
          </div>
        ) : items.length === 0 ? (
          <div className="p-12 text-center">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-secondary-container text-on-secondary-container">
              <Package className="h-6 w-6" />
            </div>
            <h3 className="text-base font-semibold text-on-surface">
              {lowStockOnly
                ? 'No low-stock alerts right now'
                : searchQuery
                  ? 'No matching items found'
                  : 'Your item catalog is empty'}
            </h3>
            <p className="mt-1 text-xs text-on-surface-variant">
              {lowStockOnly
                ? 'All tracked items are currently above their low-stock threshold.'
                : 'Add items with HSN/SAC codes, GST slabs, and opening stock to get started.'}
            </p>
            {!lowStockOnly && !searchQuery && (
              <button
                type="button"
                onClick={() => setSheetState({ open: true, item: null })}
                className="mt-4 inline-flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-xs font-medium text-on-primary"
              >
                <Plus className="h-4 w-4" />
                Add First Item
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-outline-variant bg-surface-container text-xs font-semibold text-on-surface-variant">
                  <th className="px-4 py-3">Item / SKU</th>
                  <th className="px-4 py-3">HSN / SAC</th>
                  <th className="px-4 py-3 text-right">Sale Price</th>
                  <th className="px-4 py-3 text-right">Cost</th>
                  {showGst && <th className="px-4 py-3 text-right">GST</th>}
                  <th className="px-4 py-3 text-right">Stock</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {items.map((item) => (
                  <tr
                    key={item.id}
                    className="transition-colors hover:bg-surface-container/70"
                  >
                    <td className="px-4 py-3">
                      <div className="font-medium text-on-surface">{item.name}</div>
                      {item.sku && (
                        <div className="font-mono text-xs text-on-surface-variant">{item.sku}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-on-surface-variant">
                      {item.hsnSac || '—'}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums font-medium text-on-surface">
                      {formatPaiseToInr(item.salePricePaise)}
                      {showGst && item.taxInclusive && (
                        <span className="ml-1 text-[10px] text-on-surface-variant">incl.</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-xs text-on-surface-variant">
                      {formatPaiseToInr(item.purchasePricePaise)}
                    </td>
                    {showGst && (
                      <td className="px-4 py-3 text-right tabular-nums text-xs text-on-surface">
                        {formatBpsRate(item.gstRateBps)}
                      </td>
                    )}
                    <td className="px-4 py-3 text-right">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 tabular-nums text-xs font-semibold ${
                          item.currentStockMilli <= 0
                            ? 'bg-payable-container text-payable'
                            : item.isLowStock
                              ? 'bg-warning-container text-warning'
                              : 'bg-receivable-container text-receivable'
                        }`}
                      >
                        {formatMilliQty(item.currentStockMilli)} {item.unit}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setAdjustItem(item)}
                          title="Adjust Stock / View Stock Ledger"
                          className="inline-flex items-center gap-1 rounded-full border border-outline-variant bg-surface-container-lowest px-2.5 py-1 text-xs font-medium text-on-surface hover:bg-surface-container-high"
                        >
                          <ArrowUpDown className="h-3.5 w-3.5" />
                          <span>Stock</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setSheetState({ open: true, item })}
                          aria-label={`Edit ${item.name}`}
                          className="flex h-8 w-8 items-center justify-center rounded-full text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteMutation.mutate(item.id)}
                          aria-label={`Delete ${item.name}`}
                          className="flex h-8 w-8 items-center justify-center rounded-full text-on-surface-variant hover:bg-payable-container hover:text-payable"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {sheetState.open && (
        <ItemFormSheet
          item={sheetState.item}
          taxpayerType={workspace?.taxpayerType ?? 'REGULAR_GST'}
          onClose={() => setSheetState({ open: false, item: null })}
        />
      )}

      {adjustItem && (
        <StockAdjustModal
          item={
            items.find((i) => i.id === adjustItem.id) ?? adjustItem
          }
          onClose={() => setAdjustItem(null)}
        />
      )}
    </div>
  );
}
