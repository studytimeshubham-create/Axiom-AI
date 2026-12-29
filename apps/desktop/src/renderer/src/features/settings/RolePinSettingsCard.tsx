import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Lock, Shield, Trash2 } from 'lucide-react';

export function RolePinSettingsCard() {
  const queryClient = useQueryClient();
  const { data: session } = useQuery({
    queryKey: ['auth', 'session'],
    queryFn: () => window.axiom.auth.getSession(),
  });

  const [ownerName, setOwnerName] = useState(session?.ownerDisplayName ?? 'Owner');
  const [ownerPin, setOwnerPin] = useState('');
  const [enableStaff, setEnableStaff] = useState(session?.staffEnabled ?? true);
  const [staffName, setStaffName] = useState(session?.staffDisplayName ?? 'Counter Staff');
  const [staffPin, setStaffPin] = useState('');
  const [idleMinutes, setIdleMinutes] = useState(session?.idleAutoLockMinutes ?? 0);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const saveMutation = useMutation({
    mutationFn: async () => {
      await window.axiom.auth.configurePins({
        ownerName,
        ownerPin,
        enableStaff,
        staffName,
        staffPin: enableStaff ? staffPin : undefined,
      });
      return window.axiom.auth.setIdleLockMinutes(idleMinutes);
    },
    onSuccess: () => {
      setOwnerPin('');
      setStaffPin('');
      setErrorMsg(null);
      setStatusMsg('Role PINs saved securely with scrypt hashing. Press Ctrl+L anytime to switch roles.');
      void queryClient.invalidateQueries({ queryKey: ['auth'] });
    },
    onError: (err) => {
      setStatusMsg(null);
      const msg = err instanceof Error ? err.message : 'Failed to save Role PINs';
      setErrorMsg(msg.replace(/^Error invoking remote method '[^']+':\s*/, ''));
    },
  });

  const disableMutation = useMutation({
    mutationFn: () => window.axiom.auth.disablePins(),
    onSuccess: () => {
      setErrorMsg(null);
      setStatusMsg('Role PIN protection disabled.');
      void queryClient.invalidateQueries({ queryKey: ['auth'] });
    },
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    saveMutation.mutate();
  }

  return (
    <section className="rounded-3xl border border-outline-variant bg-surface-container-low p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-primary-container text-on-primary-container">
            <Shield className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-on-surface">
              Local Owner &amp; Staff Role PINs
            </h2>
            <p className="text-xs text-on-surface-variant">
              Main-process IPC security — Staff can bill &amp; collect Jama; Owner PIN protects P&amp;L, GST exports, voids &amp; Settings.
            </p>
          </div>
        </div>

        <span
          className={`rounded-full px-3 py-1 text-xs font-semibold ${
            session?.pinsEnabled
              ? 'bg-receivable-container text-receivable'
              : 'bg-surface-container-highest text-on-surface-variant'
          }`}
        >
          {session?.pinsEnabled ? 'PIN Protection Active' : 'Not Configured'}
        </span>
      </div>

      {statusMsg && (
        <div className="mb-4 flex items-center gap-2 rounded-2xl bg-receivable-container px-4 py-2.5 text-xs font-medium text-receivable">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="mb-4 flex items-start gap-2 rounded-2xl bg-error-container px-4 py-2.5 text-xs text-on-error-container">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid gap-4 md:grid-cols-2">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-on-surface-variant">Owner Display Name</span>
            <input
              type="text"
              required
              value={ownerName}
              onChange={(e) => setOwnerName(e.target.value)}
              placeholder="e.g., Rajeshbhai (Owner)"
              className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm text-on-surface"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-on-surface-variant">
              Owner PIN (4–6 digits) *
            </span>
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              required
              value={ownerPin}
              onChange={(e) => setOwnerPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="e.g., 1234"
              className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 font-mono text-sm tracking-widest text-on-surface"
            />
          </label>
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-on-surface">
          <input
            type="checkbox"
            checked={enableStaff}
            onChange={(e) => setEnableStaff(e.target.checked)}
            className="h-4 w-4 accent-primary"
          />
          <span>Enable Counter Staff PIN (restricted billing &amp; customer receipt role)</span>
        </label>

        {enableStaff && (
          <div className="grid gap-4 rounded-2xl border border-outline-variant bg-surface-container p-4 md:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-on-surface-variant">Staff Display Name</span>
              <input
                type="text"
                value={staffName}
                onChange={(e) => setStaffName(e.target.value)}
                placeholder="e.g., Suresh (Counter)"
                className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm text-on-surface"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-on-surface-variant">
                Staff PIN (4–6 digits, different from Owner) *
              </span>
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                required={enableStaff}
                value={staffPin}
                onChange={(e) => setStaffPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="e.g., 5678"
                className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 font-mono text-sm tracking-widest text-on-surface"
              />
            </label>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <label className="flex items-center gap-2 text-xs text-on-surface-variant">
            <Lock className="h-3.5 w-3.5" />
            <span>Idle Auto-Lock:</span>
            <select
              value={idleMinutes}
              onChange={(e) => setIdleMinutes(Number(e.target.value))}
              className="rounded-xl border border-outline-variant bg-surface-container-lowest px-2.5 py-1 text-xs text-on-surface"
            >
              <option value={0}>Off</option>
              <option value={5}>5 minutes</option>
              <option value={15}>15 minutes</option>
              <option value={30}>30 minutes</option>
            </select>
          </label>

          <div className="flex items-center gap-2">
            {session?.pinsEnabled && (
              <button
                type="button"
                onClick={() => disableMutation.mutate()}
                disabled={disableMutation.isPending}
                className="inline-flex items-center gap-1.5 rounded-full border border-outline-variant px-4 py-2 text-xs font-medium text-payable hover:bg-payable-container"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Disable PINs
              </button>
            )}
            <button
              type="submit"
              disabled={saveMutation.isPending}
              className="rounded-full bg-primary px-5 py-2 text-xs font-semibold text-on-primary hover:opacity-90 disabled:opacity-60"
            >
              {saveMutation.isPending ? 'Saving...' : 'Save Role PINs'}
            </button>
          </div>
        </div>
      </form>
    </section>
  );
}
