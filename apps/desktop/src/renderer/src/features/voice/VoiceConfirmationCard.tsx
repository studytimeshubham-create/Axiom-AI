import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, ShieldAlert, X } from 'lucide-react';
import {
  formatPaiseToInr,
  type PaymentMode,
  type VoiceProposedAction,
} from '@axiom/shared';

interface VoiceConfirmationCardProps {
  action: VoiceProposedAction;
  isSubmitting: boolean;
  onCancel: (token: string) => void;
  onConfirmPayment: (payload: {
    confirmationToken: string;
    partyId: string;
    direction: 'IN' | 'OUT';
    amountPaise: number;
    mode: PaymentMode;
    notes: string;
  }) => void;
  onConfirmInvoiceDraft: (payload: {
    confirmationToken: string;
    partyId: string | null;
    docType: 'TAX_INVOICE' | 'BILL_OF_SUPPLY' | 'ESTIMATE';
    notes: string;
  }) => void;
}

export function VoiceConfirmationCard({
  action,
  isSubmitting,
  onCancel,
  onConfirmPayment,
  onConfirmInvoiceDraft,
}: VoiceConfirmationCardProps) {
  const pay = action.payment;
  const inv = action.invoiceDraft;

  const [partyId, setPartyId] = useState<string>(pay?.partyId ?? inv?.partyId ?? '');
  const [amountRupees, setAmountRupees] = useState<string>(
    pay ? (pay.amountPaise / 100).toFixed(2) : '',
  );
  const [mode, setMode] = useState<PaymentMode>(pay?.mode ?? 'CASH');
  const [notes, setNotes] = useState<string>(pay?.notes ?? inv?.notes ?? '');

  useEffect(() => {
    setPartyId(action.payment?.partyId ?? action.invoiceDraft?.partyId ?? '');
    setAmountRupees(action.payment ? (action.payment.amountPaise / 100).toFixed(2) : '');
    setMode(action.payment?.mode ?? 'CASH');
    setNotes(action.payment?.notes ?? action.invoiceDraft?.notes ?? '');
  }, [action]);

  const candidates = pay?.candidates ?? inv?.candidates ?? [];
  const selectedCandidate = candidates.find((c) => c.id === partyId) ?? null;
  const parsedAmountPaise = Math.max(0, Math.round((Number(amountRupees) || 0) * 100));

  const newBalancePaise =
    pay && selectedCandidate
      ? pay.direction === 'IN'
        ? selectedCandidate.currentBalancePaise - parsedAmountPaise
        : selectedCandidate.currentBalancePaise + parsedAmountPaise
      : null;

  const canConfirm =
    action.actionType === 'PAYMENT_ENTRY'
      ? Boolean(partyId) && parsedAmountPaise > 0 && !isSubmitting
      : !isSubmitting;

  const handleConfirm = () => {
    if (!canConfirm) return;
    if (action.actionType === 'PAYMENT_ENTRY' && pay) {
      onConfirmPayment({
        confirmationToken: action.confirmationToken,
        partyId,
        direction: pay.direction,
        amountPaise: parsedAmountPaise,
        mode,
        notes,
      });
    } else if (action.actionType === 'INVOICE_DRAFT' && inv) {
      onConfirmInvoiceDraft({
        confirmationToken: action.confirmationToken,
        partyId: partyId || null,
        docType: inv.docType,
        notes,
      });
    }
  };

  return (
    <div
      className="rounded-3xl border-2 border-primary bg-surface-container-lowest p-4 shadow-md space-y-3"
      onKeyDown={(e) => {
        if (e.key === 'Enter' && canConfirm) {
          e.preventDefault();
          handleConfirm();
        }
      }}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 shrink-0 text-primary" />
          <div>
            <div className="text-xs font-bold text-on-surface">{action.summaryTitle}</div>
            <div className="text-[10px] text-on-surface-variant">
              Review before saving — nothing has been written to Khata yet
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onCancel(action.confirmationToken)}
          aria-label="Cancel proposed action"
          className="rounded-full p-1 text-on-surface-variant hover:bg-surface-container-high"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {action.requiresDisambiguation && (
        <div className="flex items-start gap-2 rounded-2xl bg-warning-container px-3 py-2 text-[11px] text-warning">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            Multiple or ambiguous party match for &ldquo;{pay?.partyNameQuery ?? inv?.partyNameQuery}&rdquo;.
            Select the exact party below before confirming.
          </span>
        </div>
      )}

      {/* Party Picker / Disambiguation List */}
      <label className="block">
        <span className="text-[11px] font-semibold text-on-surface-variant">
          Party {action.actionType === 'PAYMENT_ENTRY' ? '*' : '(Optional)'}
        </span>
        <select
          value={partyId}
          onChange={(e) => setPartyId(e.target.value)}
          className="mt-1 w-full rounded-xl border border-outline-variant bg-surface-container-low px-3 py-2 text-xs text-on-surface focus:border-primary focus:outline-none"
        >
          <option value="">-- Select exact party --</option>
          {candidates.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} (Bal: {formatPaiseToInr(Math.abs(c.currentBalancePaise))}{' '}
              {c.currentBalancePaise > 0 ? 'Lena' : c.currentBalancePaise < 0 ? 'Dena' : ''})
            </option>
          ))}
        </select>
      </label>

      {action.actionType === 'PAYMENT_ENTRY' && pay && (
        <>
          <div className="grid grid-cols-2 gap-2.5">
            <label className="block">
              <span className="text-[11px] font-semibold text-on-surface-variant">Amount (₹) *</span>
              <input
                type="number"
                step="0.01"
                min="1"
                value={amountRupees}
                onChange={(e) => setAmountRupees(e.target.value)}
                className="mt-1 w-full rounded-xl border border-outline-variant bg-surface-container-low px-3 py-2 tabular-nums text-sm font-semibold text-on-surface focus:border-primary focus:outline-none"
              />
            </label>
            <div>
              <span className="text-[11px] font-semibold text-on-surface-variant">Mode</span>
              <div className="mt-1 grid grid-cols-2 gap-1">
                {(['CASH', 'UPI', 'BANK', 'CHEQUE'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMode(m)}
                    className={`rounded-lg py-1.5 text-[10px] font-semibold transition-colors ${
                      mode === m
                        ? 'bg-primary text-on-primary'
                        : 'border border-outline-variant bg-surface-container-low text-on-surface-variant hover:bg-surface-container-high'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {selectedCandidate && newBalancePaise !== null && (
            <div className="rounded-2xl bg-surface-container px-3 py-2 text-[11px] flex items-center justify-between">
              <span className="text-on-surface-variant">Balance Preview:</span>
              <span className="tabular-nums font-semibold text-on-surface">
                {formatPaiseToInr(Math.abs(selectedCandidate.currentBalancePaise))} →{' '}
                <span className="text-receivable">
                  {formatPaiseToInr(Math.abs(newBalancePaise))}{' '}
                  {newBalancePaise > 0 ? 'Lena' : newBalancePaise < 0 ? 'Dena' : 'Settled'}
                </span>
              </span>
            </div>
          )}
        </>
      )}

      <label className="block">
        <span className="text-[11px] font-semibold text-on-surface-variant">Notes</span>
        <input
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          className="mt-1 w-full rounded-xl border border-outline-variant bg-surface-container-low px-3 py-1.5 text-xs text-on-surface focus:border-primary focus:outline-none"
        />
      </label>

      <div className="flex items-center justify-end gap-2 pt-1">
        <button
          type="button"
          onClick={() => onCancel(action.confirmationToken)}
          className="rounded-full border border-outline-variant px-3.5 py-1.5 text-xs font-medium text-on-surface-variant hover:bg-surface-container-high"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={!canConfirm}
          onClick={handleConfirm}
          className="inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-1.5 text-xs font-semibold text-on-primary hover:opacity-90 disabled:opacity-45"
        >
          <CheckCircle2 className="h-3.5 w-3.5" />
          <span>{isSubmitting ? 'Saving...' : 'Confirm & Save'}</span>
        </button>
      </div>
    </div>
  );
}
