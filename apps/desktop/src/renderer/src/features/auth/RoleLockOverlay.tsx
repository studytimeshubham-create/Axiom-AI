import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, KeyRound, Lock, ShieldCheck, User, X } from 'lucide-react';
import type { LocalRole, RoleSessionDto } from '@axiom/shared';

interface RoleLockOverlayProps {
  session: RoleSessionDto;
  canDismiss: boolean;
  preferredRole?: LocalRole;
  onClose?: () => void;
}

export function RoleLockOverlay({
  session,
  canDismiss,
  preferredRole,
  onClose,
}: RoleLockOverlayProps) {
  const queryClient = useQueryClient();
  const [targetRole, setTargetRole] = useState<LocalRole | undefined>(preferredRole);
  const [pin, setPin] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const unlockMutation = useMutation({
    mutationFn: () =>
      window.axiom.auth.unlockWithPin({
        pin,
        targetRole,
      }),
    onSuccess: () => {
      setPin('');
      setErrorMsg(null);
      void queryClient.invalidateQueries({ queryKey: ['auth'] });
      void queryClient.invalidateQueries({ queryKey: ['reports'] });
      void queryClient.invalidateQueries({ queryKey: ['gst'] });
      void queryClient.invalidateQueries({ queryKey: ['expenses'] });
      onClose?.();
    },
    onError: (err) => {
      setPin('');
      const msg = err instanceof Error ? err.message : 'Invalid PIN';
      setErrorMsg(
        msg
          .replace(/^Error invoking remote method '[^']+':\s*/, '')
          .replace(/^Error:\s*/, ''),
      );
    },
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    unlockMutation.mutate();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div className="relative w-full max-w-sm overflow-hidden rounded-3xl border border-outline-variant bg-surface-container-low p-6 shadow-2xl">
        {canDismiss && onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close role switcher"
            className="absolute top-4 right-4 flex h-8 w-8 items-center justify-center rounded-full text-on-surface-variant hover:bg-surface-container-high"
          >
            <X className="h-4 w-4" />
          </button>
        )}

        <div className="text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-primary-container text-on-primary-container">
            <Lock className="h-6 w-6" />
          </div>
          <h2 className="mt-3 text-lg font-semibold text-on-surface">
            {session.isLocked ? 'Axiom AI Locked' : 'Switch Role / Unlock'}
          </h2>
          <p className="mt-1 text-xs text-on-surface-variant">
            Enter your 4–6 digit Owner or Staff PIN
          </p>
        </div>

        {session.staffEnabled && (
          <div className="mt-4 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setTargetRole('OWNER')}
              className={`flex items-center justify-center gap-1.5 rounded-2xl border py-2 text-xs font-semibold transition-colors ${
                targetRole === 'OWNER'
                  ? 'border-primary bg-primary-container text-on-primary-container'
                  : 'border-outline-variant bg-surface-container text-on-surface-variant'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>{session.ownerDisplayName}</span>
            </button>
            <button
              type="button"
              onClick={() => setTargetRole('STAFF')}
              className={`flex items-center justify-center gap-1.5 rounded-2xl border py-2 text-xs font-semibold transition-colors ${
                targetRole === 'STAFF'
                  ? 'border-warning bg-warning-container text-warning'
                  : 'border-outline-variant bg-surface-container text-on-surface-variant'
              }`}
            >
              <User className="h-3.5 w-3.5" />
              <span>{session.staffDisplayName ?? 'Staff'}</span>
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {errorMsg && (
            <div className="flex items-start gap-2 rounded-2xl bg-error-container px-3 py-2 text-xs text-on-error-container">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="relative">
            <KeyRound className="pointer-events-none absolute top-3 left-3.5 h-4 w-4 text-on-surface-variant" />
            <input
              type="password"
              inputMode="numeric"
              pattern="[0-9]{4,6}"
              maxLength={6}
              required
              autoFocus
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="••••"
              className="w-full rounded-2xl border border-outline-variant bg-surface-container-lowest py-2.5 pr-4 pl-10 text-center font-mono text-xl tracking-[0.45em] text-on-surface focus:border-primary focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={pin.length < 4 || unlockMutation.isPending}
            className="w-full rounded-full bg-primary py-2.5 text-sm font-semibold text-on-primary hover:opacity-90 disabled:opacity-50"
          >
            {unlockMutation.isPending ? 'Verifying...' : 'Unlock'}
          </button>
        </form>
      </div>
    </div>
  );
}
