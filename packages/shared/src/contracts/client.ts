/**
 * Tinglovchi klientlari (web + mobil) kutadigan javob shakllari va endpoint yo'llari.
 *
 * Avval `apps/web/src/lib/api/schemas.ts` va `apps/mobile/src/api/types.ts` da alohida (va bir-biriga zid)
 * yozilgan edi; endi ikkala klient shu fayldan foydalanadi. Nomlar `client` prefiksli — `api-schemas.ts`
 * (katalog API'ning hozirgi javoblari) va boshqa jamoalar kontraktlari bilan to'qnashmasligi uchun.
 * API endpointlari shu shakllarga moslashtirilganda dublikatlar shu yerda birlashtiriladi.
 */
import { z } from 'zod';
import { AUDIO_QUALITIES, LOCALES, PLAY_SOURCES } from '../enums';
import { CHART_PERIODS, DOWNLOAD_STATUSES, NOTIFICATION_TYPES, PUSH_PROVIDERS } from '../domain-enums';
import { albumSummarySchema, artistSummarySchema, paginated, trackSummarySchema } from '../schemas';
import { authResultSchema } from '../api-schemas';

// ---------- Katalog ----------

export const clientGenreSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  /** Kartochka gradienti [boshlanish, tugash]. */
  colors: z.tuple([z.string(), z.string()]),
});
export type ClientGenre = z.infer<typeof clientGenreSchema>;

export const clientPlaylistSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  coverUrl: z.string().nullable(),
  /** Tahririyat/tizim pleylistlarida egasi bo'lmasligi mumkin. */
  owner: z.object({ id: z.string(), displayName: z.string() }).nullable(),
  trackCount: z.number().int(),
  isPublic: z.boolean(),
  /** Tahririyat to'plami (collection) — foydalanuvchi pleylisti emas. */
  editorial: z.boolean(),
});
export type ClientPlaylistSummary = z.infer<typeof clientPlaylistSummarySchema>;

/** `timeMs: null` — sinxronlanmagan qator. `plain` — sinxron bo'lmagan matn (bo'lsa). */
export const clientLyricsLineSchema = z.object({ timeMs: z.number().int().nonnegative().nullable(), text: z.string() });
export const clientLyricsSchema = z.object({
  synced: z.boolean(),
  lines: z.array(clientLyricsLineSchema),
  plain: z.string().nullable().optional(),
});
export type ClientLyrics = z.infer<typeof clientLyricsSchema>;
export type ClientLyricsLine = z.infer<typeof clientLyricsLineSchema>;

export const CLIENT_CREDIT_ROLES = ['performer', 'lyrics', 'music', 'producer'] as const;

export const clientArtistDetailSchema = artistSummarySchema.extend({
  bio: z.string().nullable(),
  followers: z.number().int(),
  monthlyListeners: z.number().int(),
  following: z.boolean().optional(),
  topTracks: z.array(trackSummarySchema),
  albums: z.array(albumSummarySchema),
  related: z.array(artistSummarySchema).default([]),
});
export type ClientArtistDetail = z.infer<typeof clientArtistDetailSchema>;

export const clientAlbumDetailSchema = albumSummarySchema.extend({
  tracks: z.array(trackSummarySchema),
  totalDurationSec: z.number().int(),
  label: z.string().nullable(),
  genre: clientGenreSchema.nullable().default(null),
  moreByArtist: z.array(albumSummarySchema).default([]),
  saved: z.boolean().optional(),
});
export type ClientAlbumDetail = z.infer<typeof clientAlbumDetailSchema>;

export const clientTrackDetailSchema = trackSummarySchema.extend({
  genre: clientGenreSchema.nullable(),
  releaseDate: z.string().nullable(),
  likeCount: z.number().int().default(0),
  lyrics: clientLyricsSchema.nullable(),
  credits: z.array(z.object({ role: z.enum(CLIENT_CREDIT_ROLES), name: z.string() })).default([]),
  moreByArtist: z.array(trackSummarySchema).default([]),
});
export type ClientTrackDetail = z.infer<typeof clientTrackDetailSchema>;

export const clientPlaylistDetailSchema = clientPlaylistSummarySchema.extend({
  tracks: z.array(trackSummarySchema),
  totalDurationSec: z.number().int(),
});
export type ClientPlaylistDetail = z.infer<typeof clientPlaylistDetailSchema>;

export const clientHomeFeedSchema = z.object({
  premiere: z.object({ album: albumSummarySchema, tagline: z.string(), description: z.string() }).nullable(),
  trending: z.array(trackSummarySchema),
  newReleases: z.array(albumSummarySchema),
  collections: z.array(clientPlaylistSummarySchema),
  popularArtists: z.array(artistSummarySchema),
  genres: z.array(clientGenreSchema).default([]),
});
export type ClientHomeFeed = z.infer<typeof clientHomeFeedSchema>;

