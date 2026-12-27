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
import { isSafeAdClickUrl } from './monetisation';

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
export function videoAdClock(
  elapsedMs: number,
  ad: Pick<VideoAd, 'durationMs' | 'skippableAfterMs'>,
): VideoAdClock {
  const elapsed = Math.max(0, Number.isFinite(elapsedMs) ? elapsedMs : 0);
  const remainingSec = ad.durationMs
    ? Math.max(0, Math.ceil((ad.durationMs - elapsed) / 1000))
    : null;
  if (ad.skippableAfterMs === null)
    return { remainingSec, canSkip: false, skipInSec: remainingSec ?? 0 };
  const skipInSec = Math.max(0, Math.ceil((ad.skippableAfterMs - elapsed) / 1000));
  return { remainingSec, canSkip: skipInSec === 0, skipInSec };
}

// =====================================================================
// Klient sessiyasi (web va mobil umumiy mantiq; UI'dan mustaqil)
// =====================================================================

export type VideoAdOutcome = 'completed' | 'skipped' | 'failed';

/**
 * Klip oldidan (pre-roll) video reklama sessiyasi — UI'dan mustaqil, test qilinadigan mantiq.
 *
 * Qoidalar (server ham tekshiradi — `POST /ads/events`):
 * - impression faqat reklama haqiqatan boshlanganda (`started()` — `<video>` `playing` hodisasi) va bir marta;
 * - `skip` faqat `skippableAfterMs` o'tgach (`videoAdClock`), `complete` — oxirigacha ko'rilganda;
 * - reklama boshlanmasdan xato bo'lsa — hech narsa yuborilmaydi, klip darhol boshlanadi;
 * - bosish: server qayd etadi, havola faqat ruxsat etilgan sxemada (`isSafeAdClickUrl`) va `noopener` bilan ochiladi.
 */
export interface VideoAdSession {
  readonly ad: VideoAd;
  started(): void;
  clock(elapsedMs: number): VideoAdClock;
  /** Reklama tugadi (`ended`) — `complete`. */
  ended(elapsedMs: number): VideoAdOutcome;
  /** Foydalanuvchi o'tkazdi; hali mumkin bo'lmasa — false (hech narsa yuborilmaydi). */
  skip(elapsedMs: number): boolean;
  /** Yuklash/ijro xatosi — reklamasiz davom etish. */
  failed(elapsedMs: number): VideoAdOutcome;
  /** Xavfsiz bosish havolasi (`http(s)` va h.k. ruxsat etilgan sxemalar) yoki null — tugma ko'rsatilmaydi. */
  readonly clickUrl: string | null;
  /** Bosishni qayd etish (havolani `<a target=_blank rel=noopener>` o'zi ochadi). */
  trackClick(): void;
  /** Bosishni qayd etib, havolani dasturiy ochish (tugma/klaviatura yo'li). */
  click(): Promise<void>;
  readonly outcome: VideoAdOutcome | null;
}

/** Reklama API'ning pre-roll uchun kerakli qismi (web va mobil klientlari shunga mos). */
export interface VideoAdApi {
  impression(input: {
    token: string;
    viewedMs?: number;
    completed: boolean;
    skipped: boolean;
  }): Promise<unknown>;
  event(input: AdEventInput): Promise<unknown>;
  click(token: string): Promise<{ clickUrl?: string | null } | unknown>;
}

export interface VideoAdDeps {
  api: () => VideoAdApi;
  /** Xavfsiz (tekshirilgan) havolani ochish: web — `window.open(..., 'noopener')`, mobil — tizim brauzeri. */
  openUrl: (url: string) => void;
}

const ms = (v: number) => Math.max(0, Math.min(3_600_000, Math.round(Number.isFinite(v) ? v : 0)));

export function createVideoAdSession(ad: VideoAd, deps: VideoAdDeps): VideoAdSession {
  let impressed = false;
  let outcome: VideoAdOutcome | null = null;
  const send = (fn: () => Promise<unknown>) => void fn().catch(() => undefined);
  const finish = (o: VideoAdOutcome, elapsedMs: number): VideoAdOutcome => {
    if (outcome) return outcome;
    outcome = o;
    if (impressed && o !== 'failed') {
      const event = o === 'completed' ? 'complete' : 'skip';
      send(() => deps.api().event({ token: ad.token, event, viewedMs: ms(elapsedMs) }));
    }
    return o;
  };
  return {
    ad,
    get outcome() {
      return outcome;
    },
    started() {
      if (impressed || outcome) return;
      impressed = true;
      send(() => deps.api().impression({ token: ad.token, completed: false, skipped: false }));
    },
    clock: (elapsedMs) => videoAdClock(elapsedMs, ad),
    ended: (elapsedMs) => finish('completed', elapsedMs),
    skip(elapsedMs) {
      if (outcome) return false;
      if (!videoAdClock(elapsedMs, ad).canSkip) return false;
      finish('skipped', elapsedMs);
      return true;
    },
    failed: (elapsedMs) => finish(impressed ? 'skipped' : 'failed', elapsedMs),
    clickUrl: isSafeAdClickUrl(ad.clickUrl) ? ad.clickUrl : null,
    trackClick() {
      send(() => deps.api().click(ad.token));
    },
    async click() {
      const r = (await deps
        .api()
        .click(ad.token)
        .catch(() => null)) as { clickUrl?: string | null } | null;
      const url = r?.clickUrl ?? ad.clickUrl;
      if (isSafeAdClickUrl(url)) deps.openUrl(url);
    },
  };
}
