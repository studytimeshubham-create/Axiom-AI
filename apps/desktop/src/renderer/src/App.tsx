import { useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { Mic } from 'lucide-react';
import type { LocalRole } from '@axiom/shared';
import { NavigationRail } from './components/m3/NavigationRail';
import { TopAppBar } from './components/m3/TopAppBar';
import { OwnerRequiredCard } from './features/auth/OwnerRequiredCard';
import { RoleLockOverlay } from './features/auth/RoleLockOverlay';
import { SalesBillingView } from './features/billing/SalesBillingView';
import { DashboardView } from './features/dashboard/DashboardView';
import { GstComplianceView } from './features/gst/GstComplianceView';
import { InventoryView } from './features/inventory/InventoryView';
import { PartiesKhataView } from './features/khata/PartiesKhataView';
import { PurchasesHubView } from './features/purchases/PurchasesHubView';
import { RoutePlaceholder } from './features/placeholders/RoutePlaceholder';
import { SettingsView } from './features/settings/SettingsView';
import { VoiceSideSheet } from './features/voice/VoiceSideSheet';
import { OnboardingView } from './features/workspace/OnboardingView';
import { useUiStore } from './store/uiStore';
import { applyM3Theme } from './theme/m3Theme';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      refetchOnWindowFocus: false,
    },
  },
});

function Shell() {
  const { activeRoute, setActiveRoute, setThemeMode, setNavExpanded, voiceSheetOpen, toggleVoiceSheet } =
    useUiStore();
  const [roleModal, setRoleModal] = useState<{ open: boolean; preferredRole?: LocalRole }>({
    open: false,
  });

  useEffect(() => {
    applyM3Theme('light');

    async function hydrateSettings() {
      if (!window.axiom?.system) return;
      const savedTheme = await window.axiom.system.getSetting<'light' | 'dark'>('theme_mode');
      if (savedTheme === 'light' || savedTheme === 'dark') {
        setThemeMode(savedTheme, false);
      }
      const savedNav = await window.axiom.system.getSetting<boolean>('nav_expanded');
      if (typeof savedNav === 'boolean') {
        setNavExpanded(savedNav, false);
      }
    }

    void hydrateSettings();
  }, [setThemeMode, setNavExpanded]);

  const { data: workspace, isLoading } = useQuery({
    queryKey: ['workspace'],
    queryFn: () => window.axiom.workspace.get(),
  });

  const { data: roleSession } = useQuery({
    queryKey: ['auth', 'session'],
    queryFn: () => window.axiom.auth.getSession(),
    enabled: Boolean(workspace),
  });

  // Global Ctrl+L (role lock) & Ctrl+Space (Voice Assistant) hotkeys
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l' && roleSession?.pinsEnabled) {
        e.preventDefault();
        setRoleModal({ open: true });
      } else if (e.ctrlKey && e.code === 'Space') {
        e.preventDefault();
        toggleVoiceSheet();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [roleSession?.pinsEnabled, toggleVoiceSheet]);

  // Idle auto-lock timer
  useEffect(() => {
    const mins = roleSession?.idleAutoLockMinutes ?? 0;
    if (!roleSession?.pinsEnabled || mins <= 0 || roleSession.isLocked) return;

    let timer: ReturnType<typeof setTimeout>;
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        void window.axiom.auth.lock().then(() => {
          void queryClient.invalidateQueries({ queryKey: ['auth'] });
        });
      }, mins * 60_000);
    };
    reset();
    const events = ['mousemove', 'keydown', 'mousedown'] as const;
    for (const ev of events) window.addEventListener(ev, reset);
    return () => {
      clearTimeout(timer);
      for (const ev of events) window.removeEventListener(ev, reset);
    };
  }, [roleSession?.pinsEnabled, roleSession?.idleAutoLockMinutes, roleSession?.isLocked]);

  // If user switches to UNREGISTERED while viewing gst-reports, redirect cleanly
  useEffect(() => {
    if (workspace?.taxpayerType === 'UNREGISTERED' && activeRoute === 'gst-reports') {
      setActiveRoute('dashboard');
    }
  }, [workspace?.taxpayerType, activeRoute, setActiveRoute]);

  if (isLoading) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-surface text-sm text-on-surface-variant">
        Loading Axiom AI...
      </div>
    );
  }

  if (!workspace) {
    return <OnboardingView />;
  }

  const isStaffMode = Boolean(roleSession?.pinsEnabled && roleSession.activeRole === 'STAFF');

  function renderMainContent() {
    switch (activeRoute) {
      case 'dashboard':
        return <DashboardView />;
      case 'billing':
        return <SalesBillingView />;
      case 'inventory':
        return <InventoryView />;
      case 'parties':
        return <PartiesKhataView />;
      case 'purchases':
        return (
          <PurchasesHubView
            isStaffMode={isStaffMode}
            onRequestOwnerUnlock={() => setRoleModal({ open: true, preferredRole: 'OWNER' })}
          />
        );
      case 'gst-reports':
        return isStaffMode ? (
          <OwnerRequiredCard
            title="GST Compliance & Exports (Owner Only)"
            onRequestOwnerUnlock={() => setRoleModal({ open: true, preferredRole: 'OWNER' })}
          />
        ) : (
          <GstComplianceView />
        );
      case 'settings':
        return isStaffMode ? (
          <OwnerRequiredCard
            title="Settings & Business Configuration (Owner Only)"
            onRequestOwnerUnlock={() => setRoleModal({ open: true, preferredRole: 'OWNER' })}
          />
        ) : (
          <SettingsView />
        );
      default:
        return <RoutePlaceholder route={activeRoute} />;
    }
  }

  return (
    <div className="flex h-full w-full overflow-hidden bg-surface text-on-surface">
      <NavigationRail />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopAppBar onRequestSwitchRole={() => setRoleModal({ open: true })} />
        <main className="flex-1 overflow-y-auto bg-surface">{renderMainContent()}</main>
      </div>
      {!voiceSheetOpen && (
        <button
          type="button"
          onClick={toggleVoiceSheet}
          title="Axiom Voice Assistant (Ctrl+Space)"
          aria-label="Open Axiom Voice Assistant"
          className="fixed right-6 bottom-6 z-30 flex h-14 items-center gap-2 rounded-2xl bg-primary px-4 text-xs font-semibold text-on-primary shadow-lg transition-transform hover:scale-[1.02] focus-visible:outline-2 focus-visible:outline-primary"
        >
          <Mic className="h-5 w-5" />
          <span>Voice AI</span>
        </button>
      )}
      <VoiceSideSheet />
      {roleSession?.pinsEnabled && (roleSession.isLocked || roleModal.open) && (
        <RoleLockOverlay
          session={roleSession}
          canDismiss={!roleSession.isLocked}
          preferredRole={roleModal.preferredRole}
          onClose={() => setRoleModal({ open: false })}
        />
      )}
    </div>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <Shell />
    </QueryClientProvider>
  );
}
