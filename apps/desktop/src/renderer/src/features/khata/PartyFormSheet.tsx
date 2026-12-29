import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, X } from 'lucide-react';
import {
  getStateNameByCode,
  INDIAN_STATES,
  paiseToDecimalString,
  parseRupeesToPaise,
  validateGstin,
  type PartyType,
  type PartyWithBalanceDto,
} from '@axiom/shared';

interface PartyFormSheetProps {
  party: PartyWithBalanceDto | null;
  defaultStateCode: string;
  onSaved?: (party: PartyWithBalanceDto) => void;
  onClose: () => void;
}

const PARTY_TYPES: Array<{ id: PartyType; label: string }> = [
  { id: 'CUSTOMER', label: 'Customer' },
  { id: 'SUPPLIER', label: 'Supplier / Vendor' },
  { id: 'BOTH', label: 'Both (Dual)' },
];

export function PartyFormSheet({
  party,
  defaultStateCode,
  onSaved,
  onClose,
}: PartyFormSheetProps) {
  const queryClient = useQueryClient();
  const isEdit = Boolean(party);

  const [name, setName] = useState(party?.name ?? '');
  const [partyType, setPartyType] = useState<PartyType>(party?.partyType ?? 'CUSTOMER');
  const [phone, setPhone] = useState(party?.phone ?? '');
  const [gstin, setGstin] = useState(party?.gstin ?? '');
  const [stateCode, setStateCode] = useState(party?.stateCode ?? defaultStateCode);
  const [billingAddress, setBillingAddress] = useState(party?.billingAddress ?? '');
  const [openingStr, setOpeningStr] = useState('0');
  const [openingDirection, setOpeningDirection] = useState<'RECEIVABLE' | 'PAYABLE'>(
    partyType === 'SUPPLIER' ? 'PAYABLE' : 'RECEIVABLE',
  );
  const [creditLimitStr, setCreditLimitStr] = useState(
    party && party.creditLimitPaise > 0 ? paiseToDecimalString(party.creditLimitPaise) : '',
  );
  const [notes, setNotes] = useState(party?.notes ?? '');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const gstinCheck = gstin.trim().length > 0 ? validateGstin(gstin) : null;

  const saveMutation = useMutation({
    mutationFn: async () => {
      const creditLimitPaise = parseRupeesToPaise(creditLimitStr || '0');
      if (isEdit && party) {
        return window.axiom.khata.updateParty({
          id: party.id,
          name,
          partyType,
          phone,
          gstin: gstin.trim() ? gstin.trim().toUpperCase() : null,
          stateCode,
          billingAddress,
          creditLimitPaise,
          notes,
        });
      }
      const absOpening = Math.abs(parseRupeesToPaise(openingStr || '0'));
      const openingBalancePaise =
        absOpening === 0 ? 0 : openingDirection === 'RECEIVABLE' ? absOpening : -absOpening;

      return window.axiom.khata.createParty({
        name,
        partyType,
        phone,
        gstin: gstin.trim() ? gstin.trim().toUpperCase() : null,
        stateCode,
        billingAddress,
        openingBalancePaise,
        creditLimitPaise,
        notes,
      });
    },
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: ['khata'] });
      onSaved?.(saved);
      onClose();
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : 'Failed to save party';
      setErrorMsg(msg.replace(/^Error invoking remote method '[^']+':\s*/, ''));
    },
  });

  function handleGstinChange(val: string) {
    const upper = val.toUpperCase().slice(0, 15);
    setGstin(upper);
    const check = validateGstin(upper);
    if (check.valid && check.stateCode) {
      setStateCode(check.stateCode);
    }
  }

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
              {isEdit ? 'Edit Party Details' : 'Add New Party (Khata)'}
            </h2>
            <p className="text-xs text-on-surface-variant">
              Customer, Supplier, or Dual Party · Supports English, हिन्दी &amp; ગુજરાતી
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close party form"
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

          {/* Party Type */}
          <div className="space-y-1.5">
            <span className="text-xs font-medium text-on-surface-variant">Party Role</span>
            <div className="grid grid-cols-3 gap-2">
              {PARTY_TYPES.map((pt) => (
                <button
                  key={pt.id}
                  type="button"
                  onClick={() => {
                    setPartyType(pt.id);
                    if (!isEdit) {
                      setOpeningDirection(pt.id === 'SUPPLIER' ? 'PAYABLE' : 'RECEIVABLE');
                    }
                  }}
                  className={`rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                    partyType === pt.id
                      ? 'border-primary bg-primary-container text-on-primary-container'
                      : 'border-outline-variant bg-surface-container text-on-surface-variant hover:bg-surface-container-high'
                  }`}
                >
                  {pt.label}
                </button>
              ))}
            </div>
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-on-surface-variant">Party Name *</span>
            <input
              type="text"
              required
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Ramesh Patel / रमेश पटेल / Patel Traders"
              className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-on-surface-variant">Phone Number</span>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98765 43210"
                className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-on-surface-variant">State</span>
              <select
                value={stateCode}
                onChange={(e) => setStateCode(e.target.value)}
                className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none"
              >
                {INDIAN_STATES.map((st) => (
                  <option key={st.code} value={st.code}>
                    {st.code} — {st.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-on-surface-variant">
              Party GSTIN (Optional)
            </span>
            <input
              type="text"
              maxLength={15}
              value={gstin}
              onChange={(e) => handleGstinChange(e.target.value)}
              placeholder="15-character GSTIN for B2B billing"
              className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 font-mono text-sm uppercase text-on-surface focus:border-primary focus:outline-none"
            />
            {gstinCheck && (
              <p className={`text-xs ${gstinCheck.valid ? 'text-receivable' : 'text-payable'}`}>
                {gstinCheck.valid
                  ? `Valid GSTIN · ${getStateNameByCode(gstinCheck.stateCode ?? '') ?? ''} (${gstinCheck.stateCode})`
                  : gstinCheck.error}
              </p>
            )}
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-on-surface-variant">Billing Address</span>
            <textarea
              rows={2}
              value={billingAddress}
              onChange={(e) => setBillingAddress(e.target.value)}
              placeholder="Shop / Street / City"
              className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none"
            />
          </label>

          {/* Opening Balance (only at party creation — posted as immutable journal entry) */}
          {!isEdit && (
            <div className="space-y-2.5 rounded-2xl border border-outline-variant bg-surface-container p-4">
              <div className="text-xs font-semibold text-on-surface">
                Opening Khata Balance (Optional)
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setOpeningDirection('RECEIVABLE')}
                  className={`rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
                    openingDirection === 'RECEIVABLE'
                      ? 'border-receivable bg-receivable-container text-receivable'
                      : 'border-outline-variant bg-surface-container-lowest text-on-surface-variant'
                  }`}
                >
                  To Receive (Lena Hai)
                </button>
                <button
                  type="button"
                  onClick={() => setOpeningDirection('PAYABLE')}
                  className={`rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
                    openingDirection === 'PAYABLE'
                      ? 'border-payable bg-payable-container text-payable'
                      : 'border-outline-variant bg-surface-container-lowest text-on-surface-variant'
                  }`}
                >
                  To Pay (Dena Hai)
                </button>
              </div>
              <input
                type="text"
                inputMode="decimal"
                value={openingStr}
                onChange={(e) => setOpeningStr(e.target.value)}
                placeholder="0.00"
                className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 tabular-nums text-sm text-on-surface focus:border-primary focus:outline-none"
              />
            </div>
          )}

          <label className="block space-y-1">
            <span className="text-xs font-medium text-on-surface-variant">
              Credit Limit Warning (₹, 0 = Unlimited)
            </span>
            <input
              type="text"
              inputMode="decimal"
              value={creditLimitStr}
              onChange={(e) => setCreditLimitStr(e.target.value)}
              placeholder="e.g., 25000"
              className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 tabular-nums text-sm text-on-surface focus:border-primary focus:outline-none"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-on-surface-variant">Notes</span>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional payment terms or remarks"
              className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none"
            />
          </label>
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
            {saveMutation.isPending ? 'Saving...' : isEdit ? 'Save Party' : 'Create Party'}
          </button>
        </div>
      </div>
    </div>
  );
}
