import { create } from 'zustand';
import type { AppRouteId, ThemeMode } from '@axiom/shared/ipc';
import { applyM3Theme } from '../theme/m3Theme';

export interface VoiceNavTarget {
  partyId?: string | null;
  searchQuery?: string | null;
  openNewBill?: boolean;
  nonce: number;
}

interface UiStore {
  activeRoute: AppRouteId;
  themeMode: ThemeMode;
  navExpanded: boolean;
  voiceSheetOpen: boolean;
  voiceNavTarget: VoiceNavTarget | null;
  setActiveRoute: (route: AppRouteId) => void;
  navigateFromVoice: (
    route: AppRouteId,
    target?: { partyId?: string | null; searchQuery?: string | null; openNewBill?: boolean },
  ) => void;
  clearVoiceNavTarget: () => void;
  setVoiceSheetOpen: (open: boolean) => void;
  toggleVoiceSheet: () => void;
  setThemeMode: (mode: ThemeMode, persist?: boolean) => void;
  toggleThemeMode: () => void;
  setNavExpanded: (expanded: boolean, persist?: boolean) => void;
  toggleNavExpanded: () => void;
}

export const useUiStore = create<UiStore>((set, get) => ({
  activeRoute: 'dashboard',
  themeMode: 'light',
  navExpanded: false,
  voiceSheetOpen: false,
  voiceNavTarget: null,
  setActiveRoute: (activeRoute) => set({ activeRoute }),
  navigateFromVoice: (route, target) =>
    set({
      activeRoute: route,
      voiceNavTarget: target
        ? {
            partyId: target.partyId ?? null,
            searchQuery: target.searchQuery ?? null,
            openNewBill: target.openNewBill ?? false,
            nonce: Date.now(),
          }
        : null,
    }),
  clearVoiceNavTarget: () => set({ voiceNavTarget: null }),
  setVoiceSheetOpen: (voiceSheetOpen) => set({ voiceSheetOpen }),
  toggleVoiceSheet: () => set((s) => ({ voiceSheetOpen: !s.voiceSheetOpen })),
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
