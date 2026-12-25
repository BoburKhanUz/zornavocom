/**
 * Pleyer audio effektlari: 5 polosali ekvalayzer presetlari va crossfade chegarasi — web (`apps/web/src/lib/audio/dsp.ts`,
 * W22) va mobil ilova uchun bir xil qiymatlar. Mobil: Android `audiofx.Equalizer`, iOS — mavjud emas (RNTP AVPlayer).
 */

/** Ekvalayzer polosalari markazlari (Hz). */
export const EQ_BANDS_HZ = [60, 230, 910, 3600, 14000] as const;

/** Presetlar: har polosa uchun kuchaytirish (dB). */
export const EQ_PRESET_GAINS = {
  flat: [0, 0, 0, 0, 0],
  bass: [6, 4, 0, -1, 0],
  treble: [0, -1, 0, 3, 6],
  vocal: [-2, -1, 3, 4, 1],
  pop: [-1, 2, 3, 2, -1],
  rock: [4, 2, -2, 2, 4],
  electronic: [5, 3, 0, 2, 4],
  acoustic: [3, 1, 1, 2, 2],
} as const satisfies Record<string, readonly [number, number, number, number, number]>;

export type EqPresetId = keyof typeof EQ_PRESET_GAINS;
export const EQ_PRESET_LIST = Object.keys(EQ_PRESET_GAINS) as EqPresetId[];
export const isEqPresetId = (v: unknown): v is EqPresetId =>
  typeof v === 'string' && Object.prototype.hasOwnProperty.call(EQ_PRESET_GAINS, v);

/** Crossfade davomiyligi oralig'i (s). */
export const CROSSFADE_LIMIT_SEC = 12;
export const clampCrossfadeSec = (sec: number) =>
  Number.isFinite(sec) ? Math.max(0, Math.min(CROSSFADE_LIMIT_SEC, Math.round(sec))) : 0;
