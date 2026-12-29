import { useQuery } from '@tanstack/react-query';
import { Lock, Moon, ShieldCheck, Sun, User } from 'lucide-react';
import { getIndianFinancialYear, type TaxpayerType } from '@axiom/shared';
import { useUiStore } from '../../store/uiStore';
import { NAV_DESTINATIONS } from './NavigationRail';

const REGIME_LABELS: Record<TaxpayerType, string> = {
  REGULAR_GST: 'Regular GST',
  COMPOSITION: 'Composition',
  UNREGISTERED: 'Non-GST',
};

export function TopAppBar({ onRequestSwitchRole }: { onRequestSwitchRole: () => void }) {
  const { activeRoute, themeMode, toggleThemeMode } = useUiStore();
  const current = NAV_DESTINATIONS.find((d) => d.id === activeRoute);

  const { data: workspace } = useQuery({
    queryKey: ['workspace'],
    queryFn: () => window.axiom.workspace.get(),
  });

  const { data: roleSession } = useQuery({
    queryKey: ['auth', 'session'],
    queryFn: () => window.axiom.auth.getSession(),
  });

  return (
    <header className="flex h-16 shrink-0 items-center justify-between border-b border-outline-variant bg-surface px-6">
      <div className="flex items-center gap-3">
        <h1 className="text-xl font-semibold tracking-tight text-on-surface">
          {current?.label ?? 'Axiom AI'}
        </h1>
        {workspace && (
          <span className="rounded-full bg-primary-container px-2.5 py-0.5 text-xs font-medium text-on-primary-container">
            {REGIME_LABELS[workspace.taxpayerType]} · FY {getIndianFinancialYear()}
          </span>
        )}
      </div>

      <div className="flex items-center gap-2.5">
        {roleSession?.pinsEnabled && (
          <button
            type="button"
            onClick={onRequestSwitchRole}
            title="Switch Role or Lock (Ctrl+L)"
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-opacity hover:opacity-90 ${
              roleSession.activeRole === 'OWNER'
                ? 'bg-primary-container text-on-primary-container'
                : 'bg-warning-container text-warning'
            }`}
          >
            {roleSession.activeRole === 'OWNER' ? (
              <ShieldCheck className="h-3.5 w-3.5" />
            ) : (
              <User className="h-3.5 w-3.5" />
            )}
            <span>{roleSession.activeDisplayName}</span>
            <Lock className="ml-0.5 h-3 w-3 opacity-75" />
          </button>
        )}

        <div className="hidden items-center gap-1.5 rounded-full bg-receivable-container px-3 py-1 text-xs font-medium text-receivable md:flex">
          <ShieldCheck className="h-3.5 w-3.5" />
          <span>Offline-First Local DB</span>
        </div>

        <button
          type="button"
          onClick={toggleThemeMode}
          aria-label={`Switch to ${themeMode === 'light' ? 'dark' : 'light'} theme`}
          className="flex items-center gap-2 rounded-full border border-outline-variant bg-surface-container-low px-3.5 py-1.5 text-xs font-medium text-on-surface transition-colors hover:bg-surface-container-high focus-visible:outline-2 focus-visible:outline-primary"
        >
          {themeMode === 'light' ? (
            <>
              <Moon className="h-4 w-4 text-primary" />
              <span>Dark Mode</span>
            </>
          ) : (
            <>
              <Sun className="h-4 w-4 text-primary" />
              <span>Light Mode</span>
            </>
          )}
        </button>
      </div>
    </header>
  );
}
