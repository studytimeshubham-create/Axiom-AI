import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, ArrowDownLeft, ArrowUpRight, X } from 'lucide-react';
import {
  formatPaiseToInr,
  parseRupeesToPaise,
  type PartyWithBalanceDto,
  type PaymentDirection,
  type PaymentMode,
} from '@axiom/shared';

interface RecordPaymentModalProps {
  party: PartyWithBalanceDto;
  initialDirection: PaymentDirection;
  onClose: () => void;
}

const MODES: PaymentMode[] = ['CASH', 'UPI', 'BANK', 'CHEQUE'];

function formatBalanceText(paise: number): string {
  if (paise === 0) return '₹0.00 (Settled)';
  if (paise > 0) return `${formatPaiseToInr(paise)} Receivable (Lena Hai)`;
  return `${formatPaiseToInr(Math.abs(paise))} Payable (Dena Hai)`;
}

export function RecordPaymentModal({
  party,
  initialDirection,
  onClose,
}: RecordPaymentModalProps) {
  const queryClient = useQueryClient();
  const [direction, setDirection] = useState<PaymentDirection>(initialDirection);
  const [mode, setMode] = useState<PaymentMode>('CASH');
  const [amountStr, setAmountStr] = useState('');
  const [dateStr, setDateStr] = useState(() => new Date().toISOString().slice(0, 10));
  const [referenceNo, setReferenceNo] = useState('');
  const [notes, setNotes] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  let amountPaise = 0;
  try {
    amountPaise = Math.max(0, parseRupeesToPaise(amountStr || '0'));
  } catch {
    amountPaise = 0;
  }

  // Payment IN (Jama) credits party (-); Payment OUT (Udhar/Payout) debits party (+)
  const resultingBalancePaise =
    direction === 'IN'
      ? party.netBalancePaise - amountPaise
      : party.netBalancePaise + amountPaise;

  const recordMutation = useMutation({
    mutationFn: () => {
      const parsedAmount = parseRupeesToPaise(amountStr);
      if (parsedAmount <= 0) {
        throw new Error('Enter a payment amount greater than ₹0');
      }
      const parsedDate = dateStr ? new Date(`${dateStr}T12:00:00`).getTime() : Date.now();
      return window.axiom.khata.recordPayment({
        partyId: party.id,
        direction,
        mode,
        amountPaise: parsedAmount,
        paymentDate: parsedDate,
        referenceNo,
        notes,
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['khata'] });
      onClose();
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : 'Failed to record payment';
      setErrorMsg(msg.replace(/^Error invoking remote method '[^']+':\s*/, ''));
    },
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    recordMutation.mutate();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[1px]">
      <div className="w-full max-w-md overflow-hidden rounded-3xl border border-outline-variant bg-surface-container-low shadow-2xl">
        <div className="flex items-center justify-between border-b border-outline-variant px-6 py-4">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-semibold text-on-surface">
              Record Payment · {party.name}
            </h2>
            <p className="text-xs text-on-surface-variant">
              Current: <span className="tabular-nums font-medium">{formatBalanceText(party.netBalancePaise)}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close payment modal"
            className="flex h-9 w-9 items-center justify-center rounded-full text-on-surface-variant hover:bg-surface-container-high"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 px-6 py-5">
          {errorMsg && (
            <div className="flex items-start gap-2 rounded-2xl bg-error-container px-3.5 py-2.5 text-xs text-on-error-container">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Direction toggle */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setDirection('IN')}
              className={`flex items-center justify-center gap-1.5 rounded-2xl border py-2.5 text-xs font-semibold transition-colors ${
                direction === 'IN'
                  ? 'border-receivable bg-receivable-container text-receivable'
                  : 'border-outline-variant bg-surface-container text-on-surface-variant'
              }`}
            >
              <ArrowDownLeft className="h-4 w-4" />
              Payment In (Jama)
            </button>
            <button
              type="button"
              onClick={() => setDirection('OUT')}
              className={`flex items-center justify-center gap-1.5 rounded-2xl border py-2.5 text-xs font-semibold transition-colors ${
                direction === 'OUT'
                  ? 'border-payable bg-payable-container text-payable'
                  : 'border-outline-variant bg-surface-container text-on-surface-variant'
              }`}
            >
              <ArrowUpRight className="h-4 w-4" />
              Payment Out (Payout)
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-on-surface-variant">Amount (₹) *</span>
              <input
                type="text"
                inputMode="decimal"
                required
                autoFocus
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value)}
                placeholder="500.00"
                className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 tabular-nums text-base font-semibold text-on-surface focus:border-primary focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-on-surface-variant">Date *</span>
              <input
                type="date"
                required
                value={dateStr}
                onChange={(e) => setDateStr(e.target.value)}
                className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none"
              />
            </label>
          </div>

          {/* Payment Mode */}
          <div className="space-y-1.5">
            <span className="text-xs font-medium text-on-surface-variant">Payment Mode</span>
            <div className="grid grid-cols-4 gap-2">
              {MODES.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  className={`rounded-full py-1.5 text-xs font-medium transition-colors ${
                    mode === m
                      ? 'bg-primary text-on-primary'
                      : 'border border-outline-variant bg-surface-container text-on-surface hover:bg-surface-container-high'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-on-surface-variant">
                Reference / UTR No.
              </span>
              <input
                type="text"
                value={referenceNo}
                onChange={(e) => setReferenceNo(e.target.value)}
                placeholder="Optional UPI / Cheque ref"
                className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-xs text-on-surface focus:border-primary focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-on-surface-variant">Notes</span>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional remark"
                className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-xs text-on-surface focus:border-primary focus:outline-none"
              />
            </label>
          </div>

          {/* Resulting Balance Preview */}
          <div className="rounded-2xl bg-surface-container p-3.5 text-xs">
            <div className="text-on-surface-variant">New Balance After Entry</div>
            <div
              className={`mt-1 tabular-nums text-sm font-semibold ${
                resultingBalancePaise > 0
                  ? 'text-receivable'
                  : resultingBalancePaise < 0
                    ? 'text-payable'
                    : 'text-on-surface'
              }`}
            >
              {formatBalanceText(resultingBalancePaise)}
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-full px-4 py-2 text-sm font-medium text-on-surface-variant hover:bg-surface-container-high"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={recordMutation.isPending}
              className="rounded-full bg-primary px-5 py-2 text-sm font-medium text-on-primary hover:opacity-90 disabled:opacity-60"
            >
              {recordMutation.isPending ? 'Posting...' : 'Save to Khata'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
