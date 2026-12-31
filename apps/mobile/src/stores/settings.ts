import {
  clampCrossfadeSec,
  DEFAULT_LOCALE,
  isEqPresetId,
  type EqPresetId,
  type Locale,
} from '@zornavo/shared';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { kvStorage } from '@/lib/kvStorage';
import type { QualityPreference } from '@/features/quality';

export interface SettingsState {
  /** null — tizim tilidan aniqlanadi. */
  locale: Locale | null;
  hideExplicit: boolean;
  /** Tanlangan sifat; `auto` — tarif ruxsat bergan eng yuqori (amaldagisi: `effectiveQuality`). */
  audioQuality: QualityPreference;
  wifiOnlyDownloads: boolean;
  /** Ovoz balandligini tenglashtirish (EBU R128 `gainDb`). */
  normalize: boolean;
  /** Crossfade (s, 0 — o'chiq; 0..12) — web sozlamasi bilan bir xil oraliq. */
  crossfadeSec: number;
  /** Ekvalayzer preseti (web bilan bir xil ro'yxat). */
  eqPreset: EqPresetId;
  /** Tugmalar bosilganda yengil tebranish (faqat iOS/Android). */
  hapticsEnabled: boolean;
  /** Navbat tugagach to'lqin avtomatik davom etadi. */
  autoplay: boolean;
  /** YouTube kliplariga ruxsat bergan foydalanuvchi ID'si (null — har safar so'raladi). Rad etish saqlanmaydi. */
  youtubeConsentUserId: string | null;
  setLocale(l: Locale): void;
  setHideExplicit(v: boolean): void;
  setAudioQuality(q: QualityPreference): void;
  setWifiOnlyDownloads(v: boolean): void;
  setNormalize(v: boolean): void;
  setCrossfade(sec: number): void;
  setEqPreset(p: EqPresetId): void;
  setHapticsEnabled(v: boolean): void;
  setAutoplay(v: boolean): void;
  setYoutubeConsent(userId: string | null): void;
}

export const SETTINGS_STORE_VERSION = 3;

/** Eski saqlangan holatni joriy versiyaga keltiradi (noma'lum/buzilgan qiymatlar — standart). */
export function migrateSettings(persisted: unknown, version: number): Partial<SettingsState> {
  const state = (
    persisted && typeof persisted === 'object' ? persisted : {}
  ) as Partial<SettingsState>;
  let next: Partial<SettingsState> = state;
  // v1 → v2: `hapticsEnabled` qo'shildi (standart — yoqiq).
  if (version < 2 || typeof next.hapticsEnabled !== 'boolean')
    next = { ...next, hapticsEnabled: true };
  // v2 → v3: `auto` sifat. Avval standart qiymat qat'iy `normal` edi — uni tanlov deb bo'lmaydi, `auto` ga o'tadi
  // (Premium'da endi `high`). Noma'lum qiymat ham `auto`.
  const q = next.audioQuality as unknown;
  if (
    (version < 3 && q === 'normal') ||
    !(q === 'auto' || q === 'low' || q === 'normal' || q === 'high')
  )
    next = { ...next, audioQuality: 'auto' };
  return next;
}

export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      locale: null,
      hideExplicit: false,
      audioQuality: 'auto',
      wifiOnlyDownloads: true,
      normalize: true,
      crossfadeSec: 0,
      eqPreset: 'flat',
      hapticsEnabled: true,
      autoplay: true,
      youtubeConsentUserId: null,
      setLocale: (locale) => set({ locale }),
      setHideExplicit: (hideExplicit) => set({ hideExplicit }),
      setAudioQuality: (audioQuality) => set({ audioQuality }),
      setWifiOnlyDownloads: (wifiOnlyDownloads) => set({ wifiOnlyDownloads }),
      setNormalize: (normalize) => set({ normalize }),
      setCrossfade: (sec) => set({ crossfadeSec: clampCrossfadeSec(sec) }),
      setEqPreset: (eqPreset) => set({ eqPreset: isEqPresetId(eqPreset) ? eqPreset : 'flat' }),
      setHapticsEnabled: (hapticsEnabled) => set({ hapticsEnabled }),
      setAutoplay: (autoplay) => set({ autoplay }),
      setYoutubeConsent: (youtubeConsentUserId) => set({ youtubeConsentUserId }),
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
