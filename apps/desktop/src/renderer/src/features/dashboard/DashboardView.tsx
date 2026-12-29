import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Database,
  FolderArchive,
  Languages,
  Package,
  Palette,
  RefreshCw,
  Shield,
  Store,
} from 'lucide-react';
import { formatPaiseToInr, getIndianFinancialYear, getStateNameByCode } from '@axiom/shared';
import { useUiStore } from '../../store/uiStore';

const inrFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
});

export function DashboardView() {
  const { themeMode, setActiveRoute } = useUiStore();
  const { data: health, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['system', 'health'],
    queryFn: () => window.axiom.system.getHealth(),
  });

  const { data: workspace } = useQuery({
    queryKey: ['workspace'],
    queryFn: () => window.axiom.workspace.get(),
  });

  const { data: invSummary } = useQuery({
    queryKey: ['inventory', 'summary'],
    queryFn: () => window.axiom.inventory.getSummary(),
    enabled: Boolean(workspace),
  });

  const { data: khataSummary } = useQuery({
    queryKey: ['khata', 'summary'],
    queryFn: () => window.axiom.khata.getSummary(),
    enabled: Boolean(workspace),
  });

  const { data: salesSummary } = useQuery({
    queryKey: ['billing', 'summary'],
    queryFn: () => window.axiom.billing.getSummary(),
    enabled: Boolean(workspace),
  });

  const requireIsBlocked =
    typeof (window as unknown as Record<string, unknown>)['require'] === 'undefined';
  const bridgeActive = typeof window.axiom?.system?.getHealth === 'function';

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      {/* Business Banner */}
      <section className="rounded-3xl bg-primary-container p-6 text-on-primary-container">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold tracking-wider uppercase opacity-80">
              <Store className="h-3.5 w-3.5" />
              <span>
                {workspace
                  ? `${getStateNameByCode(workspace.stateCode) ?? workspace.stateCode} (${workspace.stateCode}) · FY ${getIndianFinancialYear()}`
                  : 'Axiom AI Desktop'}
              </span>
            </div>
            <h2 className="text-2xl font-semibold tracking-tight">
              {workspace?.tradeName ?? 'Axiom AI'}
            </h2>
            <p className="max-w-2xl text-sm opacity-90">
              {workspace?.gstin
                ? `GSTIN: ${workspace.gstin} · ${workspace.taxpayerType === 'REGULAR_GST' ? 'Regular GST' : 'Composition Scheme'}`
                : 'Unregistered / Non-GST Retail Mode · Offline-first SQLite WAL'}
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setActiveRoute('billing')}
              className="inline-flex items-center gap-2 rounded-full bg-primary px-4 py-2.5 text-sm font-medium text-on-primary transition-opacity hover:opacity-90"
            >
              <span>New Invoice</span>
              <ArrowRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setActiveRoute('inventory')}
              className="inline-flex items-center gap-2 rounded-full border border-on-primary-container/25 px-4 py-2.5 text-sm font-medium transition-opacity hover:opacity-85"
            >
              <Package className="h-4 w-4" />
              <span>Inventory</span>
            </button>
            <button
              type="button"
              onClick={() => void refetch()}
              disabled={isFetching}
              className="inline-flex items-center gap-2 rounded-full border border-on-primary-container/25 px-3 py-2.5 text-sm font-medium transition-opacity hover:opacity-85 disabled:opacity-60"
            >
              <RefreshCw className={`h-4 w-4 ${isFetching ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
      </section>

      {/* Live Khata & Inventory KPI Snapshot */}
      {(invSummary || khataSummary) && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <button
            type="button"
            onClick={() => setActiveRoute('parties')}
            className="rounded-3xl border border-outline-variant bg-surface-container-low p-4 text-left transition-colors hover:bg-surface-container"
          >
            <div className="text-xs font-medium text-on-surface-variant">
              To Receive (Lena Hai)
            </div>
            <div className="mt-1 tabular-nums text-2xl font-semibold text-receivable">
              {formatPaiseToInr(khataSummary?.totalReceivablePaise ?? 0)}
            </div>
            <div className="mt-1 text-[11px] text-on-surface-variant">
              {khataSummary?.customerCount ?? 0} Customers
            </div>
          </button>

          <button
            type="button"
            onClick={() => setActiveRoute('parties')}
            className="rounded-3xl border border-outline-variant bg-surface-container-low p-4 text-left transition-colors hover:bg-surface-container"
          >
            <div className="text-xs font-medium text-on-surface-variant">To Pay (Dena Hai)</div>
            <div className="mt-1 tabular-nums text-2xl font-semibold text-payable">
              {formatPaiseToInr(khataSummary?.totalPayablePaise ?? 0)}
            </div>
            <div className="mt-1 text-[11px] text-on-surface-variant">
              {khataSummary?.supplierCount ?? 0} Suppliers
            </div>
          </button>

          <button
            type="button"
            onClick={() => setActiveRoute('inventory')}
            className="rounded-3xl border border-outline-variant bg-surface-container-low p-4 text-left transition-colors hover:bg-surface-container"
          >
            <div className="flex items-center justify-between text-xs font-medium text-on-surface-variant">
              <span>Catalog SKUs / Low Stock</span>
              {(invSummary?.lowStockCount ?? 0) > 0 && (
                <AlertTriangle className="h-4 w-4 text-warning" />
              )}
            </div>
            <div className="mt-1 tabular-nums text-2xl font-semibold text-on-surface">
              {invSummary?.totalItems ?? 0}
              <span className="ml-2 text-sm font-medium text-warning">
                ({invSummary?.lowStockCount ?? 0} low)
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setActiveRoute('billing')}
            className="rounded-3xl border border-outline-variant bg-surface-container-low p-4 text-left transition-colors hover:bg-surface-container"
          >
            <div className="text-xs font-medium text-on-surface-variant">
              Today&apos;s Sales ({salesSummary?.totalInvoicesCount ?? 0} bills)
            </div>
            <div className="mt-1 tabular-nums text-2xl font-semibold text-on-surface">
              {formatPaiseToInr(salesSummary?.todaySalesPaise ?? 0)}
            </div>
            <div className="mt-1 text-[11px] text-on-surface-variant">
              Month: {formatPaiseToInr(salesSummary?.monthSalesPaise ?? 0)}
            </div>
          </button>
        </div>
      )}

      {/* Primary Status Cards Grid */}
      <div className="grid gap-5 md:grid-cols-2">
        {/* SQLite & Migrations Health Card */}
        <section className="rounded-3xl border border-outline-variant bg-surface-container-low p-5">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-secondary-container text-on-secondary-container">
                <Database className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-on-surface">Local SQLite Health</h3>
                <p className="text-xs text-on-surface-variant">
                  Fetched over Zod-validated IPC from Electron Main
                </p>
              </div>
            </div>
            {health?.journalMode === 'wal' && (
              <span className="inline-flex items-center gap-1 rounded-full bg-receivable-container px-2.5 py-1 text-xs font-semibold text-receivable">
                <CheckCircle2 className="h-3.5 w-3.5" />
                WAL Active
              </span>
            )}
          </div>

          {isLoading && (
            <p className="text-sm text-on-surface-variant">Checking local database status...</p>
          )}

          {isError && (
            <div className="rounded-2xl bg-error-container p-3 text-sm text-on-error-container">
              Failed to query system health:{' '}
              {error instanceof Error ? error.message : 'Unknown IPC error'}
            </div>
          )}

          {health && (
            <dl className="space-y-2.5 text-sm">
              <div className="flex items-center justify-between gap-4 rounded-xl bg-surface-container px-3 py-2">
                <dt className="text-on-surface-variant">Journal Mode</dt>
                <dd className="font-mono font-semibold uppercase text-on-surface">
                  {health.journalMode}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 rounded-xl bg-surface-container px-3 py-2">
                <dt className="text-on-surface-variant">Synchronous / Foreign Keys</dt>
                <dd className="tabular-nums font-medium text-on-surface">
                  FULL ({health.synchronousMode}) · FK {health.foreignKeysEnabled ? 'ON' : 'OFF'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 rounded-xl bg-surface-container px-3 py-2">
                <dt className="text-on-surface-variant">Applied Migrations</dt>
                <dd className="font-mono text-xs font-medium text-on-surface">
                  {health.migrationsApplied.join(', ')}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 rounded-xl bg-surface-container px-3 py-2">
                <dt className="text-on-surface-variant">Device ID</dt>
                <dd className="truncate font-mono text-xs text-on-surface" title={health.deviceId}>
                  {health.deviceId}
                </dd>
              </div>
              <div className="rounded-xl bg-surface-container px-3 py-2">
                <dt className="text-xs text-on-surface-variant">SQLite Path</dt>
                <dd className="mt-0.5 break-all font-mono text-xs text-on-surface">
                  {health.dbPath}
                </dd>
              </div>
            </dl>
          )}
        </section>

        {/* Security & Local Blob Store Card */}
        <section className="space-y-5">
          <div className="rounded-3xl border border-outline-variant bg-surface-container-low p-5">
            <div className="mb-3 flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-secondary-container text-on-secondary-container">
                <Shield className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-on-surface">
                  Electron Process Isolation
                </h3>
                <p className="text-xs text-on-surface-variant">
                  Strict sandboxed renderer &amp; ContextBridge verification
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-xl bg-surface-container p-3">
                <div className="text-on-surface-variant">window.require</div>
                <div className="mt-1 font-semibold text-receivable">
                  {requireIsBlocked ? 'undefined (Sandboxed)' : 'EXPOSED (ERROR)'}
                </div>
              </div>
              <div className="rounded-xl bg-surface-container p-3">
                <div className="text-on-surface-variant">window.axiom Bridge</div>
                <div className="mt-1 font-semibold text-receivable">
                  {bridgeActive ? 'Active & Typed' : 'Missing'}
                </div>
              </div>
              <div className="rounded-xl bg-surface-container p-3">
                <div className="text-on-surface-variant">Runtime</div>
                <div className="mt-1 tabular-nums font-medium text-on-surface">
                  {health ? `Electron ${health.electronVersion} · Node ${health.nodeVersion}` : '—'}
                </div>
              </div>
              <div className="rounded-xl bg-surface-container p-3">
                <div className="text-on-surface-variant">Platform / Uptime</div>
                <div className="mt-1 tabular-nums font-medium text-on-surface">
                  {health ? `${health.platform} · ${Math.round(health.uptimeMs / 1000)}s` : '—'}
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-3xl border border-outline-variant bg-surface-container-low p-5">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-warning-container text-warning">
                  <FolderArchive className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-on-surface">
                    Blob Storage Adapter (R2 On Hold)
                  </h3>
                  <p className="text-xs text-on-surface-variant">
                    Mode: <span className="font-mono">{health?.blobStoreMode ?? 'local_fallback'}</span>
                  </p>
                </div>
              </div>
            </div>
            <p className="break-all rounded-xl bg-surface-container px-3 py-2 font-mono text-xs text-on-surface">
              {health?.blobStorePath ?? 'Initializing local blob store...'}
            </p>
          </div>
        </section>
      </div>

      {/* Offline Indic Script & Indian Number Formatting Verification */}
      <section className="rounded-3xl border border-outline-variant bg-surface-container-low p-5">
        <div className="mb-4 flex items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-tertiary-container text-on-tertiary-container">
            <Languages className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-on-surface">
              Offline Multilingual Typography &amp; Indian Currency Check
            </h3>
            <p className="text-xs text-on-surface-variant">
              Bundled Noto Sans, Noto Sans Devanagari &amp; Noto Sans Gujarati — zero internet required
            </p>
          </div>
        </div>

        <div className="grid gap-3 md:grid-cols-3">
          <div className="rounded-2xl bg-surface-container p-4">
            <div className="text-xs font-medium text-on-surface-variant">English + en-IN Tabular</div>
            <div className="mt-1.5 text-sm font-medium text-on-surface">
              Sharma Kirana Store · FY 2026-27
            </div>
            <div className="mt-2 tabular-nums text-lg font-semibold text-receivable">
              {inrFormatter.format(123456.75)}
            </div>
          </div>
          <div className="rounded-2xl bg-surface-container p-4">
            <div className="text-xs font-medium text-on-surface-variant">Hindi (हिन्दी · Devanagari)</div>
            <div className="mt-1.5 text-sm font-medium text-on-surface">
              रमेश पटेल के खाते में ₹500 जमा करो
            </div>
            <div className="mt-2 tabular-nums text-xs text-on-surface-variant">
              आज की कुल बिक्री: {inrFormatter.format(24850)}
            </div>
          </div>
          <div className="rounded-2xl bg-surface-container p-4">
            <div className="text-xs font-medium text-on-surface-variant">Gujarati (ગુજરાતી)</div>
            <div className="mt-1.5 text-sm font-medium text-on-surface">
              શર્માજીનું ખાતું · આજનું કુલ વેચાણ
            </div>
            <div className="mt-2 tabular-nums text-xs text-on-surface-variant">
              બાકી ઉધાર: {inrFormatter.format(8450)}
            </div>
          </div>
        </div>
      </section>

      {/* Material 3 Tonal Surface & Semantic Token Preview */}
      <section className="rounded-3xl border border-outline-variant bg-surface-container-low p-5">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-primary-container text-on-primary-container">
              <Palette className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-on-surface">
                Material 3 Tonal Palette ({themeMode === 'light' ? 'Light' : 'Dark'})
              </h3>
              <p className="text-xs text-on-surface-variant">
                Seeded from Axiom Brand Navy (#0A215C) &amp; Accent Blue (#4F96F7)
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 text-xs sm:grid-cols-4 lg:grid-cols-6">
          <div className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-3">
            <div className="font-medium text-on-surface">Lowest</div>
            <div className="text-[11px] text-on-surface-variant">Surface</div>
          </div>
          <div className="rounded-2xl border border-outline-variant bg-surface-container-low p-3">
            <div className="font-medium text-on-surface">Low</div>
            <div className="text-[11px] text-on-surface-variant">Surface</div>
          </div>
          <div className="rounded-2xl border border-outline-variant bg-surface-container p-3">
            <div className="font-medium text-on-surface">Default</div>
            <div className="text-[11px] text-on-surface-variant">Surface</div>
          </div>
          <div className="rounded-2xl border border-outline-variant bg-surface-container-high p-3">
            <div className="font-medium text-on-surface">High</div>
            <div className="text-[11px] text-on-surface-variant">Surface</div>
          </div>
          <div className="rounded-2xl bg-receivable-container p-3 text-receivable">
            <div className="font-semibold">Receivable</div>
            <div className="text-[11px] opacity-85">Jama / Lena Hai</div>
          </div>
          <div className="rounded-2xl bg-payable-container p-3 text-payable">
            <div className="font-semibold">Payable</div>
            <div className="text-[11px] opacity-85">Udhar / Dena Hai</div>
          </div>
        </div>
      </section>
    </div>
  );
}
