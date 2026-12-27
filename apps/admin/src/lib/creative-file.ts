import type { AD_CREATIVE_FORMATS } from '@zornavo/shared';

type Format = (typeof AD_CREATIVE_FORMATS)[number];

/** Kreativ formati → ruxsat etilgan MIME turlari (API `ad_creative` qoidasi bilan mos). */
export const CREATIVE_MIME: Record<Format, readonly string[]> = {
  banner: ['image/jpeg', 'image/png', 'image/webp'],
  player_cover: ['image/jpeg', 'image/png', 'image/webp'],
  audio: ['audio/mpeg', 'audio/aac'],
  video: ['video/mp4'],
};
export const CREATIVE_ACCEPT: Record<Format, string> = Object.fromEntries(
  Object.entries(CREATIVE_MIME).map(([k, v]) => [k, v.join(',')]),
) as Record<Format, string>;
/** API chegarasi (200 MB). */
export const CREATIVE_MAX_BYTES = 200 * 1024 * 1024;

/** Klient tekshiruvi (API ham qayta tekshiradi): `null` — fayl mos. */
export function creativeFileError(
  format: Format,
  file: { type: string; size: number },
): 'wrongType' | 'tooLarge' | null {
  if (!CREATIVE_MIME[format].includes(file.type)) return 'wrongType';
  if (file.size <= 0 || file.size > CREATIVE_MAX_BYTES) return 'tooLarge';
  return null;
}
