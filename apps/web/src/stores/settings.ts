import type { AudioQuality } from '@zornavo/shared';
import { clampCrossfade, type EqPreset } from '@/lib/audio/dsp';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

interface SettingsState {
  hideExplicit: boolean;
  audioQuality: AudioQuality;
  sidebarCollapsed: boolean;
  recentSearches: string[];
  /** Treklar orasida silliq o'tish (s), 0 — o'chiq. */
  crossfadeSec: number;
  /** Pauzasiz ijro (keyingi trek oldindan yuklanadi). */
  gapless: boolean;
  /** Ovoz balandligini normallashtirish. */
  normalize: boolean;
  /** Ekvalayzer preseti. */
  eq: EqPreset;
  /** Navbat tugagach to'lqin avtomatik davom etadi. */
  autoplay: boolean;
  /** YouTube kliplariga ruxsat bergan foydalanuvchi ID'si (null — har safar so'raladi). Rad etish saqlanmaydi. */
  youtubeConsentUserId: string | null;
  setHideExplicit(v: boolean): void;
  setCrossfade(sec: number): void;
  setGapless(v: boolean): void;
  setNormalize(v: boolean): void;
  setEq(p: EqPreset): void;
  setAutoplay(v: boolean): void;
  setYoutubeConsent(userId: string | null): void;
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
      crossfadeSec: 0,
      gapless: true,
      normalize: true,
      eq: 'flat',
      autoplay: true,
      youtubeConsentUserId: null,
      setCrossfade: (sec) => set({ crossfadeSec: clampCrossfade(sec) }),
      setGapless: (gapless) => set({ gapless }),
      setNormalize: (normalize) => set({ normalize }),
      setEq: (eq) => set({ eq }),
      setAutoplay: (autoplay) => set({ autoplay }),
      setYoutubeConsent: (youtubeConsentUserId) => set({ youtubeConsentUserId }),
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
