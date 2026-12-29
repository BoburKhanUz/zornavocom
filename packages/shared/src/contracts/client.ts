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
import {
  CHART_PERIODS,
  DOWNLOAD_STATUSES,
  HOME_SECTION_TYPES,
  NOTIFICATION_TYPES,
  PUSH_PROVIDERS,
} from '../domain-enums';
import { albumSummarySchema, artistSummarySchema, paginated, trackSummarySchema } from '../schemas';
import { authResultSchema } from '../api-schemas';
import { videoSummarySchema } from './media-extras';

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
  /** public | unlisted | private (API beradi; eski mocklarda bo'lmasligi mumkin). */
  visibility: z.enum(['public', 'unlisted', 'private']).optional(),
  /** API `/playlists/*` qaytaradi (to'plamlarda yo'q): joriy foydalanuvchi egasimi, obuna bo'lganmi. */
  isOwner: z.boolean().optional(),
  followed: z.boolean().optional(),
  /** Faqat egasiga: havola orqali ulashish tokeni (`/playlist/shared/:token`). */
  shareToken: z.string().nullable().optional(),
});
export type ClientPlaylistSummary = z.infer<typeof clientPlaylistSummarySchema>;

/** `timeMs: null` — sinxronlanmagan qator. `plain` — sinxron bo'lmagan matn (bo'lsa). */
export const clientLyricsLineSchema = z.object({
  timeMs: z.number().int().nonnegative().nullable(),
  text: z.string(),
});
export const clientLyricsSchema = z.object({
  synced: z.boolean(),
  lines: z.array(clientLyricsLineSchema),
  plain: z.string().nullable().optional(),
});
export type ClientLyrics = z.infer<typeof clientLyricsSchema>;
export type ClientLyricsLine = z.infer<typeof clientLyricsLineSchema>;

export const CLIENT_CREDIT_ROLES = ['performer', 'lyrics', 'music', 'producer'] as const;
type ClientCreditRole = (typeof CLIENT_CREDIT_ROLES)[number];
/** API (`CreditRole`) → klient nomi; qolgan rollar ijrochilar qatorida ko'rsatiladi. */
const CREDIT_ROLE: Record<string, ClientCreditRole> = {
  composer: 'music',
  lyricist: 'lyrics',
  music: 'music',
  lyrics: 'lyrics',
  producer: 'producer',
};

/** API (`artistDetailSchema`) `followerCount` qaytaradi — klient nomi `followers`. */
const withFollowers = (v: unknown) =>
  v && typeof v === 'object' && !('followers' in v) && 'followerCount' in v
    ? {
        ...(v as Record<string, unknown>),
        followers: (v as { followerCount: unknown }).followerCount,
      }
    : v;
/** API (`albumDetailSchema`) `durationSec` qaytaradi — klient nomi `totalDurationSec`. */
const withTotalDuration = (v: unknown) =>
  v && typeof v === 'object' && !('totalDurationSec' in v) && 'durationSec' in v
    ? {
        ...(v as Record<string, unknown>),
        totalDurationSec: (v as { durationSec: unknown }).durationSec,
      }
    : v;

const clientArtistDetailObject = artistSummarySchema.extend({
  bio: z.string().nullable(),
  followers: z.number().int(),
  monthlyListeners: z.number().int(),
  following: z.boolean().optional(),
  topTracks: z.array(trackSummarySchema),
  albums: z.array(albumSummarySchema),
  /** API'da alohida: `GET /artists/:id/related` (klient qo'shib qo'yadi). */
  related: z.array(artistSummarySchema).default([]),
});
export const clientArtistDetailSchema = z.preprocess(withFollowers, clientArtistDetailObject);
export type ClientArtistDetail = z.infer<typeof clientArtistDetailSchema>;

export const clientAlbumDetailSchema = z.preprocess(
  withTotalDuration,
  albumSummarySchema.extend({
    tracks: z.array(trackSummarySchema),
    totalDurationSec: z.number().int(),
    label: z.string().nullable().default(null),
    genre: clientGenreSchema.nullable().catch(null).default(null),
    moreByArtist: z.array(albumSummarySchema).default([]),
    saved: z.boolean().optional(),
  }),
);
export type ClientAlbumDetail = z.infer<typeof clientAlbumDetailSchema>;

