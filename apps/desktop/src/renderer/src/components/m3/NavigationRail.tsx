import type { ComponentType } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Tooltip from '@radix-ui/react-tooltip';
import {
  BookOpen,
  Cloud,
  CloudOff,
  FileSpreadsheet,
  HardDrive,
  LayoutDashboard,
  Menu,
  Package,
  ReceiptIndianRupee,
  RefreshCw,
  ScanText,
  Settings,
  ShoppingBag,
} from 'lucide-react';
import type { AppRouteId } from '@axiom/shared/ipc';
import { useUiStore } from '../../store/uiStore';

interface NavDestination {
  id: AppRouteId;
  label: string;
  shortLabel: string;
  icon: ComponentType<{ className?: string }>;
  sliceBadge?: string;
}

export const NAV_DESTINATIONS: NavDestination[] = [
  { id: 'dashboard', label: 'Dashboard', shortLabel: 'Home', icon: LayoutDashboard },
  { id: 'billing', label: 'Sales Billing', shortLabel: 'Billing', icon: ReceiptIndianRupee },
  { id: 'parties', label: 'Parties (Khata)', shortLabel: 'Khata', icon: BookOpen },
  { id: 'purchases', label: 'Purchases & Books', shortLabel: 'Purchases', icon: ShoppingBag },
  { id: 'inventory', label: 'Inventory', shortLabel: 'Stock', icon: Package },
  { id: 'ocr-queue', label: 'OCR Queue', shortLabel: 'OCR', icon: ScanText, sliceBadge: 'S12' },
  { id: 'gst-reports', label: 'GST & Reports', shortLabel: 'GST', icon: FileSpreadsheet },
  { id: 'settings', label: 'Settings', shortLabel: 'Settings', icon: Settings },
];

function AxiomMark() {
  return (
    <svg
      width="32"
      height="32"
      viewBox="0 0 64 64"
      aria-hidden="true"
      className="shrink-0 rounded-lg shadow-xs"
    >
      <rect x="0" y="0" width="64" height="64" rx="12" fill="#4F96F7" />
      <path
        fill="#0A215C"
        d="M17.66 33.5L26.75 11L37.25 11L53 50L43.25 50L32 22.14L27.41 33.5ZM11 50L15.24 39.5L32.56 39.5L36.8 50Z"
      />
    </svg>
  );
}

