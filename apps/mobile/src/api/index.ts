import {
  AUTH_HEADERS,
  CLIENT_ENDPOINTS as EP,
  acceptedResultSchema,
  albumSummarySchema,
  artistSummarySchema,
  authResultSchema,
  clientDownloadLicenseSchema,
  clientDownloadValidateResultSchema,
  clientListOf,
  clientRelatedArtistsSchema,
  clientHistoryItemSchema,
  clientNotificationPageSchema,
  notificationPreferencesSchema,
  TELEGRAM_BOT_ENDPOINTS as TG,
  telegramBotStartResultSchema,
  telegramLinkResultSchema,
  telegramStatusSchema,
  type TelegramBotVerify,
  unreadCountSchema,
  type NotificationPreferenceItem,
  clientPlaylistSummarySchema,
  identitySchema,
  playerEntitlementsSchema,
  otpRequestResultSchema,
  revokeSessionsResultSchema,
  sessionSchema,
  trackSummarySchema,
  userMeSchema,
  LEGAL_ENDPOINTS,
  legalAcceptanceStatusSchema,
  legalUpdatesSchema,
  type AppleLogin,
  type AudioQuality,
  type ClientCreatePlaylist,
  type ClientPlayEvent,
  type ClientPushTokenRegister,
  type EmailLogin,
  type StepUpRequest,
  type TelegramLogin,
  type UserMe,
  type RetryGiveUpInfo,
  MEDIA_EXTRAS_ENDPOINTS as MX,
  ringtoneDownloadSchema,
  ringtoneQuotaSchema,
  ringtoneSummarySchema,
  videoDetailSchema,
  videoListSchema,
  videoPlaybackSchema,
  videoSummarySchema,
  videoViewResultSchema,
  type RingtoneFormat,
} from '@zornavo/shared';
import { randomUUID } from 'expo-crypto';
import { z } from 'zod';
import { getInstallId } from '@/auth/deviceId';
import { Platform } from 'react-native';
import { createSecureTokenStore } from '@/auth/tokenStore';
import { assertSecureBaseUrl, env } from '@/lib/env';
import { mockSessionStorage } from '@/lib/secure/secureStorage';
import {
  createApiClient,
  createFetchTransport,
  type ApiClient,
  type SessionEndReason,
} from './client';
import { createMockServer } from './mock/server';
import { captureMockPersona } from './mock/persona';
import {
  albumDetailSchema,
  artistDetailSchema,
  genreSchema,
  homeSchema,
  lyricsSchema,
  playlistSchema,
  searchResultSchema,
  streamSchema,
  trackDetailSchema,
} from './types';

/**
 * Kirish javobi (API `AuthResult`, bearer transport) → klient ichki ko'rinishi: tokenlar + foydalanuvchi.
 * Bearer rejimda `tokens` doim bor; bo'lmasa (noto'g'ri transport) — xato.
 */
export const loginResponseSchema = authResultSchema.transform((r, ctx) => {
  if (!r.tokens) {
    ctx.addIssue({ code: 'custom', message: 'tokens missing (bearer transport expected)' });
    return z.NEVER;
  }
  return { ...r.tokens, user: r.user, isNewUser: r.isNewUser, mfaRequired: r.mfaRequired };
});
export type LoginResponse = z.output<typeof loginResponseSchema>;

/** API `{ sent, retryAfterSec, expiresInSec }` → oqim ichidagi nomlar. */
export const otpRequestResponseSchema = otpRequestResultSchema.transform((r) => ({
  resendAfterSec: r.retryAfterSec,
  ttlSec: r.expiresInSec,
}));

type SessionListener = (reason: SessionEndReason) => void;
const sessionListeners = new Set<SessionListener>();
export const onSessionEnd = (l: SessionListener) => {
  sessionListeners.add(l);
  return () => sessionListeners.delete(l);
};

