import { Moon, Sun } from 'lucide-react';
import { useUiStore } from '../../store/uiStore';
import { BusinessProfileForm } from './BusinessProfileForm';

export function OnboardingView() {
  const { themeMode, toggleThemeMode } = useUiStore();

  return (
    <div className="flex min-h-full flex-col bg-surface text-on-surface">
      <header className="flex h-16 items-center justify-between border-b border-outline-variant px-6">
        <div className="flex items-center gap-3">
          <svg width="32" height="32" viewBox="0 0 64 64" aria-hidden="true" className="rounded-lg">
            <rect x="0" y="0" width="64" height="64" rx="12" fill="#4F96F7" />
            <path
              fill="#0A215C"
              d="M17.66 33.5L26.75 11L37.25 11L53 50L43.25 50L32 22.14L27.41 33.5ZM11 50L15.24 39.5L32.56 39.5L36.8 50Z"
            />
          </svg>
          <div>
            <div className="text-base font-semibold leading-tight">Axiom AI</div>
            <div className="text-xs text-on-surface-variant">First-Run Business Setup</div>
          </div>
        </div>
        <button
          type="button"
          onClick={toggleThemeMode}
          className="inline-flex items-center gap-2 rounded-full border border-outline-variant bg-surface-container-low px-3.5 py-1.5 text-xs font-medium text-on-surface hover:bg-surface-container-high"
        >
          {themeMode === 'light' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
          <span>{themeMode === 'light' ? 'Dark Mode' : 'Light Mode'}</span>
        </button>
      </header>

      <main className="mx-auto w-full max-w-4xl flex-1 p-6">
        <div className="mb-6 space-y-1">
          <span className="rounded-full bg-primary-container px-3 py-1 text-xs font-semibold text-on-primary-container">
            100% Offline Setup · Local SQLite
          </span>
          <h1 className="pt-2 text-2xl font-semibold tracking-tight text-on-surface">
            Set up your shop profile
          </h1>
          <p className="text-sm text-on-surface-variant">
            Choose your Indian GST taxpayer regime and shop details. You can change your regime or
            profile anytime in Settings.
          </p>
        </div>

        <div className="rounded-3xl border border-outline-variant bg-surface-container-low p-6">
          <BusinessProfileForm
            initialWorkspace={null}
            submitLabel="Complete Setup & Open Axiom AI"
          />
        </div>
      </main>
    </div>
  );
}
