/**
 * Audio sifat → AAC bitreyti (kbps). Yagona manba: worker HLS renditionlari, pleyer sozlamalari va Premium sahifasi
 * ("Yuqori sifat (N kbit/s)") shu jadvaldan o'qiydi (I-8: sahifada qo'lda yozilgan 320 haqiqiy 256 dan farq qilardi).
 * `lossless` — HLS'da berilmaydi (null).
 */
import type { AudioQuality } from '../enums';

export const AUDIO_QUALITY_KBPS: Readonly<Record<AudioQuality, number | null>> = {
  low: 64,
  normal: 128,
  high: 256,
  lossless: null,
};

/** Premium sahifasidagi sifat qatori uchun: `premium_max_quality` sozlamasi → kbps (lossless → null). */
export function qualityKbps(q: AudioQuality): number | null {
  return AUDIO_QUALITY_KBPS[q];
}
