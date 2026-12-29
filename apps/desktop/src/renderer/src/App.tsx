import { useEffect } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NavigationRail } from './components/m3/NavigationRail';
import { TopAppBar } from './components/m3/TopAppBar';
import { DashboardView } from './features/dashboard/DashboardView';
import { RoutePlaceholder } from './features/placeholders/RoutePlaceholder';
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
  const { activeRoute, setThemeMode, setNavExpanded } = useUiStore();

  useEffect(() => {
    // Apply default light tokens immediately so first paint is styled
    applyM3Theme('light');

    // Hydrate persisted UI preferences from local SQLite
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

  return (
    <div className="flex h-full w-full overflow-hidden bg-surface text-on-surface">
      <NavigationRail />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopAppBar />
        <main className="flex-1 overflow-y-auto bg-surface">
          {activeRoute === 'dashboard' ? (
            <DashboardView />
          ) : (
            <RoutePlaceholder route={activeRoute} />
          )}
        </main>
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
