import { useQuery } from '@tanstack/react-query';
import { Cloud, KeyRound, Moon, Shield, Sun } from 'lucide-react';
import { useUiStore } from '../../store/uiStore';
import { BusinessProfileForm } from '../workspace/BusinessProfileForm';

export function SettingsView() {
  const { themeMode, setThemeMode } = useUiStore();
  const { data: workspace } = useQuery({
    queryKey: ['workspace'],
    queryFn: () => window.axiom.workspace.get(),
  });

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6">
      <section className="rounded-3xl border border-outline-variant bg-surface-container-low p-6">
        <div className="mb-5">
          <h2 className="text-lg font-semibold text-on-surface">
            Business Profile &amp; Taxpayer Regime
          </h2>
          <p className="text-xs text-on-surface-variant">
            Switching between Regular GST, Composition, and Unregistered immediately adapts billing
            rules and navigation.
          </p>
        </div>
        <BusinessProfileForm initialWorkspace={workspace ?? null} />
      </section>

      <section className="rounded-3xl border border-outline-variant bg-surface-container-low p-6">
        <h2 className="text-base font-semibold text-on-surface">Appearance</h2>
        <p className="mt-1 text-xs text-on-surface-variant">
          Material 3 theme preference persisted in local SQLite (`local_settings`).
        </p>
        <div className="mt-4 flex gap-3">
          <button
            type="button"
            onClick={() => setThemeMode('light', true)}
            className={`flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium transition-colors ${
              themeMode === 'light'
                ? 'bg-primary text-on-primary'
                : 'border border-outline-variant bg-surface-container text-on-surface hover:bg-surface-container-high'
            }`}
          >
            <Sun className="h-4 w-4" />
            Light Theme
          </button>
          <button
            type="button"
            onClick={() => setThemeMode('dark', true)}
            className={`flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium transition-colors ${
              themeMode === 'dark'
                ? 'bg-primary text-on-primary'
                : 'border border-outline-variant bg-surface-container text-on-surface hover:bg-surface-container-high'
            }`}
          >
            <Moon className="h-4 w-4" />
            Dark Theme
          </button>
        </div>
      </section>

      <div className="grid gap-4 md:grid-cols-3">
        <div className="rounded-2xl border border-outline-variant bg-surface-container-low p-4">
          <Shield className="h-5 w-5 text-primary" />
          <div className="mt-2 text-sm font-semibold text-on-surface">Owner &amp; Staff PINs</div>
          <p className="mt-1 text-xs text-on-surface-variant">Coming in Slice 8</p>
        </div>
        <div className="rounded-2xl border border-outline-variant bg-surface-container-low p-4">
          <Cloud className="h-5 w-5 text-primary" />
          <div className="mt-2 text-sm font-semibold text-on-surface">Cloudflare D1 Sync</div>
          <p className="mt-1 text-xs text-on-surface-variant">Coming in Slice 9</p>
        </div>
        <div className="rounded-2xl border border-outline-variant bg-surface-container-low p-4">
          <KeyRound className="h-5 w-5 text-primary" />
          <div className="mt-2 text-sm font-semibold text-on-surface">AI &amp; Maya TTS</div>
          <p className="mt-1 text-xs text-on-surface-variant">Coming in Slice 10</p>
        </div>
      </div>
    </div>
  );
}