const loginRequiredListeners = new Set<() => void>();
/** API `401 LOGIN_REQUIRED` (mehmon kirishi yopilgan, `guest_access_mobile = false`) — sozlamalar yangilanadi. */
export const onLoginRequired = (l: () => void) => {
  loginRequiredListeners.add(l);
  return () => loginRequiredListeners.delete(l);
};

/**
 * Har so'rovda: `X-Client-Platform` (API "faqat akkaunt bilan" doirasini shundan aniqlaydi — `ios` / `android` mobil)
 * va `X-Device-Id` (qurilma o'rnatish identifikatori; olinmasa — yuborilmaydi).
 */
export async function defaultRequestHeaders(
  installId: () => Promise<string> = getInstallId,
): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    [AUTH_HEADERS.clientPlatform]: Platform.OS === 'ios' ? 'ios' : 'android',
  };
  try {
    headers['X-Device-Id'] = await installId();
  } catch {
    /* identifikator yo'q — faqat platforma */
  }
  return headers;
}

const mfaListeners = new Set<() => void>();
/** SEC2-N01: istalgan so'rov `403 MFA_REQUIRED` qaytarsa chaqiriladi (ilova 2FA ekranini ochadi). */
export const onMfaRequired = (l: () => void) => {
  mfaListeners.add(l);
  return () => mfaListeners.delete(l);
};

type OverloadedListener = (info: RetryGiveUpInfo) => void;
const overloadedListeners = new Set<OverloadedListener>();
/** Qayta urinishlardan keyin ham 503 OVERLOADED / 429 (UI `apiErrors.OVERLOADED` ni ko'rsatadi). */
export const onOverloaded = (l: OverloadedListener) => {
  overloadedListeners.add(l);
  return () => overloadedListeners.delete(l);
};

function createDefaultClient(): ApiClient {
  if (!env.useMocks) assertSecureBaseUrl(env.apiUrl, env.isDev);
  // Web + mock: mock server sessiyasi localStorage'da (yangilash / yangi tabda login saqlanadi; tokenlar soxta).
  // `?persona=` (masalan, /login?persona=premium) ilova ochilishida o'qiladi — kirishdan oldin ham amal qiladi.
  if (env.useMocks) captureMockPersona();
  const mockStore = env.useMocks ? mockSessionStorage() : null;
  const persistence = mockStore
    ? {
        load: () => mockStore.getItem('zornavo.mock.server'),
        save: (v: string) => mockStore.setItem('zornavo.mock.server', v),
      }
    : undefined;
  const transport = env.useMocks
    ? createMockServer({ latencyMs: 450, persistence }).transport
    : createFetchTransport(env.apiUrl);
  return createApiClient({
    transport,
    tokenStore: createSecureTokenStore(),
    defaultHeaders: () => defaultRequestHeaders(),
    onSessionEnd: (reason) => sessionListeners.forEach((l) => l(reason)),
    onMfaRequired: () => mfaListeners.forEach((l) => l()),
    onLoginRequired: () => loginRequiredListeners.forEach((l) => l()),
    onOverloaded: (info) => overloadedListeners.forEach((l) => l(info)),
  });
}

export const client = createDefaultClient();

/** Captcha (Turnstile) tokeni API sxemasiga ko'ra JSON body'da `captchaToken`. */
const withCaptcha = <B extends object>(body: B, captchaToken?: string) =>
  captchaToken ? { ...body, captchaToken } : body;
const ok = z.unknown();

