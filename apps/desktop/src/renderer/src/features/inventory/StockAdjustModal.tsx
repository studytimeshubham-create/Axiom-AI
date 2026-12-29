import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, ArrowDownCircle, ArrowUpCircle, History, X } from 'lucide-react';
import {
  formatIndianDate,
  formatMilliQty,
  parseQtyToMilli,
  type ItemWithStockDto,
} from '@axiom/shared';

interface StockAdjustModalProps {
  item: ItemWithStockDto;
  onClose: () => void;
}

export function StockAdjustModal({ item, onClose }: StockAdjustModalProps) {
  const queryClient = useQueryClient();
  const [direction, setDirection] = useState<'IN' | 'OUT'>('IN');
  const [qtyStr, setQtyStr] = useState('');
  const [notes, setNotes] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data: movements = [] } = useQuery({
    queryKey: ['inventory', 'movements', item.id],
    queryFn: () => window.axiom.inventory.getMovements(item.id, 30),
  });

  let previewDeltaMilli = 0;
  try {
    const raw = Math.abs(parseQtyToMilli(qtyStr || '0'));
    previewDeltaMilli = direction === 'IN' ? raw : -raw;
  } catch {
    previewDeltaMilli = 0;
  }
  const resultingStockMilli = item.currentStockMilli + previewDeltaMilli;

  const adjustMutation = useMutation({
    mutationFn: () => {
      const absMilli = Math.abs(parseQtyToMilli(qtyStr));
      if (absMilli === 0) {
        throw new Error('Enter a quantity greater than 0');
      }
      const qtyDeltaMilli = direction === 'IN' ? absMilli : -absMilli;
      return window.axiom.inventory.adjustStock({
        itemId: item.id,
        qtyDeltaMilli,
        notes: notes.trim() || (direction === 'IN' ? 'Manual stock added' : 'Manual stock reduced'),
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      setQtyStr('');
      setNotes('');
      setErrorMsg(null);
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : 'Stock adjustment failed';
      setErrorMsg(msg.replace(/^Error invoking remote method '[^']+':\s*/, ''));
    },
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    adjustMutation.mutate();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[1px]">
      <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-3xl border border-outline-variant bg-surface-container-low shadow-2xl">
        <div className="flex items-center justify-between border-b border-outline-variant px-6 py-4">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-semibold text-on-surface">
              Adjust Stock · {item.name}
            </h2>
            <p className="text-xs text-on-surface-variant">
              Current Stock:{' '}
              <span className="tabular-nums font-semibold text-on-surface">
                {formatMilliQty(item.currentStockMilli)} {item.unit}
              </span>{' '}
              · Append-only immutable stock ledger
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close stock adjustment modal"
            className="flex h-9 w-9 items-center justify-center rounded-full text-on-surface-variant hover:bg-surface-container-high"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          <form onSubmit={handleSubmit} className="space-y-4">
            {errorMsg && (
              <div className="flex items-start gap-2 rounded-2xl bg-error-container px-3.5 py-2.5 text-xs text-on-error-container">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setDirection('IN')}
                className={`flex items-center justify-center gap-2 rounded-2xl border py-2.5 text-sm font-medium transition-colors ${
                  direction === 'IN'
                    ? 'border-receivable bg-receivable-container text-receivable'
                    : 'border-outline-variant bg-surface-container text-on-surface-variant'
                }`}
              >
                <ArrowUpCircle className="h-4 w-4" />
                Add Stock (+)
              </button>
              <button
                type="button"
                onClick={() => setDirection('OUT')}
                className={`flex items-center justify-center gap-2 rounded-2xl border py-2.5 text-sm font-medium transition-colors ${
                  direction === 'OUT'
                    ? 'border-payable bg-payable-container text-payable'
                    : 'border-outline-variant bg-surface-container text-on-surface-variant'
                }`}
              >
                <ArrowDownCircle className="h-4 w-4" />
                Reduce Stock (-)
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-on-surface-variant">
                  Quantity ({item.unit}) *
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  autoFocus
                  value={qtyStr}
                  onChange={(e) => setQtyStr(e.target.value)}
                  placeholder="e.g., 2.5"
                  className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 tabular-nums text-sm text-on-surface focus:border-primary focus:outline-none"
                />
              </label>

              <div className="space-y-1">
                <span className="text-xs font-medium text-on-surface-variant">
                  Resulting Stock Preview
                </span>
                <div className="flex h-[38px] items-center rounded-xl border border-outline-variant bg-surface-container px-3 tabular-nums text-sm font-semibold text-on-surface">
                  {formatMilliQty(resultingStockMilli)} {item.unit}
                </div>
              </div>
            </div>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-on-surface-variant">Reason / Note *</span>
              <input
                type="text"
                required
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g., Physical stock count / Damaged packet / Opening correction"
                className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none"
              />
            </label>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={adjustMutation.isPending}
                className="rounded-full bg-primary px-5 py-2 text-sm font-medium text-on-primary hover:opacity-90 disabled:opacity-60"
              >
                {adjustMutation.isPending ? 'Recording...' : 'Record Stock Movement'}
              </button>
            </div>
          </form>

          {/* Chronological Append-Only Movement History */}
          <div className="space-y-2 border-t border-outline-variant pt-4">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-on-surface-variant">
              <History className="h-3.5 w-3.5" />
              <span>Recent Stock Ledger ({movements.length})</span>
            </div>
            {movements.length === 0 ? (
              <p className="text-xs text-on-surface-variant">No stock movements recorded yet.</p>
            ) : (
              <div className="space-y-1.5">
                {movements.map((mv) => (
                  <div
                    key={mv.id}
                    className="flex items-center justify-between gap-3 rounded-xl bg-surface-container px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="rounded bg-surface-container-highest px-1.5 py-0.5 font-mono text-[10px] font-semibold text-on-surface">
                        {mv.sourceType}
                      </span>{' '}
                      <span className="text-on-surface">{mv.notes || '—'}</span>
                      <div className="mt-0.5 text-[11px] text-on-surface-variant">
                        {formatIndianDate(mv.occurredAt)}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 tabular-nums font-semibold ${
                        mv.qtyDeltaMilli >= 0 ? 'text-receivable' : 'text-payable'
                      }`}
                    >
                      {mv.qtyDeltaMilli >= 0 ? '+' : ''}
                      {formatMilliQty(mv.qtyDeltaMilli)} {item.unit}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
