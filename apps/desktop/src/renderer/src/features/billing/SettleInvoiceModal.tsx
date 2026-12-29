import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, X } from 'lucide-react';
import {
  formatPaiseToInr,
  paiseToDecimalString,
  parseRupeesToPaise,
  type PaymentMode,
  type SalesDocumentDto,
} from '@axiom/shared';

interface SettleInvoiceModalProps {
  doc: SalesDocumentDto;
  onClose: () => void;
}

const MODES: PaymentMode[] = ['CASH', 'UPI', 'BANK', 'CHEQUE'];

export function SettleInvoiceModal({ doc, onClose }: SettleInvoiceModalProps) {
  const queryClient = useQueryClient();
  const [amountStr, setAmountStr] = useState(paiseToDecimalString(doc.balanceDuePaise));
  const [mode, setMode] = useState<PaymentMode>('UPI');
  const [referenceNo, setReferenceNo] = useState('');
  const [notes, setNotes] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const settleMutation = useMutation({
    mutationFn: () => {
      const amountPaise = parseRupeesToPaise(amountStr);
      return window.axiom.billing.settlePayment({
        documentId: doc.id,
        amountPaise,
        mode,
        referenceNo,
        notes,
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['billing'] });
      void queryClient.invalidateQueries({ queryKey: ['khata'] });
      onClose();
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : 'Settlement failed';
      setErrorMsg(msg.replace(/^Error invoking remote method '[^']+':\s*/, ''));
    },
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    settleMutation.mutate();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[1px]">
      <div className="w-full max-w-md overflow-hidden rounded-3xl border border-outline-variant bg-surface-container-low shadow-2xl">
        <div className="flex items-center justify-between border-b border-outline-variant px-6 py-4">
          <div>
            <h2 className="text-base font-semibold text-on-surface">
              Collect Payment · {doc.docNumber}
            </h2>
            <p className="text-xs text-on-surface-variant">
              {doc.partyName} · Due:{' '}
              <span className="tabular-nums font-semibold text-payable">
                {formatPaiseToInr(doc.balanceDuePaise)}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full text-on-surface-variant hover:bg-surface-container-high"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 px-6 py-5">
          {errorMsg && (
            <div className="flex items-start gap-2 rounded-2xl bg-error-container px-3 py-2 text-xs text-on-error-container">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <label className="block space-y-1">
            <span className="text-xs font-medium text-on-surface-variant">Amount (₹) *</span>
            <input
              type="text"
              inputMode="decimal"
              required
              autoFocus
              value={amountStr}
              onChange={(e) => setAmountStr(e.target.value)}
              className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 tabular-nums text-base font-semibold text-on-surface focus:border-primary focus:outline-none"
            />
          </label>

          <div className="space-y-1.5">
            <span className="text-xs font-medium text-on-surface-variant">Payment Mode</span>
            <div className="grid grid-cols-4 gap-2">
              {MODES.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  className={`rounded-full py-1.5 text-xs font-medium ${
                    mode === m
                      ? 'bg-primary text-on-primary'
                      : 'border border-outline-variant bg-surface-container text-on-surface'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <input
              type="text"
              value={referenceNo}
              onChange={(e) => setReferenceNo(e.target.value)}
              placeholder="UTR / Ref No."
              className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-xs text-on-surface focus:border-primary focus:outline-none"
            />
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional note"
              className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-xs text-on-surface focus:border-primary focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-full px-4 py-2 text-xs font-medium text-on-surface-variant hover:bg-surface-container-high"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={settleMutation.isPending}
              className="rounded-full bg-primary px-5 py-2 text-xs font-semibold text-on-primary hover:opacity-90 disabled:opacity-60"
            >
              {settleMutation.isPending ? 'Recording...' : 'Record Settlement'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