export function NavigationRail() {
  const queryClient = useQueryClient();
  const { activeRoute, setActiveRoute, navExpanded, toggleNavExpanded } = useUiStore();

  const { data: workspace } = useQuery({
    queryKey: ['workspace'],
    queryFn: () => window.axiom.workspace.get(),
  });

  const { data: invSummary } = useQuery({
    queryKey: ['inventory', 'summary'],
    queryFn: () => window.axiom.inventory.getSummary(),
    enabled: Boolean(workspace),
  });

  const { data: syncStatus } = useQuery({
    queryKey: ['sync', 'status'],
    queryFn: () => window.axiom.sync.getStatus(),
    refetchInterval: 30_000,
  });

  const syncNowMutation = useMutation({
    mutationFn: () => window.axiom.sync.syncNow(),
    onSuccess: () => {
      void queryClient.invalidateQueries();
    },
  });

  const hideGstModule = workspace?.taxpayerType === 'UNREGISTERED';
  const destinations = hideGstModule
    ? NAV_DESTINATIONS.filter((d) => d.id !== 'gst-reports')
    : NAV_DESTINATIONS;
  const lowStockCount = invSummary?.lowStockCount ?? 0;

  return (
    <Tooltip.Provider delayDuration={250}>
      <aside
        aria-label="Primary navigation"
        className={`flex h-full shrink-0 flex-col border-r border-outline-variant bg-surface-container-low transition-[width] duration-200 ${
          navExpanded ? 'w-60' : 'w-[84px]'
        }`}
      >
        {/* Top brand + rail toggle */}
        <div className="flex h-16 items-center gap-3 px-4">
          <button
            type="button"
            onClick={toggleNavExpanded}
            aria-label={navExpanded ? 'Collapse navigation rail' : 'Expand navigation rail'}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-on-surface-variant transition-colors hover:bg-surface-container-highest focus-visible:outline-2 focus-visible:outline-primary"
          >
            <Menu className="h-5 w-5" />
          </button>
          {navExpanded && (
            <div className="flex items-center gap-2.5 overflow-hidden">
              <AxiomMark />
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold tracking-tight text-on-surface">
                  {workspace?.tradeName ?? 'Axiom AI'}
                </div>
                <div className="truncate text-[11px] text-on-surface-variant">
                  Axiom AI Desktop
                </div>
              </div>
            </div>
          )}
        </div>

        {!navExpanded && (
          <div className="mb-2 flex justify-center">
            <AxiomMark />
          </div>
        )}

        {/* Destinations */}
        <nav className="flex-1 space-y-1 overflow-y-auto px-2 py-2">
          {destinations.map((dest) => {
            const Icon = dest.icon;
            const isActive = activeRoute === dest.id;
            const showLowStockBadge = dest.id === 'inventory' && lowStockCount > 0;

            const button = (
              <button
                key={dest.id}
                type="button"
                onClick={() => setActiveRoute(dest.id)}
                aria-current={isActive ? 'page' : undefined}
                className={
                  navExpanded
                    ? `group flex w-full items-center gap-3 rounded-full px-4 py-2.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary ${
                        isActive
                          ? 'bg-secondary-container text-on-secondary-container'
                          : 'text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface'
                      }`
                    : `group flex w-full flex-col items-center gap-1 rounded-2xl px-1 py-1.5 text-center transition-colors focus-visible:outline-2 focus-visible:outline-primary`
                }
              >
                {navExpanded ? (
                  <>
                    <Icon className="h-5 w-5 shrink-0" />
                    <span className="flex-1 truncate text-left">{dest.label}</span>
                    {showLowStockBadge ? (
                      <span className="rounded-full bg-warning-container px-2 py-0.5 tabular-nums text-[10px] font-semibold text-warning">
                        {lowStockCount} low
                      </span>
                    ) : dest.sliceBadge ? (
                      <span className="rounded-full bg-surface-container-highest px-2 py-0.5 text-[10px] font-medium text-on-surface-variant">
                        {dest.sliceBadge}
                      </span>
                    ) : null}
                  </>
                ) : (
                  <>
                    <span
                      className={`relative flex h-8 w-14 items-center justify-center rounded-full transition-colors ${
                        isActive
                          ? 'bg-secondary-container text-on-secondary-container'
                          : 'text-on-surface-variant group-hover:bg-surface-container-high group-hover:text-on-surface'
                      }`}
                    >
                      <Icon className="h-5 w-5" />
                      {showLowStockBadge && (
                        <span className="absolute -top-0.5 right-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-warning px-1 tabular-nums text-[10px] font-bold text-white">
                          {lowStockCount}
                        </span>
                      )}
                    </span>
                    <span
                      className={`text-[11px] leading-tight ${
                        isActive ? 'font-semibold text-on-surface' : 'font-medium text-on-surface-variant'
                      }`}
                    >
                      {dest.shortLabel}
                    </span>
                  </>
                )}
              </button>
            );

            if (navExpanded) {
              return button;
            }

            return (
              <Tooltip.Root key={dest.id}>
                <Tooltip.Trigger asChild>{button}</Tooltip.Trigger>
                <Tooltip.Portal>
                  <Tooltip.Content
                    side="right"
                    sideOffset={8}
                    className="z-50 rounded-lg bg-on-surface px-2.5 py-1.5 text-xs font-medium text-surface shadow-md"
                  >
                    {dest.label}
                    {showLowStockBadge
                      ? ` (${lowStockCount} low stock)`
                      : dest.sliceBadge
                        ? ` (Slice ${dest.sliceBadge.slice(1)})`
                        : ''}
                  </Tooltip.Content>
                </Tooltip.Portal>
              </Tooltip.Root>
            );
          })}
        </nav>

        {/* Bottom Offline-First & Cloud Sync Status Pill */}
        <div className="border-t border-outline-variant p-3">
          {(() => {
            const signedIn = Boolean(syncStatus?.signedIn);
            const pending = syncStatus?.pendingOutboxCount ?? 0;
            const isSyncing = syncNowMutation.isPending || syncStatus?.status === 'SYNCING';
            const isOffline = syncStatus?.status === 'OFFLINE' || syncStatus?.status === 'ERROR';

            let primaryLabel = 'Offline Ready';
            let secondaryLabel = pending > 0 ? `Local SQLite • ${pending} queued` : 'Local SQLite WAL';
            let Icon = HardDrive;
            let iconColor = 'text-receivable';

            if (signedIn) {
              if (isSyncing) {
                primaryLabel = 'Syncing...';
                secondaryLabel = `${pending} pending`;
                Icon = RefreshCw;
                iconColor = 'text-primary animate-spin';
              } else if (isOffline) {
                primaryLabel = 'Offline';
                secondaryLabel = pending > 0 ? `${pending} pending sync` : 'Will retry on reconnect';
                Icon = CloudOff;
                iconColor = 'text-warning';
              } else {
                const minsAgo = syncStatus?.lastSyncedAt
                  ? Math.max(0, Math.floor((Date.now() - syncStatus.lastSyncedAt) / 60_000))
                  : null;
                primaryLabel =
                  minsAgo === null
                    ? 'Cloud Ready'
                    : minsAgo === 0
                      ? 'Synced • now'
                      : `Synced • ${minsAgo}m ago`;
                secondaryLabel =
                  pending > 0 ? `${pending} pending` : syncStatus?.userEmail ?? 'Cloudflare D1';
                Icon = Cloud;
                iconColor = 'text-receivable';
              }
            }

            return (
              <button
                type="button"
                onClick={() => {
                  if (signedIn) {
                    syncNowMutation.mutate();
                  } else {
                    setActiveRoute('settings');
                  }
                }}
                disabled={isSyncing}
                className={`flex w-full items-center rounded-xl bg-surface-container-high text-left text-xs text-on-surface-variant transition-colors hover:bg-surface-container-highest ${
                  navExpanded ? 'gap-2.5 px-3 py-2' : 'justify-center p-2'
                }`}
                title={
                  signedIn
                    ? `${primaryLabel} (${secondaryLabel}) — Click to Sync Now`
                    : 'Offline-First SQLite WAL — Click to configure Cloudflare D1 Sync'
                }
              >
                <Icon className={`h-4 w-4 shrink-0 ${iconColor}`} />
                {navExpanded && (
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-on-surface">{primaryLabel}</div>
                    <div className="truncate text-[11px]">{secondaryLabel}</div>
                  </div>
                )}
              </button>
            );
          })()}
        </div>
      </aside>
    </Tooltip.Provider>
  );
}
