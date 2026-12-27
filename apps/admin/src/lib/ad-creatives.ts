import {
  AD_CREATIVE_FORMATS,
  AD_PLACEMENTS,
  adCreativePlacementsValid,
  type AdCreativeView,
} from '@zornavo/shared';

export type CreativeFormat = (typeof AD_CREATIVE_FORMATS)[number];
export type CreativePlacement = (typeof AD_PLACEMENTS)[number];

/** Format uchun ruxsat etilgan joylashuvlar: video ⇔ faqat `video_preroll` (API ham tekshiradi). */
export const placementsFor = (format: CreativeFormat): CreativePlacement[] =>
  AD_PLACEMENTS.filter((p) => adCreativePlacementsValid(format, [p]));

/** Tasdiqlash mumkinmi: fayl bor; video — HLS tayyor (transkod tugagan). Server ham tekshiradi (409 CREATIVE_VIDEO_NOT_READY). */
export const canApprove = (
  c: Pick<AdCreativeView, 'assetId' | 'format' | 'assetStatus'>,
): boolean => Boolean(c.assetId) && (c.format !== 'video' || c.assetStatus === 'ready');

/** Bosish havolasi: faqat http(s) (API sxemasi va pleyerdagi `isSafeAdClickUrl` bilan bir xil qoida). */
export const isHttpUrl = (u: string): boolean => /^https?:\/\/[^\s]+$/i.test(u);

/** Worker rad etish kodlari, ular uchun aniq matn bor (`xOps.ads.assetErrors.*`); qolganlari — umumiy matn. */
export const KNOWN_ASSET_ERRORS = ['AD_VIDEO_TOO_LONG', 'NO_VIDEO_STREAM'] as const;
export type KnownAssetError = (typeof KNOWN_ASSET_ERRORS)[number];
export const assetErrorKey = (code: string | null | undefined): KnownAssetError | 'generic' =>
  (KNOWN_ASSET_ERRORS as readonly string[]).includes(code ?? '')
    ? (code as KnownAssetError)
    : 'generic';
