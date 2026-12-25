/** Banner manzili (API `bannerUpsertSchema`): ichki deep-link `zornavo://<tur>/<uuid>` yoki tashqi https havola. */
const DEEP_LINK =
  /^zornavo:\/\/(track|album|video|playlist|artist)\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const HTTPS = /^https:\/\/[^\s/$.?#][^\s]*$/i;
export const BANNER_TARGET = {
  test: (v: string) => DEEP_LINK.test(v) || (HTTPS.test(v) && v.length <= 500),
};
export const BANNER_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
/** API `banner` yuklash qoidasi: 20 MB. */
export const BANNER_MAX_BYTES = 20 * 1024 * 1024;

export type BannerTargetType = 'track' | 'album' | 'video' | 'playlist' | 'artist';

/** Deep-link'dan obyekt turi va ID (API ularni banner kartasida ishlatadi); https uchun `null`. */
export function bannerTarget(v: string): { targetType: BannerTargetType; targetId: string } | null {
  const m = DEEP_LINK.exec(v.trim());
  return m
    ? { targetType: m[1]!.toLowerCase() as BannerTargetType, targetId: m[2]!.toLowerCase() }
    : null;
}

export function bannerImageError(file: {
  type: string;
  size: number;
}): 'imageType' | 'imageSize' | null {
  if (!(BANNER_IMAGE_TYPES as readonly string[]).includes(file.type)) return 'imageType';
  if (file.size <= 0 || file.size > BANNER_MAX_BYTES) return 'imageSize';
  return null;
}
