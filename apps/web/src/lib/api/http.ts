import {
  CLIENT_ENDPOINTS as EP,
  clientListOf,
  clientLyricsSchema,
  clientRelatedArtistsSchema,
  clientFlagsSchema,
  clientPlayIngestResultSchema,
  clientPublicSettingsSchema,
  acceptedResultSchema,
  emailVerifyResultSchema,
  identitySchema,
  revokeSessionsResultSchema,
  sessionSchema,
  AUTH_COOKIES,
  LOGIN_REQUIRED_CODE,
  AUTH_HEADERS,
  AUTH_TRANSPORT_COOKIE,
  userMeSchema,
  uploadTicketSchema,
  trackSummarySchema,
  artistSummarySchema,
  albumSummarySchema,
  LEGAL_ENDPOINTS,
  legalAcceptanceStatusSchema,
  legalDocumentSchema,
  legalUpdatesSchema,
  notificationPreferencesSchema,
  TELEGRAM_BOT_ENDPOINTS as TG,
  telegramBotStartResultSchema,
  telegramLinkResultSchema,
  telegramStatusSchema,
  pagedNotificationsSchema,
  unreadCountSchema,
  playerEntitlementsSchema,
  MEDIA_EXTRAS_ENDPOINTS as MX,
  ringtoneDownloadSchema,
  ringtoneQuotaSchema,
  ringtoneSummarySchema,
  videoDetailSchema,
  videoListSchema,
  videoPlaybackSchema,
  videoSummarySchema,
  videoViewResultSchema,
} from '@zornavo/shared';
import { accessLikelyExpired, markAccessIssued } from '@/lib/auth/session-cache';
import { withAlbumCover } from '@/lib/utils/track-cover';
import { z, type ZodType } from 'zod';
import { notifyMfaRequired, shouldSignalMfa } from '../auth/mfa';
import { readCookie } from '../utils/cookies';
import { ApiError, ERROR_CODES } from './errors';
import { fetchWithRetry } from './retry';
import {
  albumDetailSchema,
  artistDetailSchema,
  authSessionSchema,
  chartSchema,
  genreDetailSchema,
  genreSchema,
  historyItemSchema,
  homeFeedSchema,
  otpRequestResultSchema,
  playlistDetailSchema,
  playlistSummarySchema,
  searchResultSchema,
  streamInfoSchema,
  trackDetailSchema,
} from './schemas';
import { createHttpSocialApi } from './social';
import { createHttpOqimApi } from './oqim';
import { createHttpUsernamesApi } from './usernames';
import type { ZornavoApi } from './types';

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

interface RequestOptions<T> {
  method?: Method;
  body?: unknown;
  schema?: ZodType<T>;
  /** 401 bo'lsa refresh qilib qayta urinmaslik (auth endpointlari uchun) */
  noRefresh?: boolean;
  headers?: Record<string, string>;
  /** POST bo'lsa ham xavfsiz takrorlanadi (masalan `clientEventId` bilan `/plays`). */
  idempotent?: boolean;
}

const currentLocale = () =>
  (typeof document !== 'undefined' ? document.documentElement.lang : '') || 'uz-Latn';

/**
 * Brauzer so'rovlari uchun auth sarlavhalari (API kelishuvi: @zornavo/shared auth-contract).
 * - `X-Auth-Transport: cookie` HAR DOIM: API tokenlarni JSON'da emas, faqat httpOnly cookie'da beradi —
 *   JS tokenlarni ko'rmaydi va saqlamaydi.
 * - O'zgartiruvchi so'rovlarda double-submit CSRF: CSRF cookie qiymati `X-CSRF-Token` sarlavhasida.
 */
let csrfFromResponse: string | null = null;

/**
 * API `401 LOGIN_REQUIRED` qaytardi: mehmon kirishi yopilgan (`guest_access_web = false`), klient esa hali eski
 * sozlamani ko'rmoqda. GuestGate obuna bo'lib, ochiq sozlamalarni yangilaydi va kirish sahifasiga yuboradi.
 */
