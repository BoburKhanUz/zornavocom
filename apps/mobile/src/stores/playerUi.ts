import { create } from 'zustand';

interface PlayerUiState {
  expanded: boolean;
  setExpanded(v: boolean): void;
  /** Oxirgi tanlangan tab (detal ekranlarda ham ajratib ko'rsatish uchun). */
  lastTab: TabKey;
  setLastTab(t: TabKey): void;
}

export type TabKey = 'home' | 'search' | 'library' | 'profile';

export const usePlayerUi = create<PlayerUiState>()((set) => ({
  expanded: false,
  setExpanded: (expanded) => set({ expanded }),
  lastTab: 'home',
  setLastTab: (lastTab) => set({ lastTab }),
}));