/** Katalog janri ranglarsiz kelishi mumkin — brend neytral gradienti bilan to'ldiriladi. */
const clientGenreLooseSchema = clientGenreSchema.extend({
  colors: z.tuple([z.string(), z.string()]).default(['#3f3f46', '#18181b']),
});

export const clientTrackDetailSchema = trackSummarySchema.extend({
  genre: clientGenreLooseSchema.nullable().default(null),
  releaseDate: z.string().nullable().default(null),
  likeCount: z.number().int().default(0),
  /** API'da alohida: `GET /tracks/:id/lyrics` (klient qo'shib qo'yadi). */
  lyrics: clientLyricsSchema.nullable().default(null),
  /** Noma'lum rollar (`featured`, `remixer` …) `performer` sifatida ko'rsatiladi. */
  credits: z
    .array(z.object({ role: z.string(), name: z.string() }))
    .default([])
    .transform((rows) =>
      rows.map((r) => ({
        name: r.name,
        role: CREDIT_ROLE[r.role] ?? ('performer' as ClientCreditRole),
      })),
    ),
  moreByArtist: z.array(trackSummarySchema).default([]),
});
export type ClientTrackDetail = z.infer<typeof clientTrackDetailSchema>;

export const clientPlaylistDetailSchema = clientPlaylistSummarySchema.extend({
  tracks: z.array(trackSummarySchema),
  totalDurationSec: z.number().int(),
});
export type ClientPlaylistDetail = z.infer<typeof clientPlaylistDetailSchema>;

export const clientHomeBannerSchema = z.object({
  id: z.string(),
  title: z.string(),
  subtitle: z.string().nullable(),
  imageUrl: z.string().nullable(),
  target: z
    .object({ type: z.enum(['track', 'album', 'video', 'playlist', 'artist']), id: z.string() })
    .nullable(),
});
export type ClientHomeBanner = z.infer<typeof clientHomeBannerSchema>;

export const clientHomeBlockSchema = z.object({
  type: z.enum(HOME_SECTION_TYPES),
  sectionId: z.string().nullable(),
  title: z.string().nullable(),
});
export type ClientHomeBlock = z.infer<typeof clientHomeBlockSchema>;

export const clientHomeItemSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('track'), track: trackSummarySchema }),
  z.object({ kind: z.literal('album'), album: albumSummarySchema }),
  z.object({ kind: z.literal('artist'), artist: artistSummarySchema }),
  z.object({ kind: z.literal('playlist'), playlist: clientPlaylistSummarySchema }),
  z.object({ kind: z.literal('genre'), genre: clientGenreSchema }),
  z.object({ kind: z.literal('mood'), mood: clientGenreSchema }),
  z.object({ kind: z.literal('banner'), banner: clientHomeBannerSchema }),
  z.object({ kind: z.literal('video'), video: videoSummarySchema }),
  z.object({
    kind: z.literal('chart'),
    chart: z.object({ title: z.string(), top: z.array(trackSummarySchema) }),
  }),
]);
export type ClientHomeItem = z.infer<typeof clientHomeItemSchema>;

const clientHomeSectionSchema = z.object({
  id: z.string(),
  items: z.array(clientHomeItemSchema),
});

const clientHomeFeedShape = z.object({
  premiere: z
    .object({ album: albumSummarySchema, tagline: z.string(), description: z.string() })
    .nullable(),
  trending: z.array(trackSummarySchema),
  newReleases: z.array(albumSummarySchema),
  collections: z.array(clientPlaylistSummarySchema),
  popularArtists: z.array(artistSummarySchema),
  genres: z.array(clientGenreSchema).default([]),
  /** Admin bannerlari (eski API'da yo'q). */
  banners: z.array(clientHomeBannerSchema).catch([]).default([]),
  /** Admin sozlagan tartib; `null` — odatiy ko'rinish. Buzilgan bo'lsa ham bosh sahifa odatiy holda ochiladi. */
  blocks: z.array(clientHomeBlockSchema).nullable().catch(null).default(null),
  sections: z.array(clientHomeSectionSchema).catch([]).default([]),
});
/** Tartib sozlanmagan bo'lsa `sections` yuqori maydonlarning nusxasi — sahifani og'irlashtirmasin deb tashlanadi. */
export const clientHomeFeedSchema = clientHomeFeedShape.transform((f) =>
  f.blocks ? f : { ...f, sections: [] },
);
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
    .array(
      z.object({
        rank: z.number().int(),
        previousRank: z.number().int().nullable(),
        track: trackSummarySchema.optional(),
      }),
    )
    .transform((rows) =>
      rows.flatMap((r) =>
        r.track ? [{ rank: r.rank, previousRank: r.previousRank, track: r.track }] : [],
      ),
    ),
});
export type ClientChart = z.infer<typeof clientChartSchema>;

