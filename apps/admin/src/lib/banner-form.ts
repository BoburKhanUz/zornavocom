/** Banner manzili: faqat ichki deep-link `zornavo://<tur>/<uuid>` (API ham shu formatni talab qiladi). */
export const BANNER_TARGET = /^zornavo:\/\/(track|album|video|playlist|artist)\/[0-9a-f-]{36}$/i;
export const BANNER_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
/** API `banner` yuklash qoidasi: 20 MB. */
export const BANNER_MAX_BYTES = 20 * 1024 * 1024;

export function bannerImageError(file: { type: string; size: number }): 'imageType' | 'imageSize' | null {
  if (!(BANNER_IMAGE_TYPES as readonly string[]).includes(file.type)) return 'imageType';
  if (file.size <= 0 || file.size > BANNER_MAX_BYTES) return 'imageSize';
  return null;
}
