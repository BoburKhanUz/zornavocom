import {
  CLIENT_ENDPOINTS as EP,
  acceptedResultSchema,
  emailVerifyResultSchema,
  identitySchema,
  revokeSessionsResultSchema,
  sessionSchema,
  AUTH_COOKIES,
  AUTH_HEADERS,
  AUTH_TRANSPORT_COOKIE,
  userMeSchema,
  trackSummarySchema,
  artistSummarySchema,
  albumSummarySchema,
} from '@zornavo/shared';
import { z, type ZodType, type ZodTypeDef } from 'zod';
import { readCookie } from '../utils/cookies';
import { ApiError, ERROR_CODES } from './errors';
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
import type { ZornavoApi } from './types';

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

interface RequestOptions<T> {
  method?: Method;
  body?: unknown;
  schema?: ZodType<T, ZodTypeDef, unknown>;
  /** 401 bo'lsa refresh qilib qayta urinmaslik (auth endpointlari uchun) */
  noRefresh?: boolean;
  headers?: Record<string, string>;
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

/** CSRF tokeni sessiyaga bog'langan (API HMAC(sid)): klient uni yaratmaydi — cookie yoki auth javobidagi `csrfToken`. */
export function rememberCsrfToken(json: unknown): void {
  if (json && typeof json === 'object' && typeof (json as { csrfToken?: unknown }).csrfToken === 'string')
    csrfFromResponse = (json as { csrfToken: string }).csrfToken;
}

export function authHeaders(method: string): Record<string, string> {
  const headers: Record<string, string> = { [AUTH_HEADERS.transport]: AUTH_TRANSPORT_COOKIE };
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
export function createHttpApi(baseUrl: string): ZornavoApi {
  let refreshing: Promise<void> | null = null;

  async function raw(
    path: string,
    method: Method,
    body: unknown,
    extraHeaders?: Record<string, string>,
  ) {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Accept-Language': currentLocale(),
      ...extraHeaders,
      ...authHeaders(method),
    };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    try {
      return await fetch(`${baseUrl}${path}`, {
        method,
        headers,
        credentials: 'include',
        cache: 'no-store',
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new ApiError({ statusCode: 0, code: ERROR_CODES.network, message: 'Network error' });
    }
  }

  function refresh(): Promise<void> {
    refreshing ??= raw('/auth/refresh', 'POST', {})
      .then(async (res) => {
        const json: unknown = await res.json().catch(() => null);
        if (!res.ok) throw ApiError.from(json, res.status);
        rememberCsrfToken(json);
      })
      .finally(() => {
        refreshing = null;
      });
    return refreshing;
  }

  async function request<T = void>(path: string, opts: RequestOptions<T> = {}): Promise<T> {
    const method = opts.method ?? 'GET';
    let res = await raw(path, method, opts.body, opts.headers);
    if (res.status === 401 && !opts.noRefresh) {
      try {
        await refresh();
      } catch {
        throw ApiError.from(await res.json().catch(() => null), 401);
      }
      res = await raw(path, method, opts.body, opts.headers);
    }
    if (!res.ok) throw ApiError.from(await res.json().catch(() => null), res.status);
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
  const id = encodeURIComponent;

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
      refresh,
      logout: () => request(EP.auth.logout, { method: 'POST', body: {}, noRefresh: true }),
      logoutAll: () =>
        request(EP.auth.logoutAll, { method: 'POST', body: {}, schema: revokeSessionsResultSchema }),
      sessions: () => request(EP.auth.sessions, { schema: z.array(sessionSchema) }),
      revokeSession: (sid) => request(EP.auth.session(sid), { method: 'DELETE' }),
      revokeOtherSessions: () =>
        request(EP.auth.sessions, { method: 'DELETE', schema: revokeSessionsResultSchema }),
      identities: () => request(EP.auth.identities, { schema: z.array(identitySchema) }),
    },
    me: () => request('/me', { schema: userMeSchema }),
    updateMe: (patch) => request('/me', { method: 'PATCH', body: patch, schema: userMeSchema }),

    home: () => request('/home', { schema: homeFeedSchema }),
    track: (trackId) => request(`/tracks/${id(trackId)}`, { schema: trackDetailSchema }),
    artist: (artistId) => request(`/artists/${id(artistId)}`, { schema: artistDetailSchema }),
    album: (albumId) => request(`/albums/${id(albumId)}`, { schema: albumDetailSchema }),
    playlist: (playlistId) =>
      request(`/playlists/${id(playlistId)}`, { schema: playlistDetailSchema }),
    genres: () => request('/genres', { schema: z.array(genreSchema) }),
    genre: (genreId) => request(`/genres/${id(genreId)}`, { schema: genreDetailSchema }),
    chart: (period) => request(`/charts/${period}`, { schema: chartSchema }),
    search: (q, o) =>
      request(`/search?q=${id(q)}&limit=${o?.limit ?? 20}`, { schema: searchResultSchema }),
    stream: (trackId) => request(`/tracks/${id(trackId)}/stream`, { schema: streamInfoSchema }),

    library: {
      likedTracks: () => request('/me/likes/tracks', { schema: z.array(trackSummarySchema) }),
      likeTrack: (t) => request(`/me/likes/tracks/${id(t)}`, { method: 'PUT' }),
      unlikeTrack: (t) => request(`/me/likes/tracks/${id(t)}`, { method: 'DELETE' }),
      playlists: () => request('/me/playlists', { schema: z.array(playlistSummarySchema) }),
      createPlaylist: (body) =>
        request('/me/playlists', { method: 'POST', body, schema: playlistSummarySchema }),
      deletePlaylist: (p) => request(`/playlists/${id(p)}`, { method: 'DELETE' }),
      addToPlaylist: (p, trackIds) =>
        request(`/playlists/${id(p)}/tracks`, { method: 'POST', body: { trackIds } }),
      removeFromPlaylist: (p, t) =>
        request(`/playlists/${id(p)}/tracks/${id(t)}`, { method: 'DELETE' }),
      reorderPlaylist: (p, trackIds) =>
        request(`/playlists/${id(p)}/tracks`, { method: 'PUT', body: { trackIds } }),
      followedArtists: () =>
        request('/me/following/artists', { schema: z.array(artistSummarySchema) }),
      followArtist: (a) => request(`/me/following/artists/${id(a)}`, { method: 'PUT' }),
      unfollowArtist: (a) => request(`/me/following/artists/${id(a)}`, { method: 'DELETE' }),
      savedAlbums: () => request('/me/albums', { schema: z.array(albumSummarySchema) }),
      history: () => request('/me/history', { schema: z.array(historyItemSchema) }),
      recordPlay: (event) => request('/plays', { method: 'POST', body: event }),
    },
  };
}
