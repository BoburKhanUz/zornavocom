/**
 * Pleyer DSP yordamchilari (sof funksiyalar — testlanadi): loudness normallashtirish, crossfade egri chizig'i,
 * ekvalayzer presetlari.
 */

/** dB → chiziqli kuchaytirish. */
export const dbToGain = (db: number) => 10 ** (db / 20);

/** WebAudio bo'lmaganda kuchaytirish faqat pasaytirish bilan (element.volume ≤ 1). */
export const MAX_BOOST_DB = 12;

/**
 * Normallashtirish kuchaytirishi (chiziqli). `gainDb` — API tavsiyasi (EBU R128, true peak bilan cheklangan).
 * `canBoost` — WebAudio GainNode bor (1 dan katta qiymat mumkin), aks holda faqat pasaytirish.
 */
export function normalizationGain(
  gainDb: number | null | undefined,
  enabled: boolean,
  canBoost: boolean,
): number {
  if (!enabled || gainDb == null || !Number.isFinite(gainDb)) return 1;
  const db = Math.max(-24, Math.min(MAX_BOOST_DB, gainDb));
  const g = dbToGain(db);
  return canBoost ? g : Math.min(1, g);
}

/**
 * Teng quvvatli (equal-power) crossfade: `t` ∈ [0, 1] — o'tish jarayoni.
 * Qaytaradi: [chiqayotgan trek kuchi, kirayotgan trek kuchi]; t=0 → [1, 0], t=1 → [0, 1].
 */
export function crossfadeGains(t: number): [number, number] {
  const x = Math.max(0, Math.min(1, t));
  return [Math.cos((x * Math.PI) / 2), Math.sin((x * Math.PI) / 2)];
}

/** Yakuniy element balandligi: foydalanuvchi ovozi × fade × (WebAudio yo'q bo'lsa) normallashtirish. */
export function elementVolume(
  volume: number,
  fade: number,
  norm: number,
  viaWebAudio: boolean,
): number {
  const v = Math.max(0, Math.min(1, volume)) * Math.max(0, Math.min(1, fade));
  return viaWebAudio ? v : Math.min(1, v * norm);
}

/** Ekvalayzer chastotalari (Hz) — 5 polosa, peaking filtrlar (chetlari shelf). */
export const EQ_BANDS = [60, 230, 910, 3600, 14000] as const;

export const EQ_PRESETS = {
  flat: [0, 0, 0, 0, 0],
  bass: [6, 4, 0, -1, 0],
  treble: [0, -1, 0, 3, 6],
  vocal: [-2, -1, 3, 4, 1],
  pop: [-1, 2, 3, 2, -1],
  rock: [4, 2, -2, 2, 4],
  electronic: [5, 3, 0, 2, 4],
  acoustic: [3, 1, 1, 2, 2],
} as const satisfies Record<string, readonly [number, number, number, number, number]>;

export type EqPreset = keyof typeof EQ_PRESETS;
export const EQ_PRESET_IDS = Object.keys(EQ_PRESETS) as EqPreset[];

export const isEqPreset = (v: unknown): v is EqPreset =>
  typeof v === 'string' && Object.prototype.hasOwnProperty.call(EQ_PRESETS, v);

/** Crossfade davomiyligi (s) — sozlamada ruxsat etilgan oraliq. */
export const CROSSFADE_MAX_SEC = 12;
export const clampCrossfade = (sec: number) =>
  Number.isFinite(sec) ? Math.max(0, Math.min(CROSSFADE_MAX_SEC, Math.round(sec))) : 0;

/** Keyingi trekni oldindan yuklash qancha oldin boshlanadi (s): crossfade + zaxira. */
export const PRELOAD_LEAD_SEC = 15;
