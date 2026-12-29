import { Lock, ShieldCheck } from 'lucide-react';

interface OwnerRequiredCardProps {
  title: string;
  description?: string;
  onRequestOwnerUnlock: () => void;
}

export function OwnerRequiredCard({
  title,
  description = 'This module is restricted to Owner PIN mode. Counter Staff can continue billing, recording customer Jama receipts, and checking stock levels.',
  onRequestOwnerUnlock,
}: OwnerRequiredCardProps) {
  return (
    <div className="mx-auto max-w-xl p-8">
      <div className="rounded-3xl border border-outline-variant bg-surface-container-low p-8 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-warning-container text-warning">
          <Lock className="h-7 w-7" />
        </div>
        <h2 className="mt-4 text-lg font-semibold text-on-surface">{title}</h2>
        <p className="mx-auto mt-2 max-w-md text-xs text-on-surface-variant">{description}</p>
        <button
          type="button"
          onClick={onRequestOwnerUnlock}
          className="mt-5 inline-flex items-center gap-2 rounded-full bg-primary px-5 py-2.5 text-xs font-semibold text-on-primary hover:opacity-90"
        >
          <ShieldCheck className="h-4 w-4" />
          <span>Unlock as Owner (Ctrl+L)</span>
        </button>
      </div>
    </div>
  );
}
