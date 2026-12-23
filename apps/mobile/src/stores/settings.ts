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
  /** Tugmalar bosilganda yengil tebranish (faqat iOS/Android). */
  hapticsEnabled: boolean;
  setLocale(l: Locale): void;
  setHideExplicit(v: boolean): void;
  setAudioQuality(q: Exclude<AudioQuality, 'lossless'>): void;
  setWifiOnlyDownloads(v: boolean): void;
  setNormalize(v: boolean): void;
  setCrossfade(sec: number): void;
  setEqPreset(p: EqPresetId): void;
  setHapticsEnabled(v: boolean): void;
}

export const SETTINGS_STORE_VERSION = 2;

/** Eski saqlangan holatni joriy versiyaga keltiradi (noma'lum/buzilgan qiymatlar — standart). */
export function migrateSettings(persisted: unknown, version: number): Partial<SettingsState> {
  const state = (persisted && typeof persisted === 'object' ? persisted : {}) as Partial<SettingsState>;
  // v1 → v2: `hapticsEnabled` qo'shildi (standart — yoqiq).
  if (version < 2 || typeof state.hapticsEnabled !== 'boolean') return { ...state, hapticsEnabled: true };
  return state;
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
      hapticsEnabled: true,
      setLocale: (locale) => set({ locale }),
      setHideExplicit: (hideExplicit) => set({ hideExplicit }),
      setAudioQuality: (audioQuality) => set({ audioQuality }),
      setWifiOnlyDownloads: (wifiOnlyDownloads) => set({ wifiOnlyDownloads }),
      setNormalize: (normalize) => set({ normalize }),
      setCrossfade: (sec) => set({ crossfadeSec: clampCrossfadeSec(sec) }),
      setEqPreset: (eqPreset) => set({ eqPreset: isEqPresetId(eqPreset) ? eqPreset : 'flat' }),
      setHapticsEnabled: (hapticsEnabled) => set({ hapticsEnabled }),
    }),
    {
      name: 'zornavo.settings.v1',
      storage: createJSONStorage(() => kvStorage),
      version: SETTINGS_STORE_VERSION,
      migrate: (persisted, version) => migrateSettings(persisted, version) as SettingsState,
    },
  ),
);

export const FALLBACK_LOCALE: Locale = DEFAULT_LOCALE;
