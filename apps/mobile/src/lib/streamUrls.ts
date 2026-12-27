/**
 * Ijro havolalarini kechiktirib olish va yangilash.
 *
 * Muammo: API imzolangan CDN havolasini qisqa muddatga beradi (`MEDIA_URL_TTL_SEC`, standart 300 s). Avval navbatdagi
 * BARCHA treklar uchun havola oldindan olinardi — uzun navbatda (albom, pleylist) 5 daqiqadan keyin navbatdagi treklar
 * 403 bilan ochilmasdi (fonda native o'tishda ham), har trek uchun `GET /tracks/:id/stream` ham behuda chaqirilardi.
 *
 * Yechim: navbat elementi `zornavo-stream:<trackId>` belgisi bilan turadi; havola faqat kerak bo'lganda olinadi:
 *  - trekka o'tishdan oldin (store `prepare`), joriy + keyingi N trek oynasiga kirganda (`features/streamRefresh.ts`);
 *  - keyingi trek havolasi muddati joriy trek tugaguncha yetmasa — oldindan yangilanadi;
 *  - CDN 401/403 (native'da HTTP kodi ko'rinmaydi — istalgan ijro xatosi) bo'lsa — qayta imzolanib bir marta takrorlanadi.
 * Sof mantiq (testlanadi); offline belgilar (`zornavo-offline:`) bu yerda o'zgartirilmaydi.
 */

export const STREAM_URL_PREFIX = 'zornavo-stream:';
export const pendingStreamUrl = (trackId: string) => `${STREAM_URL_PREFIX}${trackId}`;
export const isPendingStreamUrl = (url: string) => url.startsWith(STREAM_URL_PREFIX);

/** Joriy trekdan keyin nechta trek havolasi oldindan tayyor turadi (native fon o'tishi uchun kamida 1). */
export const STREAM_LOOKAHEAD = 2;
/** Havola shundan kam vaqt amal qilsa — eskirgan hisoblanadi (yangisi olinadi). */
export const STREAM_MIN_VALID_MS = 60_000;
/** Keyingi trek havolasi joriy trek tugashiga shuncha qolganda tekshiriladi va kerak bo'lsa yangilanadi. */
export const STREAM_REFRESH_LEAD_SEC = 30;

export interface PreparedUrl {
  url: string;
  /** Havola muddati (epoch ms); null — muddatsiz (offline fayl, mock). */
  expiresAt?: number | null;
  gainDb?: number | null;
}

export interface StreamInfoLike {
  url: string;
  expiresAt?: string | null;
  gainDb?: number | null;
}

/** API javobi → navbat elementi uchun qiymatlar. */
export function toPrepared(s: StreamInfoLike): PreparedUrl {
  const t = s.expiresAt ? Date.parse(s.expiresAt) : NaN;
  return { url: s.url, expiresAt: Number.isFinite(t) ? t : null, gainDb: s.gainDb ?? null };
}

export interface StreamItemLike {
  id: string;
  key: string;
  url: string;
  urlExpiresAt?: number | null;
  ad?: unknown;
}

/** Element CDN oqimimi (offline fayl/belgi yoki reklama emas). */
export function isStreamItem(item: StreamItemLike): boolean {
  if (item.ad) return false;
  return isPendingStreamUrl(item.url) || /^https?:\/\//.test(item.url);
}

/** Havola kerakmi: belgi (hali olinmagan) yoki muddati `minValidMs` dan kam qolgan. */
export function needsStreamUrl(
  item: StreamItemLike,
  now: number,
  minValidMs = STREAM_MIN_VALID_MS,
): boolean {
  if (!isStreamItem(item)) return false;
  if (isPendingStreamUrl(item.url)) return true;
  return typeof item.urlExpiresAt === 'number' && item.urlExpiresAt - now < minValidMs;
}

export interface StreamResolverDeps {
  fetch(trackId: string): Promise<StreamInfoLike>;
  now?: () => number;
}

/**
 * Havola oluvchi: bir element uchun parallel so'rovlar birlashtiriladi. `resolve` — havola kerak bo'lmasa null.
 * `force` — muddatidan qat'i nazar qayta imzolash (CDN 401/403 dan keyin).
 */
export function createStreamResolver(deps: StreamResolverDeps) {
  const now = deps.now ?? Date.now;
  const inflight = new Map<string, Promise<PreparedUrl>>();

  async function resolve(
    item: StreamItemLike,
    opts: { force?: boolean; minValidMs?: number } = {},
  ): Promise<PreparedUrl | null> {
    if (!isStreamItem(item)) return null;
    if (!opts.force && !needsStreamUrl(item, now(), opts.minValidMs)) return null;
    const k = `${item.key}|${opts.force ? 'f' : ''}`;
    let p = inflight.get(k);
    if (!p) {
      p = deps
        .fetch(item.id)
        .then(toPrepared)
        .finally(() => inflight.delete(k));
      inflight.set(k, p);
    }
    return p;
  }

  return { resolve };
}

export type StreamResolver = ReturnType<typeof createStreamResolver>;