export const clientGenreDetailSchema = clientGenreSchema.extend({
  topTracks: z.array(trackSummarySchema),
  albums: z.array(albumSummarySchema),
  artists: z.array(artistSummarySchema),
  playlists: z.array(clientPlaylistSummarySchema),
});
export type ClientGenreDetail = z.infer<typeof clientGenreDetailSchema>;

export type ClientChartPeriod = (typeof CHART_PERIODS)[number];
export const clientChartSchema = z.object({
  period: z.enum(CHART_PERIODS),
  updatedAt: z.string(),
  // Trek chartida `track` doim bor; albom/artist chartlari elementlari (track yo'q) klient ro'yxatidan chiqariladi.
  items: z
    .array(z.object({ rank: z.number().int(), previousRank: z.number().int().nullable(), track: trackSummarySchema.optional() }))
    .transform((rows) =>
      rows.flatMap((r) => (r.track ? [{ rank: r.rank, previousRank: r.previousRank, track: r.track }] : [])),
    ),
});
export type ClientChart = z.infer<typeof clientChartSchema>;

export const clientSearchResultSchema = z.object({
  tracks: z.array(trackSummarySchema),
  artists: z.array(artistSummarySchema),
  albums: z.array(albumSummarySchema),
  playlists: z.array(clientPlaylistSummarySchema).default([]),
});
export type ClientSearchResult = z.infer<typeof clientSearchResultSchema>;

/** `GET /tracks/:id/stream` — qisqa muddatli imzolangan havola (HLS yoki progressive). */
export const clientStreamInfoSchema = z.object({
  url: z.string(),
  type: z.enum(['hls', 'progressive']),
  quality: z.enum(AUDIO_QUALITIES),
  expiresAt: z.string().nullable(),
});
export type ClientStreamInfo = z.infer<typeof clientStreamInfoSchema>;

// ---------- Kutubxona ----------

export const clientHistoryItemSchema = z.object({ playedAt: z.string(), track: trackSummarySchema });
export type ClientHistoryItem = z.infer<typeof clientHistoryItemSchema>;

/** `POST /plays` (listener.ts `playEventInputSchema` ning klient qismi). `clientEventId` — idempotentlik kaliti. */
export const clientPlayEventSchema = z.object({
  clientEventId: z.string().uuid().optional(),
  trackId: z.string(),
  source: z.enum(PLAY_SOURCES),
  listenedSec: z.number().int().min(0),
});
export type ClientPlayEvent = z.infer<typeof clientPlayEventSchema>;

export const clientCreatePlaylistSchema = z.object({
  title: z.string().trim().min(1).max(100),
  description: z.string().max(300).optional(),
  isPublic: z.boolean().optional(),
});
export type ClientCreatePlaylist = z.infer<typeof clientCreatePlaylistSchema>;
export const clientPlaylistTracksSchema = z.object({ trackIds: z.array(z.string()).min(1).max(500) });

// ---------- Auth (web cookie rejimi) ----------

/** Web: tokenlar httpOnly cookie'da, javobdan faqat foydalanuvchi va belgilar olinadi. */
export const clientAuthSessionSchema = authResultSchema.pick({ user: true, isNewUser: true, mfaRequired: true }).partial({ mfaRequired: true });
export type ClientAuthSession = z.infer<typeof clientAuthSessionSchema>;

// ---------- Bildirishnomalar va push ----------

/** `POST /me/push-tokens` — qurilma push tokenini ro'yxatdan o'tkazish (idempotent, token bo'yicha upsert). */
/** `POST /me/push-tokens` (platforma sessiya/qurilmadan aniqlanadi). O'chirish: `POST /me/push-tokens/unregister`. */
export const clientPushTokenRegisterSchema = z.object({
  token: z.string().min(10).max(512),
  provider: z.enum(PUSH_PROVIDERS),
  locale: z.enum(LOCALES).optional(),
});
export const clientPushTokenUnregisterSchema = z.object({ token: z.string().min(10).max(512) });
export type ClientPushTokenRegister = z.infer<typeof clientPushTokenRegisterSchema>;

export const clientNotificationSchema = z.object({
  id: z.string(),
  type: z.enum(NOTIFICATION_TYPES),
  titleKey: z.string(),
  params: z.record(z.string(), z.unknown()).nullable(),
  data: z.record(z.string(), z.unknown()).nullable(),
  imageUrl: z.string().nullable(),
  read: z.boolean().optional(),
  readAt: z.string().nullable(),
  createdAt: z.string(),
});
export type ClientNotification = z.infer<typeof clientNotificationSchema>;
export const clientNotificationPageSchema = paginated(clientNotificationSchema);

// ---------- Offline yuklab olish (mobil) ----------

/**
 * `POST /downloads` (sarlavha `X-Device-Id` majburiy): litsenziya + bir martalik yuklab olish havolasi.
 * Fayl qurilmada AES-256-GCM bilan shifrlanib saqlanadi; `licenseExpiresAt` dan keyin onlayn tekshiruv kerak.
 */
