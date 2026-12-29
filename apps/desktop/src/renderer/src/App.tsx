import { useEffect } from 'react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { NavigationRail } from './components/m3/NavigationRail';
import { TopAppBar } from './components/m3/TopAppBar';
import { SalesBillingView } from './features/billing/SalesBillingView';
import { DashboardView } from './features/dashboard/DashboardView';
import { GstComplianceView } from './features/gst/GstComplianceView';
import { InventoryView } from './features/inventory/InventoryView';
import { PartiesKhataView } from './features/khata/PartiesKhataView';
import { PurchasesHubView } from './features/purchases/PurchasesHubView';
import { RoutePlaceholder } from './features/placeholders/RoutePlaceholder';
import { SettingsView } from './features/settings/SettingsView';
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
  const { activeRoute, setActiveRoute, setThemeMode, setNavExpanded } = useUiStore();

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
        return <PurchasesHubView />;
      case 'gst-reports':
        return <GstComplianceView />;
      case 'settings':
        return <SettingsView />;
      default:
        return <RoutePlaceholder route={activeRoute} />;
    }
  }

  return (
    <div className="flex h-full w-full overflow-hidden bg-surface text-on-surface">
      <NavigationRail />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopAppBar />
        <main className="flex-1 overflow-y-auto bg-surface">{renderMainContent()}</main>
      </div>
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
