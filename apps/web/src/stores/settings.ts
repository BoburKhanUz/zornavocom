import type { AudioQuality } from '@zornavo/shared';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

interface SettingsState {
  hideExplicit: boolean;
  audioQuality: AudioQuality;
  sidebarCollapsed: boolean;
  recentSearches: string[];
  setHideExplicit(v: boolean): void;
  setAudioQuality(q: AudioQuality): void;
  toggleSidebar(): void;
  addRecentSearch(q: string): void;
  removeRecentSearch(q: string): void;
  clearRecentSearches(): void;
}

/** Qurilmadagi sozlamalar (maxfiy ma'lumot emas). Kirgan foydalanuvchida hideExplicit API bilan sinxronlanadi. */
export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      hideExplicit: false,
      audioQuality: 'normal',
      sidebarCollapsed: false,
      recentSearches: [],
      setHideExplicit: (hideExplicit) => set({ hideExplicit }),
      setAudioQuality: (audioQuality) => set({ audioQuality }),
      toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
      addRecentSearch: (q) =>
        set((s) => {
          const v = q.trim().slice(0, 80);
          if (!v) return s;
          return {
            recentSearches: [
              v,
              ...s.recentSearches.filter((x) => x.toLowerCase() !== v.toLowerCase()),
            ].slice(0, 8),
          };
        }),
      removeRecentSearch: (q) =>
        set((s) => ({ recentSearches: s.recentSearches.filter((x) => x !== q) })),
      clearRecentSearches: () => set({ recentSearches: [] }),
    }),
    { name: 'zn-settings', storage: createJSONStorage(() => localStorage), skipHydration: true },
  ),
);
