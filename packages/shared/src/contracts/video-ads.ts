/**
 * Video reklama (W34): klip oldidan pre-roll reklama (faqat bepul foydalanuvchilar).
 *
 * Qaror faqat serverda: `GET|POST /videos/:id/play` javobidagi `ad` maydoni (null — reklama yo'q). Qoidalar `settings`
 * jadvalidan: `ads_enabled`, `all_free_mode` (yoqilgan bo'lsa reklama yo'q), `video_ad_every_n_views` (har N-ko'rishda;
 * 0 — video reklama o'chirilgan), `video_ad_skippable_after_sec` (o'tkazib yuborish tugmasi necha soniyadan keyin —
 * platforma chegarasi: kreativ o'zi kichikroq qiymat bera oladi, kattaroq emas).
 *
 * Kreativ fayli: admin `video/mp4` yuklaydi (hajmi `video_ad_max_upload_mb` sozlamasi bilan cheklangan) → worker
 * klip/videolar bilan bir xil HLS'ga transkod qiladi (360…1080p, `processAsset`) → davomiyligi kreativga yoziladi
 * (`video_ad_max_duration_sec` dan uzun fayl rad etiladi). Tasdiqlash (`approved`) faqat HLS tayyor bo'lganda.
 *
 * Hisob: ko'rsatish (`POST /ads/impressions`) — reklama HAQIQATAN boshlanganda (birinchi kadr / `playing`) bir marta
 * (token bo'yicha idempotent); yakun/o'tkazib yuborish — `POST /ads/events` (ko'rsatishdan keyin, bir marta).
 * Bosish — `POST /ads/clicks` (server qaytargan `clickUrl` faqat http/https bo'lsa ochiladi).
 */
import { z } from 'zod';
import { servedAdSchema } from './listener';

/** Pre-roll reklama tavsifi (`servedAdSchema`: `format=video`, `placement=video_preroll`, `mediaUrl` — imzolangan HLS master). */
export const videoAdSchema = servedAdSchema;
export type VideoAd = z.infer<typeof videoAdSchema>;

/** Reklama nega berilmadi (diagnostika va testlar uchun; klient faqat `ad` ga qaraydi). */
export const VIDEO_AD_SKIP_REASONS = ['premium', 'ads_disabled', 'frequency', 'no_fill'] as const;
export type VideoAdSkipReason = (typeof VIDEO_AD_SKIP_REASONS)[number];

export const AD_EVENTS = ['complete', 'skip'] as const;
export type AdEvent = (typeof AD_EVENTS)[number];

/** `POST /ads/events`: ko'rsatilgan (impression yozilgan) reklama yakunlandi yoki o'tkazib yuborildi. */
export const adEventSchema = z.object({
  token: z.string().min(10).max(100),
  event: z.enum(AD_EVENTS),
  viewedMs: z.number().int().min(0).max(3600_000).optional(),
});
export type AdEventInput = z.infer<typeof adEventSchema>;
export const adEventResultSchema = z.object({ recorded: z.boolean() });
export type AdEventResult = z.infer<typeof adEventResultSchema>;

/** Video reklama xato kodlari (`apiErrorSchema.code`). */
export const VIDEO_AD_ERROR_CODES = {
  notStarted: 'AD_NOT_STARTED',
  videoNotReady: 'CREATIVE_VIDEO_NOT_READY',
  fileTooLarge: 'CREATIVE_VIDEO_TOO_LARGE',
} as const;

export const VIDEO_AD_ENDPOINTS = {
  impression: '/ads/impressions',
  event: '/ads/events',
  click: '/ads/clicks',
} as const;

export interface VideoAdClock {
  /** Reklama tugashigacha (soniya, yuqoriga yaxlitlangan). Davomiylik noma'lum bo'lsa null. */
  remainingSec: number | null;
  /** O'tkazib yuborish mumkinmi. */
  canSkip: boolean;
  /** O'tkazib yuborishgacha qolgan soniya (0 — mumkin). */
  skipInSec: number;
}

/**
 * Pre-roll taymeri (web va mobil bir xil): ko'rilgan vaqt bo'yicha qolgan vaqt va o'tkazib yuborish holati.
 * `skippableAfterMs=null` — reklama o'tkazib yuborilmaydi (oxirigacha); 0 — darhol.
 */
export function videoAdClock(elapsedMs: number, ad: Pick<VideoAd, 'durationMs' | 'skippableAfterMs'>): VideoAdClock {
  const elapsed = Math.max(0, Number.isFinite(elapsedMs) ? elapsedMs : 0);
  const remainingSec = ad.durationMs ? Math.max(0, Math.ceil((ad.durationMs - elapsed) / 1000)) : null;
  if (ad.skippableAfterMs === null) return { remainingSec, canSkip: false, skipInSec: remainingSec ?? 0 };
  const skipInSec = Math.max(0, Math.ceil((ad.skippableAfterMs - elapsed) / 1000));
  return { remainingSec, canSkip: skipInSec === 0, skipInSec };
}