/** Tipli endpoint funksiyalari. Yo'llar `CLIENT_ENDPOINTS` (web bilan bir xil); javoblar Zod bilan tekshiriladi. */
export const api = {
  auth: {
    requestPhoneOtp: (phone: string, captchaToken?: string) =>
      client.post(EP.auth.phoneRequest, withCaptcha({ phone }, captchaToken), {
        auth: 'none',
        schema: otpRequestResponseSchema,
      }),
    verifyPhoneOtp: (phone: string, code: string) =>
      client.post(
        EP.auth.phoneVerify,
        { phone, code },
        { auth: 'none', schema: loginResponseSchema },
      ),
    emailLogin: (body: EmailLogin) =>
      client.post(EP.auth.emailLogin, body, { auth: 'none', schema: loginResponseSchema }),
    /** Doim `202 {status:'accepted'}`; kirish email tasdiqlangandan keyin. */
    emailRegister: (
      body: { email: string; password: string; displayName: string },
      captchaToken?: string,
    ) =>
      client.post(EP.auth.emailRegister, withCaptcha(body, captchaToken), {
        auth: 'none',
        schema: acceptedResultSchema,
      }),
    resendVerification: (email: string, captchaToken?: string) =>
      client.post(EP.auth.emailResend, withCaptcha({ email }, captchaToken), {
        auth: 'none',
        schema: acceptedResultSchema,
      }),
    forgotPassword: (email: string, captchaToken?: string) =>
      client.post(EP.auth.passwordForgot, withCaptcha({ email }, captchaToken), {
        auth: 'none',
        schema: acceptedResultSchema,
      }),
    google: (idToken: string) =>
      client.post(EP.auth.google, { idToken }, { auth: 'none', schema: loginResponseSchema }),
    apple: (body: AppleLogin) =>
      client.post(EP.auth.apple, body, { auth: 'none', schema: loginResponseSchema }),
    telegram: (payload: TelegramLogin) =>
      client.post(EP.auth.telegram, payload, { auth: 'none', schema: loginResponseSchema }),
    /** Telegram bot orqali kirish: havola + maxfiy so'rov ID; kod botdan keladi. */
    telegramBotStart: () =>
      client.post(TG.start, {}, { auth: 'none', schema: telegramBotStartResultSchema }),
    telegramBotVerify: (body: TelegramBotVerify) =>
      client.post(TG.verify, body, { auth: 'none', schema: loginResponseSchema }),
    /** 2FA: TOTP yoki tiklash kodi bilan joriy sessiyani tasdiqlash — yangi (2FA tasdiqlangan) tokenlar. */
    verifyMfa: (code: string) =>
      client.post(EP.auth.mfaVerify, { code }, { auth: 'required', schema: loginResponseSchema }),
    sessions: () =>
      client.get(EP.auth.sessions, { auth: 'required', schema: z.array(sessionSchema) }),
    revokeSession: (id: string) => client.del(EP.auth.session(id), { auth: 'required' }),
    revokeOtherSessions: () =>
      client.del(EP.auth.sessions, { auth: 'required', schema: revokeSessionsResultSchema }),
    /** Hamma qurilmalardan chiqish: server barcha sessiyalarni bekor qiladi, keyin mahalliy tokenlar o'chiriladi. */
    logoutAll: async () => {
      const r = await client.post(
        EP.auth.logoutAll,
        {},
        { auth: 'required', schema: revokeSessionsResultSchema },
      );
      await client.endLocalSession();
      return r;
    },
    identities: () =>
      client.get(EP.auth.identities, { auth: 'required', schema: z.array(identitySchema) }),
    /** Qayta tasdiqlash (step-up): parol, SMS, TOTP yoki bog'langan Google/Apple/Telegram. */
    stepUp: (body: StepUpRequest) =>
      client.post(EP.auth.stepUp, body, {
        auth: 'required',
        schema: z.object({ reauthenticatedAt: z.string() }),
      }),
    requestStepUpSms: () =>
      client.post(EP.auth.stepUpSms, {}, { auth: 'required', schema: otpRequestResponseSchema }),
    /** Kirish usullarini bog'lash/uzish (step-up talab qilinadi) — javob: yangilangan ro'yxat. */
    linkPhoneRequest: (phone: string) =>
      client.post(
        EP.auth.linkPhoneRequest,
        { phone },
        { auth: 'required', schema: otpRequestResponseSchema },
      ),
    linkPhoneVerify: (phone: string, code: string) =>
      client.post(
        EP.auth.linkPhoneVerify,
        { phone, code },
        { auth: 'required', schema: z.array(identitySchema) },
      ),
    linkEmail: (email: string, password: string) =>
      client.post(
        EP.auth.linkEmail,
        { email, password },
        { auth: 'required', schema: z.array(identitySchema) },
      ),
    linkGoogle: (idToken: string) =>
      client.post(
        EP.auth.linkGoogle,
        { idToken },
        { auth: 'required', schema: z.array(identitySchema) },
      ),
    linkApple: (body: AppleLogin) =>
      client.post(EP.auth.linkApple, body, { auth: 'required', schema: z.array(identitySchema) }),
    linkTelegram: (payload: TelegramLogin) =>
      client.post(EP.auth.linkTelegram, payload, {
        auth: 'required',
        schema: z.array(identitySchema),
      }),
    unlinkIdentity: (id: string) =>
      client.del(EP.auth.identity(id), { auth: 'required', schema: z.array(identitySchema) }),
  },
  me: {
    get: () => client.get<UserMe>(EP.me, { auth: 'required', schema: userMeSchema }),
    update: (
      patch: Partial<
        Pick<UserMe, 'displayName' | 'hideExplicit' | 'locale'> & {
          audioQuality: AudioQuality | 'auto';
          showSupporterBadges: boolean;
          personalizedRecommendations: boolean;
        }
      >,
    ) => client.patch<UserMe>(EP.me, patch, { auth: 'required', schema: userMeSchema }),
    likes: () =>
      client.get(EP.likedTracks, { auth: 'required', schema: clientListOf(trackSummarySchema) }),
    like: (trackId: string) => client.request('PUT', EP.likedTrack(trackId), { auth: 'required' }),
    unlike: (trackId: string) => client.del(EP.likedTrack(trackId), { auth: 'required' }),
    followedArtists: () =>
      client.get(EP.followedArtists, {
        auth: 'required',
        schema: clientListOf(artistSummarySchema),
      }),
    follow: (artistId: string) =>
      client.request('PUT', EP.followedArtist(artistId), { auth: 'required' }),
    unfollow: (artistId: string) => client.del(EP.followedArtist(artistId), { auth: 'required' }),
    savedAlbums: () =>
      client.get(EP.savedAlbums, { auth: 'required', schema: clientListOf(albumSummarySchema) }),
    history: () =>
      client.get(EP.history, { auth: 'required', schema: clientListOf(clientHistoryItemSchema) }),
    recordPlay: (event: ClientPlayEvent) =>
      client.post(
        EP.plays,
        { ...event, clientEventId: event.clientEventId ?? randomUUID() },
        { auth: 'required', idempotent: true },
      ),
  },
  playlists: {
    mine: () =>
      client.get(EP.myPlaylists, {
        auth: 'required',
        schema: clientListOf(clientPlaylistSummarySchema),
      }),
    get: (id: string) => client.get(EP.playlist(id), { auth: 'optional', schema: playlistSchema }),
    create: (body: ClientCreatePlaylist) =>
      client.post(EP.myPlaylists, body, { auth: 'required', schema: clientPlaylistSummarySchema }),
    remove: (id: string) => client.del(EP.playlist(id), { auth: 'required' }),
    addTracks: (id: string, trackIds: string[]) =>
      client.post(EP.playlistTracks(id), { trackIds }, { auth: 'required', schema: ok }),
    removeTrack: (id: string, trackId: string) =>
      client.del(EP.playlistTrack(id, trackId), { auth: 'required' }),
    reorder: (id: string, trackIds: string[]) =>
      client.request('PUT', EP.playlistTracks(id), { body: { trackIds }, auth: 'required' }),
  },
  player: {
    /** Ijro huquqlari: maksimal sifat (tarif), skip limiti va h.k. */
    entitlements: () =>
      client.get(EP.playerEntitlements, { auth: 'required', schema: playerEntitlementsSchema }),
  },
  /** Kliplar: ro'yxat/sahifa ochiq; ijro (imzolangan HLS yoki YouTube) va ko'rish hisobi — faqat kirganlar uchun. */
  videos: {
    list: (q?: { limit?: number; offset?: number }) =>
      client.get(MX.videos(q), { auth: 'optional', schema: videoListSchema }),
    get: (id: string) => client.get(MX.video(id), { auth: 'optional', schema: videoDetailSchema }),
    forTrack: (id: string) =>
      client.get(MX.trackVideos(id), { auth: 'optional', schema: z.array(videoSummarySchema) }),
    forArtist: (id: string) =>
      client.get(MX.artistVideos(id), { auth: 'optional', schema: z.array(videoSummarySchema) }),
    /** POST: har chaqiruv pre-roll chastotasiga kiradi; javobda `ad` (bepul foydalanuvchi, server qarori) bo'lishi mumkin. */
    play: (id: string) =>
      client.post(MX.videoPlay(id), {}, { auth: 'required', schema: videoPlaybackSchema }),
    reportView: (id: string, watchedSec: number) =>
      client.post(
        MX.videoView(id),
        { watchedSec: Math.max(0, Math.round(watchedSec)) },
        { auth: 'required', schema: videoViewResultSchema },
      ),
  },
  /** Ringtonlar: yuklab olish limiti `settings` dan (Premium — cheksiz); fayl imzolangan qisqa muddatli havola. */
  ringtones: {
    forTrack: (id: string) =>
      client.get(MX.trackRingtones(id), {
        auth: 'optional',
        schema: z.array(ringtoneSummarySchema),
      }),
    forArtist: (id: string) =>
      client.get(MX.artistRingtones(id), {
        auth: 'optional',
        schema: z.array(ringtoneSummarySchema),
      }),
    quota: () => client.get(MX.ringtoneQuota, { auth: 'required', schema: ringtoneQuotaSchema }),
    download: (id: string, format: RingtoneFormat) =>
      client.post(
        MX.ringtoneDownload(id),
        { format },
        { auth: 'required', schema: ringtoneDownloadSchema },
      ),
  },
  /** Huquqiy hujjatlar: kutilayotgan o'zgarishlar (banner) va oferta/maxfiylik qabul qilish (13²-modda). */
  legal: {
    updates: (locale: string) =>
      client.get(`${LEGAL_ENDPOINTS.updates}?locale=${encodeURIComponent(locale)}`, {
        auth: 'none',
        schema: legalUpdatesSchema,
      }),
    acceptance: () =>
      client.get(LEGAL_ENDPOINTS.acceptance, {
        auth: 'required',
        schema: legalAcceptanceStatusSchema,
      }),
    accept: () =>
      client.post(
        LEGAL_ENDPOINTS.acceptance,
        {},
        { auth: 'required', schema: legalAcceptanceStatusSchema },
      ),
  },
  notifications: {
    /** Keyset sahifalash (`{ items, nextCursor }`). */
    list: (
      opts: { cursor?: string | null; unreadOnly?: boolean; limit?: number } | string = {},
    ) => {
      const o = typeof opts === 'string' ? { cursor: opts } : opts;
      const q = new URLSearchParams();
      if (o.cursor) q.set('cursor', o.cursor);
      if (o.limit) q.set('limit', String(o.limit));
      if (o.unreadOnly) q.set('unreadOnly', '1');
      const qs = q.toString();
      return client.get(`${EP.notifications}${qs ? `?${qs}` : ''}`, {
        auth: 'required',
        schema: clientNotificationPageSchema,
      });
    },
    unreadCount: async () =>
      (
        await client.get(`${EP.notifications}/unread-count`, {
          auth: 'required',
          schema: unreadCountSchema,
        })
      ).unread,
    /** `ids` berilmasa — hammasi (`{ all: true }`). */
    markRead: (ids?: string[]) =>
      client.post(EP.notificationsRead, ids?.length ? { ids } : { all: true }, {
        auth: 'required',
        schema: unreadCountSchema.passthrough(),
      }),
    remove: (id: string) =>
      client.del(`${EP.notifications}/${encodeURIComponent(id)}`, { auth: 'required' }),
    preferences: async () =>
      (
        await client.get('/me/notification-preferences', {
          auth: 'required',
          schema: notificationPreferencesSchema,
        })
      ).items,
    telegram: () => client.get(TG.status, { auth: 'required', schema: telegramStatusSchema }),
    telegramLink: () =>
      client.post(TG.link, {}, { auth: 'required', schema: telegramLinkResultSchema }),
    telegramUnlink: () =>
      client.request('DELETE', TG.status, { auth: 'required', schema: telegramStatusSchema }),
    updatePreferences: async (items: NotificationPreferenceItem[]) =>
      (
        await client.request('PUT', '/me/notification-preferences', {
          body: { items },
          auth: 'required',
          schema: notificationPreferencesSchema,
        })
      ).items,
    registerPushToken: (body: ClientPushTokenRegister) =>
      client.post(EP.pushTokens, body, { auth: 'required' }),
    unregisterPushToken: (token: string) =>
      client.post(EP.pushTokensUnregister, { token }, { auth: 'required' }),
  },
  downloads: {
    /** Litsenziya + qisqa muddatli fayl havolasi (`X-Device-Id` avtomatik qo'shiladi). */
    request: (trackId: string, quality?: AudioQuality) =>
      client.post(EP.downloads, quality ? { trackId, quality } : { trackId }, {
        auth: 'required',
        schema: clientDownloadLicenseSchema,
      }),
    list: () =>
      client.get(EP.downloads, {
        auth: 'required',
        schema: clientListOf(clientDownloadLicenseSchema),
      }),
    /** Litsenziya ID'lari bo'yicha: `{ valid, revoked }`. */
    validate: (licenseIds: string[]) =>
      client.post(
        EP.downloadsValidate,
        { ids: licenseIds },
        { auth: 'required', schema: clientDownloadValidateResultSchema },
      ),
    renew: (licenseId: string) =>
      client.post(
        EP.downloadRenew(licenseId),
        {},
        { auth: 'required', schema: clientDownloadLicenseSchema },
      ),
    remove: (licenseId: string) => client.del(EP.download(licenseId), { auth: 'required' }),
  },
  catalog: {
    home: () => client.get(EP.home, { schema: homeSchema }),
    genres: () => client.get(EP.genres, { schema: clientListOf(genreSchema) }),
    search: (q: string) => client.get(EP.search(q), { schema: searchResultSchema }),
    track: async (id: string) => {
      const [detail, lyrics] = await Promise.all([
        client.get(EP.track(id), { schema: trackDetailSchema }),
        client.get(EP.trackLyrics(id), { schema: lyricsSchema }).catch(() => null),
      ]);
      return { ...detail, lyrics: detail.lyrics ?? lyrics };
    },
    stream: (id: string) => client.get(EP.stream(id), { auth: 'required', schema: streamSchema }),
    artist: async (id: string) => {
      const [detail, related] = await Promise.all([
        client.get(EP.artist(id), { schema: artistDetailSchema }),
        client.get(EP.artistRelated(id), { schema: clientRelatedArtistsSchema }).catch(() => null),
      ]);
      return {
        ...detail,
        related: detail.related.length ? detail.related : (related?.artists ?? []),
      };
    },
    album: (id: string) => client.get(EP.album(id), { schema: albumDetailSchema }),
    collection: (id: string) => client.get(EP.collection(id), { schema: playlistSchema }),
  },
};