export const clientSearchResultSchema = z.object({
  tracks: z.array(trackSummarySchema),
  artists: z.array(artistSummarySchema),
  albums: z.array(albumSummarySchema),
  playlists: z.array(clientPlaylistSummarySchema).default([]),
  /** Klip/videolar (W34, `GET /search` → `videos`); eski javoblarda yo'q — bo'sh. */
  videos: z.array(videoSummarySchema).default([]),
});
export type ClientSearchResult = z.infer<typeof clientSearchResultSchema>;

/** `GET /tracks/:id/stream` — qisqa muddatli imzolangan havola (HLS yoki progressive). */
export const clientStreamInfoSchema = z.object({
  url: z.string(),
  type: z.enum(['hls', 'progressive']),
  quality: z.enum(AUDIO_QUALITIES),
  expiresAt: z.string().nullable(),
  /** Loudness normallashtirish uchun tavsiya etilgan kuchaytirish (dB); null/yo'q — o'lchanmagan. */
  gainDb: z.number().nullable().optional(),
  /** Reklama navbati keldi (server `ad_frequency_tracks` bo'yicha hisoblaydi): klient avval audio reklama qo'yadi. */
  adDue: z.boolean().optional(),
  /**
   * Mobil ilovaga har doim; saytga — erta tinglash (premyeradan oldin) yoki `stream_key_token_mode = all`: AES kalit so'roviga `x-zn-key-token`
   * sarlavhasida yuboriladigan qisqa muddatli token (foydalanuvchi + sessiya + qurilma + trek). docs/PRESALE.md.
   */
  keyToken: z.object({ token: z.string(), expiresAt: z.string() }).optional(),
});
export type ClientStreamInfo = z.infer<typeof clientStreamInfoSchema>;

// ---------- Kutubxona ----------

export const clientHistoryItemSchema = z.object({
  playedAt: z.string(),
  track: trackSummarySchema,
});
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
export const clientPlaylistTracksSchema = z.object({
  trackIds: z.array(z.string()).min(1).max(500),
});

// ---------- Auth (web cookie rejimi) ----------

/** Web: tokenlar httpOnly cookie'da, javobdan faqat foydalanuvchi va belgilar olinadi. */
export const clientAuthSessionSchema = authResultSchema
  .pick({ user: true, isNewUser: true, mfaRequired: true })
  .partial({ mfaRequired: true });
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
export const clientDownloadRequestSchema = z.object({
  trackId: z.string(),
  quality: z.enum(AUDIO_QUALITIES).optional(),
});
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
/** `GET /artists/:id/related` javobi. */
export const clientRelatedArtistsSchema = z.object({ artists: z.array(artistSummarySchema) });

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
    stepUpSms: '/auth/step-up/sms',
    identity: (id: string) => `/auth/identities/${e(id)}`,
    linkPhoneRequest: '/auth/link/phone/request',
    linkPhoneVerify: '/auth/link/phone/verify',
    linkEmail: '/auth/link/email',
    linkGoogle: '/auth/link/google',
    linkApple: '/auth/link/apple',
    linkTelegram: '/auth/link/telegram',
    mfaVerify: '/auth/mfa/verify',
  },
  me: '/me',
  home: '/home',
  track: (id: string) => `/tracks/${e(id)}`,
  trackLyrics: (id: string) => `/tracks/${e(id)}/lyrics`,
  stream: (id: string) => `/tracks/${e(id)}/stream`,
  artist: (id: string) => `/artists/${e(id)}`,
  artistRelated: (id: string) => `/artists/${e(id)}/related`,
  album: (id: string) => `/albums/${e(id)}`,
  playlist: (id: string) => `/playlists/${e(id)}`,
  playlistTracks: (id: string) => `/playlists/${e(id)}/tracks`,
  playlistTrack: (id: string, trackId: string) => `/playlists/${e(id)}/tracks/${e(trackId)}`,
  playerEntitlements: '/player/entitlements',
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