const loginRequiredListeners = new Set<() => void>();
export function onLoginRequired(fn: () => void): () => void {
  loginRequiredListeners.add(fn);
  return () => loginRequiredListeners.delete(fn);
}
function notifyLoginRequired(): void {
  for (const l of loginRequiredListeners) l();
}

/** Bir necha oyna bir vaqtda yangilasa, ikkinchisi eski token bilan ketib sessiyani bekor qilardi — navbat bilan. */
function withRefreshLock<T>(run: () => Promise<T>): Promise<T> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  return locks ? (locks.request('zv-auth-refresh', run) as Promise<T>) : run();
}

/** Sessiya haqiqatan yo'q (qayta kirish kerak); tarmoq/server uzilishi bunga kirmaydi. */
export const isSessionDenied = (e: unknown): boolean =>
  e instanceof ApiError && (e.statusCode === 401 || e.statusCode === 403);

/** CSRF tokeni sessiyaga bog'langan (API HMAC(sid)): klient uni yaratmaydi — cookie yoki auth javobidagi `csrfToken`. */
export function rememberCsrfToken(json: unknown): void {
  if (
    json &&
    typeof json === 'object' &&
    typeof (json as { csrfToken?: unknown }).csrfToken === 'string'
  ) {
    csrfFromResponse = (json as { csrfToken: string }).csrfToken;
    markAccessIssued(); // csrfToken faqat yangi sessiya/token bilan birga keladi
  }
}

export function authHeaders(method: string): Record<string, string> {
  // `X-Client-Platform: web` — API "faqat akkaunt bilan" doirasini (guest_access_web) shundan aniqlaydi.
  const headers: Record<string, string> = {
    [AUTH_HEADERS.transport]: AUTH_TRANSPORT_COOKIE,
    [AUTH_HEADERS.clientPlatform]: 'web',
  };
  if (method !== 'GET' && method !== 'HEAD') {
    const csrf = readCookie(AUTH_COOKIES.csrf) ?? csrfFromResponse;
    if (csrf) headers[AUTH_HEADERS.csrf] = csrf;
  }
  return headers;
}

/**
 * Haqiqiy API klienti.
 * - Sessiya httpOnly Secure cookie'larda (API o'rnatadi), shuning uchun `credentials: 'include'`.
 * - Sarlavhalar: `authHeaders()` (transport + CSRF). Captcha tokeni JSON body'da `captchaToken`.
 * - 401 bo'lsa bir marta `/auth/refresh` chaqiriladi (parallel so'rovlar bitta refreshni kutadi).
 * - Javoblar Zod sxemalari bilan tekshiriladi.
 */
export interface HttpApiOptions {
  /** Server render: sessiya yo'q (refresh qilinmaydi), so'rov tili aniq beriladi, qayta urinish o'rniga qisqa timeout. */
  ssr?: { locale: string };
}
/** Server render API'ni shundan ko'p kutmaydi: javob bo'lmasa sahifa ma'lumotni brauzerda oladi. */
const SSR_TIMEOUT_MS = 2_500;

