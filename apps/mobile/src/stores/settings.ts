import { clampCrossfadeSec, DEFAULT_LOCALE, isEqPresetId, type AudioQuality, type EqPresetId, type Locale } from '@zornavo/shared';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { kvStorage } from '@/lib/kvStorage';

export interface SettingsState {
  /** null — tizim tilidan aniqlanadi. */
  locale: Locale | null;
  hideExplicit: boolean;
  audioQuality: Exclude<AudioQuality, 'lossless'>;
  wifiOnlyDownloads: boolean;
  /** Ovoz balandligini tenglashtirish (EBU R128 `gainDb`). */
  normalize: boolean;
  /** Crossfade (s, 0 — o'chiq; 0..12) — web sozlamasi bilan bir xil oraliq. */
  crossfadeSec: number;
  /** Ekvalayzer preseti (web bilan bir xil ro'yxat). */
  eqPreset: EqPresetId;
  setLocale(l: Locale): void;
  setHideExplicit(v: boolean): void;
  setAudioQuality(q: Exclude<AudioQuality, 'lossless'>): void;
  setWifiOnlyDownloads(v: boolean): void;
  setNormalize(v: boolean): void;
  setCrossfade(sec: number): void;
  setEqPreset(p: EqPresetId): void;
}

export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      locale: null,
      hideExplicit: false,
      audioQuality: 'normal',
      wifiOnlyDownloads: true,
      normalize: true,
      crossfadeSec: 0,
      eqPreset: 'flat',
      setLocale: (locale) => set({ locale }),
      setHideExplicit: (hideExplicit) => set({ hideExplicit }),
      setAudioQuality: (audioQuality) => set({ audioQuality }),
      setWifiOnlyDownloads: (wifiOnlyDownloads) => set({ wifiOnlyDownloads }),
      setNormalize: (normalize) => set({ normalize }),
      setCrossfade: (sec) => set({ crossfadeSec: clampCrossfadeSec(sec) }),
      setEqPreset: (eqPreset) => set({ eqPreset: isEqPresetId(eqPreset) ? eqPreset : 'flat' }),
    }),
    { name: 'zornavo.settings.v1', storage: createJSONStorage(() => kvStorage), version: 1 },
  ),
);

export const FALLBACK_LOCALE: Locale = DEFAULT_LOCALE;