export const clientDownloadRequestSchema = z.object({ trackId: z.string(), quality: z.enum(AUDIO_QUALITIES).optional() });
export const clientDownloadLicenseSchema = z.object({
  /** Litsenziya ID — `DELETE /downloads/:id`, `POST /downloads/:id/renew`, validate shu ID bilan. */
  id: z.string(),
  trackId: z.string(),
  status: z.enum(DOWNLOAD_STATUSES),
  quality: z.enum(AUDIO_QUALITIES),
  keyVersion: z.number().int(),
  licenseExpiresAt: z.string(),
  /** Faqat yaratish/yangilashda: qisqa muddatli havola (HLS manifest yoki progressiv fayl). */
  url: z.string().nullable().optional(),
  urlExpiresAt: z.string().nullable().optional(),
  /** HLS AES kalit ID'lari (`/media/keys/:id`). */
  keyIds: z.array(z.string()).default([]),
});
export type ClientDownloadLicense = z.infer<typeof clientDownloadLicenseSchema>;
/** `POST /downloads/validate` — qurilmadagi litsenziyalarni tekshirish (obuna holati, qurilma). */
export const clientDownloadValidateSchema = z.object({ ids: z.array(z.string()).min(1).max(1000) });
export const clientDownloadValidateResultSchema = z.object({
  valid: z.array(z.object({ id: z.string(), licenseExpiresAt: z.string() })),
  /** O'chirilishi kerak bo'lgan fayllar. */
  revoked: z.array(z.object({ id: z.string(), reason: z.string() })),
});
export type ClientDownloadValidateResult = z.infer<typeof clientDownloadValidateResultSchema>;

/**
 * Ro'yxat javoblari: API sahifalangan `{ items, nextCursor }` qaytaradi; eski/mock klientlar massiv. Ikkalasi ham
 * massivga aylantiriladi (birinchi sahifa).
 */
export const clientListOf = <T extends z.ZodTypeAny>(item: T) =>
  z.union([z.array(item), z.object({ items: z.array(item) }).transform((r) => r.items)]);

// ---------- Endpoint yo'llari (ikkala klient aynan shularni chaqiradi) ----------

const e = encodeURIComponent;

export const CLIENT_ENDPOINTS = {
  auth: {
    phoneRequest: '/auth/phone/request',
    phoneVerify: '/auth/phone/verify',
    emailRegister: '/auth/email/register',
    emailLogin: '/auth/email/login',
    emailVerify: '/auth/email/verify',
    emailResend: '/auth/email/verify/resend',
    emailChange: '/auth/email/change',
    emailChangeConfirm: '/auth/email/change/confirm',
    passwordForgot: '/auth/password/forgot',
    passwordReset: '/auth/password/reset',
    passwordChange: '/auth/password/change',
    google: '/auth/google',
    apple: '/auth/apple',
    telegram: '/auth/telegram',
    refresh: '/auth/refresh',
    logout: '/auth/logout',
    logoutAll: '/auth/logout/all',
    sessions: '/auth/sessions',
    session: (id: string) => `/auth/sessions/${e(id)}`,
    identities: '/auth/identities',
    stepUp: '/auth/step-up',
  },
  me: '/me',
  home: '/home',
  track: (id: string) => `/tracks/${e(id)}`,
  stream: (id: string) => `/tracks/${e(id)}/stream`,
  artist: (id: string) => `/artists/${e(id)}`,
  album: (id: string) => `/albums/${e(id)}`,
  playlist: (id: string) => `/playlists/${e(id)}`,
  playlistTracks: (id: string) => `/playlists/${e(id)}/tracks`,
  playlistTrack: (id: string, trackId: string) => `/playlists/${e(id)}/tracks/${e(trackId)}`,
  collection: (id: string) => `/collections/${e(id)}`,
  genres: '/genres',
  genre: (id: string) => `/genres/${e(id)}`,
  chart: (period: ClientChartPeriod) => `/charts/${e(period)}`,
  search: (q: string, limit = 20) => `/search?q=${e(q)}&limit=${limit}`,
  likedTracks: '/me/likes/tracks',
  likedTrack: (id: string) => `/me/likes/tracks/${e(id)}`,
  myPlaylists: '/me/playlists',
  followedArtists: '/me/following/artists',
  followedArtist: (id: string) => `/me/following/artists/${e(id)}`,
  savedAlbums: '/me/albums',
  savedAlbum: (id: string) => `/me/albums/${e(id)}`,
  history: '/me/history',
  plays: '/plays',
  notifications: '/me/notifications',
  notificationsRead: '/me/notifications/read',
  pushTokens: '/me/push-tokens',
  pushTokensUnregister: '/me/push-tokens/unregister',
  downloads: '/downloads',
  download: (licenseId: string) => `/downloads/${e(licenseId)}`,
  downloadRenew: (licenseId: string) => `/downloads/${e(licenseId)}/renew`,
  downloadsValidate: '/downloads/validate',
} as const;
