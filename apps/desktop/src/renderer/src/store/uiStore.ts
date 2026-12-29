import { create } from 'zustand';
import type { AppRouteId, ThemeMode } from '@axiom/shared/ipc';
import { applyM3Theme } from '../theme/m3Theme';

interface UiStore {
  activeRoute: AppRouteId;
  themeMode: ThemeMode;
  navExpanded: boolean;
  setActiveRoute: (route: AppRouteId) => void;
  setThemeMode: (mode: ThemeMode, persist?: boolean) => void;
  toggleThemeMode: () => void;
  setNavExpanded: (expanded: boolean, persist?: boolean) => void;
  toggleNavExpanded: () => void;
}

export const useUiStore = create<UiStore>((set, get) => ({
  activeRoute: 'dashboard',
  themeMode: 'light',
  navExpanded: false,
  setActiveRoute: (activeRoute) => set({ activeRoute }),
  setThemeMode: (themeMode, persist = true) => {
    applyM3Theme(themeMode);
    set({ themeMode });
    if (persist && window.axiom?.system) {
      void window.axiom.system.setSetting('theme_mode', themeMode);
    }
  },
  toggleThemeMode: () => {
    const next: ThemeMode = get().themeMode === 'light' ? 'dark' : 'light';
    get().setThemeMode(next, true);
  },
  setNavExpanded: (navExpanded, persist = true) => {
    set({ navExpanded });
    if (persist && window.axiom?.system) {
      void window.axiom.system.setSetting('nav_expanded', navExpanded);
    }
  },
  toggleNavExpanded: () => {
    get().setNavExpanded(!get().navExpanded, true);
  },
}));
