import { isSafeAdClickUrl, videoAdClock, type VideoAd, type VideoAdClock } from '@zornavo/shared';
import type { AdsApi } from './ads-api';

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

export interface VideoAdDeps {
  api: () => Pick<AdsApi, 'impression' | 'event' | 'click'>;
  openUrl?: (url: string) => void;
}

const ms = (v: number) => Math.max(0, Math.min(3_600_000, Math.round(Number.isFinite(v) ? v : 0)));

export function defaultOpenAdUrl(url: string): void {
  // `noopener,noreferrer` — reklama sahifasi `window.opener` orqali bizning varaqni boshqara olmaydi.
  window.open(url, '_blank', 'noopener,noreferrer');
}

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
      const r = await deps
        .api()
        .click(ad.token)
        .catch(() => null);
      const url = r?.clickUrl ?? ad.clickUrl;
      if (isSafeAdClickUrl(url)) (deps.openUrl ?? defaultOpenAdUrl)(url);
    },
  };
}