export function createHttpApi(baseUrl: string, { ssr }: HttpApiOptions = {}): ZornavoApi {
  let refreshing: Promise<void> | null = null;

  async function raw(
    path: string,
    method: Method,
    body: unknown,
    extraHeaders?: Record<string, string>,
    idempotent?: boolean,
    keepalive?: boolean,
  ) {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Accept-Language': ssr?.locale ?? currentLocale(),
      ...extraHeaders,
      ...authHeaders(method),
    };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    try {
      if (ssr)
        return await fetch(`${baseUrl}${path}`, {
          method,
          headers,
          cache: 'no-store',
          signal: AbortSignal.timeout(SSR_TIMEOUT_MS),
        });
      // 503 OVERLOADED / 429 Retry-After: faqat idempotent so'rovlar takrorlanadi (lib/api/retry.ts).
      return await fetchWithRetry(
        () =>
          fetch(`${baseUrl}${path}`, {
            method,
            headers,
            credentials: 'include',
            cache: 'no-store',
            keepalive,
            body: body === undefined ? undefined : JSON.stringify(body),
          }),
        { method, headers, idempotent },
      );
    } catch {
      throw new ApiError({ statusCode: 0, code: ERROR_CODES.network, message: 'Network error' });
    }
  }

  function refresh(): Promise<void> {
    // keepalive: sahifa yopilsa ham yangi cookie saqlanadi (aks holda eski token qayta yuborilib, sessiya bekor bo'ladi).
    refreshing ??= withRefreshLock(() =>
      raw('/auth/refresh', 'POST', {}, undefined, undefined, true),
    )
      .then(async (res) => {
        const json: unknown = await res.json().catch(() => null);
        if (!res.ok) throw ApiError.from(json, res.status);
        rememberCsrfToken(json);
        markAccessIssued();
      })
      .finally(() => {
        refreshing = null;
      });
    return refreshing;
  }

  async function request<T = void>(path: string, opts: RequestOptions<T> = {}): Promise<T> {
    const method = opts.method ?? 'GET';
    // Token muddati o'tgani ma'lum bo'lsa avval yangilanadi: 401 → refresh → qayta so'rov o'rniga ikki so'rov.
    if (!opts.noRefresh && accessLikelyExpired())
      await refresh().catch((e) => isSessionDenied(e) && markAccessIssued(null));
    let res = await raw(path, method, opts.body, opts.headers, opts.idempotent);
    if (res.status === 401 && !opts.noRefresh && !ssr) {
      try {
        await refresh();
      } catch (e) {
        // Server yoki tarmoq uzilgan: sessiya tirik bo'lishi mumkin — "kirmagan" deb hisoblanmaydi.
        if (!isSessionDenied(e)) throw e;
        throw ApiError.from(await res.json().catch(() => null), 401);
      }
      res = await raw(path, method, opts.body, opts.headers, opts.idempotent);
    }
    if (!res.ok) {
      const err = ApiError.from(await res.json().catch(() => null), res.status);
      // SEC2-N01: 2FA yoqilgan, sessiya hali tasdiqlanmagan — ilova 2FA oynasini ochadi.
      if (shouldSignalMfa(path, err.statusCode, err.code)) notifyMfaRequired();
      if (err.code === LOGIN_REQUIRED_CODE) notifyLoginRequired();
      throw err;
    }
    if (!opts.schema || res.status === 204) return undefined as T;
    const json: unknown = await res.json();
    rememberCsrfToken(json);
    const parsed = opts.schema.safeParse(json);
    if (!parsed.success) {
      if (process.env.NODE_ENV !== 'production')
        console.warn('[api] javob sxemaga mos emas', path, parsed.error.issues);
      throw new ApiError({
        statusCode: res.status,
        code: ERROR_CODES.invalidResponse,
        message: 'Invalid response',
      });
    }
    return parsed.data;
  }

  /** Captcha (Turnstile) tokeni API sxemasiga ko'ra JSON body'da `captchaToken` maydonida yuboriladi. */
  const withCaptcha = <B extends object>(body: B, captchaToken?: string) =>
    captchaToken ? { ...body, captchaToken } : body;

  return {
    mode: 'http',
    auth: {
      requestPhoneOtp: ({ captchaToken, ...body }) =>
        request('/auth/phone/request', {
          method: 'POST',
          body: withCaptcha(body, captchaToken),
          schema: otpRequestResultSchema,
          noRefresh: true,
        }),
      verifyPhoneOtp: (body) =>
        request('/auth/phone/verify', {
          method: 'POST',
          body,
          schema: authSessionSchema,
          noRefresh: true,
        }),
      emailLogin: ({ captchaToken, ...body }) =>
        request('/auth/email/login', {
          method: 'POST',
          body: withCaptcha(body, captchaToken),
          schema: authSessionSchema,
          noRefresh: true,
        }),
      /** API doim `202 {status:'accepted'}` qaytaradi (email bandligi oshkor qilinmaydi), sessiya bermaydi. */
      emailRegister: ({ captchaToken, ...body }) =>
        request(EP.auth.emailRegister, {
          method: 'POST',
          body: withCaptcha(body, captchaToken),
          schema: acceptedResultSchema,
          noRefresh: true,
        }),
      verifyEmail: (token) =>
        request(EP.auth.emailVerify, {
          method: 'POST',
          body: { token },
          schema: emailVerifyResultSchema,
          noRefresh: true,
        }),
      resendVerification: ({ captchaToken, ...body }) =>
        request(EP.auth.emailResend, {
          method: 'POST',
          body: withCaptcha(body, captchaToken),
          schema: acceptedResultSchema,
          noRefresh: true,
        }),
      forgotPassword: ({ captchaToken, ...body }) =>
        request(EP.auth.passwordForgot, {
          method: 'POST',
          body: withCaptcha(body, captchaToken),
          schema: acceptedResultSchema,
          noRefresh: true,
        }),
      resetPassword: (body) =>
        request(EP.auth.passwordReset, { method: 'POST', body, noRefresh: true }),
      changePassword: (body) =>
        request(EP.auth.passwordChange, {
          method: 'POST',
          body,
          schema: revokeSessionsResultSchema,
        }),
      requestEmailChange: (newEmail) =>
        request(EP.auth.emailChange, {
          method: 'POST',
          body: { newEmail },
          schema: acceptedResultSchema,
        }),
      confirmEmailChange: (token) =>
        request(EP.auth.emailChangeConfirm, {
          method: 'POST',
          body: { token },
          schema: emailVerifyResultSchema,
          noRefresh: true,
        }),
      verifyMfa: (code) =>
        request(EP.auth.mfaVerify, { method: 'POST', body: { code }, schema: authSessionSchema }),
      stepUp: (body) =>
        request(EP.auth.stepUp, {
          method: 'POST',
          body,
          schema: z.object({ reauthenticatedAt: z.string() }),
        }),
      apple: (body) =>
        request(EP.auth.apple, {
          method: 'POST',
          body,
          schema: authSessionSchema,
          noRefresh: true,
        }),
      google: (body) =>
        request('/auth/google', {
          method: 'POST',
          body,
          schema: authSessionSchema,
          noRefresh: true,
        }),
      telegram: (body) =>
        request('/auth/telegram', {
          method: 'POST',
          body,
          schema: authSessionSchema,
          noRefresh: true,
        }),
      telegramBotStart: () =>
        request(TG.start, {
          method: 'POST',
          body: {},
          schema: telegramBotStartResultSchema,
          noRefresh: true,
        }),
      telegramBotVerify: (body) =>
        request(TG.verify, { method: 'POST', body, schema: authSessionSchema, noRefresh: true }),
      refresh,
      logout: () => request(EP.auth.logout, { method: 'POST', body: {}, noRefresh: true }),
      logoutAll: () =>
        request(EP.auth.logoutAll, {
          method: 'POST',
          body: {},
          schema: revokeSessionsResultSchema,
        }),
      sessions: () => request(EP.auth.sessions, { schema: z.array(sessionSchema) }),
      revokeSession: (sid) => request(EP.auth.session(sid), { method: 'DELETE' }),
      revokeOtherSessions: () =>
        request(EP.auth.sessions, { method: 'DELETE', schema: revokeSessionsResultSchema }),
      identities: () => request(EP.auth.identities, { schema: z.array(identitySchema) }),
      requestStepUpSms: () =>
        request(EP.auth.stepUpSms, { method: 'POST', body: {}, schema: otpRequestResultSchema }),
      linkPhoneRequest: (phone) =>
        request(EP.auth.linkPhoneRequest, {
          method: 'POST',
          body: { phone },
          schema: otpRequestResultSchema,
        }),
      linkPhoneVerify: (body) =>
        request(EP.auth.linkPhoneVerify, { method: 'POST', body, schema: z.array(identitySchema) }),
      linkEmail: (body) =>
        request(EP.auth.linkEmail, { method: 'POST', body, schema: z.array(identitySchema) }),
      linkGoogle: (body) =>
        request(EP.auth.linkGoogle, { method: 'POST', body, schema: z.array(identitySchema) }),
      linkApple: (body) =>
        request(EP.auth.linkApple, { method: 'POST', body, schema: z.array(identitySchema) }),
      linkTelegram: (body) =>
        request(EP.auth.linkTelegram, { method: 'POST', body, schema: z.array(identitySchema) }),
      unlinkIdentity: (id) =>
        request(EP.auth.identity(id), { method: 'DELETE', schema: z.array(identitySchema) }),
    },
    me: () => request(EP.me, { schema: userMeSchema }),
    updateMe: (patch) => request(EP.me, { method: 'PATCH', body: patch, schema: userMeSchema }),

    home: () => request(EP.home, { schema: homeFeedSchema }),
    // Qo'shiq matni va o'xshash artistlar API'da alohida endpointlar — parallel so'raladi, xato bo'lsa e'tiborsiz.
    track: async (trackId) => {
      const [detail, lyrics] = await Promise.all([
        request(EP.track(trackId), { schema: trackDetailSchema }),
        request(EP.trackLyrics(trackId), { schema: clientLyricsSchema }).catch(() => null),
      ]);
      return { ...detail, lyrics: detail.lyrics ?? lyrics };
    },
    artist: async (artistId) => {
      const [detail, related] = await Promise.all([
        request(EP.artist(artistId), { schema: artistDetailSchema }),
        request(EP.artistRelated(artistId), { schema: clientRelatedArtistsSchema }).catch(
          () => null,
        ),
      ]);
      return {
        ...detail,
        related: detail.related.length ? detail.related : (related?.artists ?? []),
      };
    },
    album: async (albumId) =>
      withAlbumCover(await request(EP.album(albumId), { schema: albumDetailSchema })),
    // Foydalanuvchi pleylistlari `/playlists/:id`, tahririyat to'plamlari `/collections/:id` (discovery).
    // UI bitta `/playlist/:id` sahifasidan foydalanadi: 404 bo'lsa to'plam sifatida so'raladi.
    playlist: async (playlistId) => {
      try {
        return await request(EP.playlist(playlistId), { schema: playlistDetailSchema });
      } catch (e) {
        if (e instanceof ApiError && e.statusCode === 404) {
          return request(EP.collection(playlistId), { schema: playlistDetailSchema });
        }
        throw e;
      }
    },
    uploadImage: async (file, usage, filename) => {
      const ticket = await request('/media/uploads', {
        method: 'POST',
        body: { usage, contentType: file.type, sizeBytes: file.size, filename },
        schema: uploadTicketSchema,
      });
      // Imzolangan PUT to'g'ridan-to'g'ri storage'ga (cookie/CSRF yuborilmaydi — boshqa domen).
      let put: Response;
      try {
        put = await fetch(ticket.uploadUrl, { method: 'PUT', headers: ticket.headers, body: file });
      } catch {
        throw new ApiError({ statusCode: 0, code: ERROR_CODES.network, message: 'Upload failed' });
      }
      if (!put.ok)
        throw new ApiError({
          statusCode: put.status,
          code: 'UPLOAD_FAILED',
          message: 'Upload failed',
        });
      await request(`/media/uploads/${encodeURIComponent(ticket.assetId)}/complete`, {
        method: 'POST',
        body: {},
      });
      return ticket.assetId;
    },
    setAvatar: (assetId) =>
      assetId
        ? request('/me/avatar', { method: 'PUT', body: { assetId }, schema: userMeSchema })
        : request('/me/avatar', { method: 'DELETE', schema: userMeSchema }),
    genres: () => request(EP.genres, { schema: clientListOf(genreSchema) }),
    genre: (genreId) => request(EP.genre(genreId), { schema: genreDetailSchema }),
    chart: (period) => request(EP.chart(period), { schema: chartSchema }),
    search: (q, o) => request(EP.search(q, o?.limit ?? 20), { schema: searchResultSchema }),
    entitlements: () => request(EP.playerEntitlements, { schema: playerEntitlementsSchema }),
    stream: (trackId, o) =>
      request(`${EP.stream(trackId)}${o?.skip ? '?skip=1' : ''}`, { schema: streamInfoSchema }),

    // Ro'yxatlar: API `{ items, nextCursor }` qaytaradi (clientListOf massivga aylantiradi).
    library: {
      likedTracks: () => request(EP.likedTracks, { schema: clientListOf(trackSummarySchema) }),
      likeTrack: (t) => request(EP.likedTrack(t), { method: 'PUT' }),
      unlikeTrack: (t) => request(EP.likedTrack(t), { method: 'DELETE' }),
      playlists: () => request(EP.myPlaylists, { schema: clientListOf(playlistSummarySchema) }),
      createPlaylist: (body) =>
        request(EP.myPlaylists, { method: 'POST', body, schema: playlistSummarySchema }),
      deletePlaylist: (p) => request(EP.playlist(p), { method: 'DELETE' }),
      addToPlaylist: (p, trackIds) =>
        request(EP.playlistTracks(p), { method: 'POST', body: { trackIds } }),
      removeFromPlaylist: (p, t) => request(EP.playlistTrack(p, t), { method: 'DELETE' }),
      reorderPlaylist: (p, trackIds) =>
        request(EP.playlistTracks(p), { method: 'PUT', body: { trackIds } }),
      updatePlaylist: (p, patch) =>
        request(EP.playlist(p), { method: 'PATCH', body: patch, schema: playlistSummarySchema }),
      setPlaylistCover: (p, assetId) =>
        assetId
          ? request(`${EP.playlist(p)}/cover`, {
              method: 'PUT',
              body: { assetId },
              schema: playlistSummarySchema,
            })
          : request(`${EP.playlist(p)}/cover`, { method: 'DELETE', schema: playlistSummarySchema }),
      followedArtists: () =>
        request(EP.followedArtists, { schema: clientListOf(artistSummarySchema) }),
      followArtist: (a) => request(EP.followedArtist(a), { method: 'PUT' }),
      unfollowArtist: (a) => request(EP.followedArtist(a), { method: 'DELETE' }),
      savedAlbums: () => request(EP.savedAlbums, { schema: clientListOf(albumSummarySchema) }),
      history: () => request(EP.history, { schema: clientListOf(historyItemSchema) }),
      // Idempotentlik: har tinglash uchun bitta clientEventId (qayta urinishda o'zgarmaydi).
      recordPlay: (event) =>
        request(EP.plays, {
          method: 'POST',
          body: { ...event, clientEventId: event.clientEventId ?? crypto.randomUUID() },
          idempotent: true,
        }),
    },

    listener: {
      recordPlays: (events) =>
        request(EP.plays, {
          method: 'POST',
          body: { events },
          schema: clientPlayIngestResultSchema,
        }),
      clearHistory: () => request(EP.history, { method: 'DELETE' }),
      flags: async (q) => {
        const p = new URLSearchParams({ platform: 'web' });
        if (q.locale) p.set('locale', q.locale);
        if (q.deviceId) p.set('deviceId', q.deviceId);
        return (
          await request(`/flags?${p.toString()}`, { schema: clientFlagsSchema, noRefresh: true })
        ).flags;
      },
      publicSettings: () =>
        request('/settings/public', { schema: clientPublicSettingsSchema, noRefresh: true }),
    },

    notifications: {
      list: (o = {}) => {
        const q = new URLSearchParams();
        if (o.cursor) q.set('cursor', o.cursor);
        if (o.limit) q.set('limit', String(o.limit));
        if (o.unreadOnly) q.set('unreadOnly', '1');
        const qs = q.toString();
        return request(`${EP.notifications}${qs ? `?${qs}` : ''}`, {
          schema: pagedNotificationsSchema,
        });
      },
      unreadCount: async () =>
        (await request(`${EP.notifications}/unread-count`, { schema: unreadCountSchema })).unread,
      markRead: (ids) =>
        request(EP.notificationsRead, {
          method: 'POST',
          body: { ids },
          schema: unreadCountSchema.passthrough(),
        }),
      markAllRead: () =>
        request(EP.notificationsRead, {
          method: 'POST',
          body: { all: true },
          schema: unreadCountSchema.passthrough(),
        }),
      remove: (id) =>
        request(`${EP.notifications}/${encodeURIComponent(id)}`, { method: 'DELETE' }),
      telegram: () => request(TG.status, { schema: telegramStatusSchema }),
      telegramLink: () =>
        request(TG.link, { method: 'POST', body: {}, schema: telegramLinkResultSchema }),
      telegramUnlink: () => request(TG.status, { method: 'DELETE', schema: telegramStatusSchema }),
      preferences: async () =>
        (await request('/me/notification-preferences', { schema: notificationPreferencesSchema }))
          .items,
      updatePreferences: async (items) =>
        (
          await request('/me/notification-preferences', {
            method: 'PUT',
            body: { items },
            schema: notificationPreferencesSchema,
          })
        ).items,
    },
    social: createHttpSocialApi(request),
    oqim: createHttpOqimApi(request),
    usernames: createHttpUsernamesApi(request),
    videos: {
      list: (o) => request(MX.videos(o), { schema: videoListSchema }),
      get: (id) => request(MX.video(id), { schema: videoDetailSchema }),
      forTrack: (id) => request(MX.trackVideos(id), { schema: z.array(videoSummarySchema) }),
      forArtist: (id) => request(MX.artistVideos(id), { schema: z.array(videoSummarySchema) }),
      // POST: har chaqiruv pre-roll chastotasi hisobiga kiradi (GET — eski klientlar uchun API'da qoldi).
      play: (id) => request(MX.videoPlay(id), { method: 'POST', schema: videoPlaybackSchema }),
      reportView: (id, watchedSec) =>
        request(MX.videoView(id), {
          method: 'POST',
          body: { watchedSec: Math.max(0, Math.round(watchedSec)) },
          schema: videoViewResultSchema,
        }),
    },
    ringtones: {
      forTrack: (id) => request(MX.trackRingtones(id), { schema: z.array(ringtoneSummarySchema) }),
      forArtist: (id) =>
        request(MX.artistRingtones(id), { schema: z.array(ringtoneSummarySchema) }),
      quota: () => request(MX.ringtoneQuota, { schema: ringtoneQuotaSchema }),
      download: (id, format) =>
        request(MX.ringtoneDownload(id), {
          method: 'POST',
          body: { format },
          schema: ringtoneDownloadSchema,
        }),
    },
    legal: {
      document: (slug, locale) =>
        request(`${LEGAL_ENDPOINTS.document(slug)}?locale=${encodeURIComponent(locale)}`, {
          schema: legalDocumentSchema,
          noRefresh: true,
        }),
      updates: async (locale) =>
        (
          await request(`${LEGAL_ENDPOINTS.updates}?locale=${encodeURIComponent(locale)}`, {
            schema: legalUpdatesSchema,
            noRefresh: true,
          })
        ).items,
      acceptance: () =>
        request(LEGAL_ENDPOINTS.acceptance, { schema: legalAcceptanceStatusSchema }),
      accept: (codes) =>
        request(LEGAL_ENDPOINTS.acceptance, {
          method: 'POST',
          body: codes ? { codes } : {},
          schema: legalAcceptanceStatusSchema,
        }),
    },
  };
}
