import { z } from 'zod';
import {
  AD_FORMATS,
  AD_PLACEMENTS,
  DATA_REQUEST_STATUSES,
  DATA_REQUEST_TYPES,
  DEVICE_PLATFORMS,
  DOWNLOAD_STATUSES,
  NOTIFICATION_CHANNELS,
  NOTIFICATION_TYPES,
  PLAYLIST_KINDS,
  PLAYLIST_VISIBILITIES,
  PUSH_PROVIDERS,
  REPORT_REASONS,
  SHARE_CHANNELS,
  SHARE_TARGET_TYPES,
} from '../domain-enums';
import { AUDIO_QUALITIES, LOCALES, PLAY_SOURCES } from '../enums';
import { albumSummarySchema, artistSummarySchema, paginated, trackSummarySchema } from '../schemas';

export { AUDIO_QUALITY_PREFERENCES, userPreferencesSchema, type UserPreferences } from '../schemas';

/**
 * Tinglovchi API kontraktlari (kutubxona, pleylistlar, tinglash, pleyer huquqlari, offline, reklama, izohlar,
 * ulashish, bildirishnomalar, profil/maxfiylik). API (`apps/api/src/{library,playlists,plays,player,ads,social,
 * notifications,privacy}`), web va mobil shu sxemalardan foydalanadi.
 *
 * Ro'yxatlar doim kursor bilan sahifalanadi: `{ items, nextCursor }` (`paginated`), `limit` ≤ 100.
 */

const uuid = z.string().uuid();
const iso = z.string().describe('ISO 8601 vaqt');

/** `?cursor=&limit=` — limit 1..100 (default 20). */
export const listQuerySchema = z.object({
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type ListQuery = z.infer<typeof listQuerySchema>;

// =====================================================================
// Kutubxona: layklar, obunalar, saqlangan albomlar
// =====================================================================

export const pagedTracksSchema = paginated(trackSummarySchema);
export const pagedAlbumsSchema = paginated(albumSummarySchema);
export const pagedArtistsSchema = paginated(artistSummarySchema);

/** PUT/DELETE layk/obuna javobi (idempotent). */
export const toggleResultSchema = z.object({
  /** Amal bajarilgandan keyingi holat. */
  active: z.boolean(),
  /** Obyektning yangilangan hisoblagichi (likeCount / followerCount). */
  count: z.number().int(),
});
export type ToggleResult = z.infer<typeof toggleResultSchema>;

/** `GET /me/likes/contains?trackIds=a,b` — har bir id uchun layk bormi. */
export const containsQuerySchema = z.object({
  ids: z
    .string()
    .transform((v) =>
      v
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    )
    .pipe(z.array(uuid).min(1).max(100)),
});
export const containsResultSchema = z.record(z.string(), z.boolean());

// =====================================================================
// Pleylistlar
// =====================================================================

export const playlistOwnerSchema = z.object({ id: uuid, displayName: z.string() });

export const playlistSummarySchema = z.object({
  id: uuid,
  title: z.string(),
  description: z.string().nullable(),
  coverUrl: z.string().url().nullable(),
  coverColor: z.string().nullable(),
  owner: playlistOwnerSchema.nullable(),
  kind: z.enum(PLAYLIST_KINDS),
  visibility: z.enum(PLAYLIST_VISIBILITIES),
  /** visibility === 'public' (web klient uchun qulaylik). */
  isPublic: z.boolean(),
  /** kind === 'editorial'. */
  editorial: z.boolean(),
  trackCount: z.number().int(),
  durationSec: z.number().int(),
  likeCount: z.number().int(),
  /** Faqat egasiga: havola orqali ulashish tokeni. */
  shareToken: z.string().nullable(),
  /** Joriy foydalanuvchi: egasimi, kutubxonasiga saqlaganmi. */
  isOwner: z.boolean(),
  followed: z.boolean(),
  updatedAt: iso,
});
export type PlaylistSummary = z.infer<typeof playlistSummarySchema>;

export const playlistItemSchema = z.object({
  /** playlist_tracks.id — bitta trek pleylistda ikki marta bo'lishi mumkin. */
  itemId: uuid,
  position: z.number().int(),
  addedAt: iso,
  track: trackSummarySchema,
  /** Trek endi mavjud emas yoki foydalanuvchi filtri bilan yashirilgan (ijro etib bo'lmaydi). */
  unavailable: z.boolean(),
});
export type PlaylistItem = z.infer<typeof playlistItemSchema>;

export const playlistDetailSchema = playlistSummarySchema.extend({
  items: z.array(playlistItemSchema),
  /** Web klient mosligi uchun: items[].track. */
  tracks: z.array(trackSummarySchema),
  totalDurationSec: z.number().int(),
  nextCursor: z.string().nullable(),
});
export type PlaylistDetail = z.infer<typeof playlistDetailSchema>;

export const pagedPlaylistsSchema = paginated(playlistSummarySchema);

const playlistTitle = z.string().trim().min(1).max(200);
const playlistDescription = z.string().trim().max(1000);

export const createPlaylistSchema = z.object({
  title: playlistTitle,
  description: playlistDescription.optional(),
  visibility: z.enum(PLAYLIST_VISIBILITIES).optional(),
  /** Web klient: `isPublic: true` → visibility public. `visibility` berilsa ustun. */
  isPublic: z.boolean().optional(),
  /** Darhol qo'shiladigan treklar (ixtiyoriy). */
  trackIds: z.array(uuid).max(100).optional(),
});
export type CreatePlaylist = z.infer<typeof createPlaylistSchema>;

export const updatePlaylistSchema = z
  .object({
    title: playlistTitle,
    description: playlistDescription.nullable(),
    visibility: z.enum(PLAYLIST_VISIBILITIES),
    isPublic: z.boolean(),
    coverColor: z.string().max(120).nullable(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'AT_LEAST_ONE_FIELD' });
export type UpdatePlaylist = z.infer<typeof updatePlaylistSchema>;

export const addPlaylistTracksSchema = z.object({
  trackIds: z.array(uuid).min(1).max(100),
  /** 0-asosli o'rin (berilmasa oxiriga). */
  position: z.number().int().min(0).optional(),
  /**
   * Dublikatlar: `skip` (default) — pleylistda bor treklar qo'shilmaydi; `allow` — qo'shiladi;
   * `error` — bitta ham dublikat bo'lsa 409 `PLAYLIST_DUPLICATE_TRACKS` (details.trackIds).
   */
  onDuplicate: z.enum(['skip', 'allow', 'error']).default('skip'),
});
export type AddPlaylistTracks = z.infer<typeof addPlaylistTracksSchema>;

export const addPlaylistTracksResultSchema = z.object({
  added: z.array(z.object({ itemId: uuid, trackId: uuid, position: z.number().int() })),
  skippedDuplicates: z.array(uuid),
  trackCount: z.number().int(),
});
export type AddPlaylistTracksResult = z.infer<typeof addPlaylistTracksResultSchema>;

/** To'liq qayta tartiblash: pleylistdagi barcha `itemIds` (yoki `trackIds`, dublikatsiz pleylist uchun) yangi tartibda. */
export const reorderPlaylistSchema = z
  .object({
    itemIds: z.array(uuid).max(10_000).optional(),
    trackIds: z.array(uuid).max(10_000).optional(),
  })
  .refine((v) => Boolean(v.itemIds) !== Boolean(v.trackIds), {
    message: 'itemIds yoki trackIds (faqat bittasi) kerak',
  });
export type ReorderPlaylist = z.infer<typeof reorderPlaylistSchema>;

/** Bitta elementni ko'chirish (lexorank: faqat bitta qator yangilanadi). */
export const movePlaylistItemSchema = z.object({ itemId: uuid, position: z.number().int().min(0) });
export type MovePlaylistItem = z.infer<typeof movePlaylistItemSchema>;

export const removePlaylistItemsSchema = z.object({ itemIds: z.array(uuid).min(1).max(500) });

/** Muqova: avval `POST /media/uploads` (usage `playlist_cover`) + `/complete`, keyin shu assetId. */
export const setCoverSchema = z.object({ assetId: uuid });
export type SetCover = z.infer<typeof setCoverSchema>;

export const playlistViewQuerySchema = listQuerySchema.extend({
  limit: z.coerce.number().int().min(1).max(500).default(100),
  /** unlisted/private pleylistni havola orqali ochish. */
  token: z.string().max(64).optional(),
});

// =====================================================================
// Tinglash hodisalari (play_events)
// =====================================================================

export const playEventInputSchema = z
  .object({
    /** Idempotentlik kaliti (klient yaratadi, qayta yuborishda o'zgarmaydi). Berilmasa server yaratadi (idempotent emas). */
    clientEventId: uuid.optional(),
    trackId: uuid,
    /** Tinglash boshlangan vaqt. Berilmasa — server vaqti. Oyna: −14 kun … +5 daqiqa. */
    occurredAt: z.string().datetime({ offset: true }).optional(),
    durationListenedMs: z
      .number()
      .int()
      .min(0)
      .max(24 * 3600_000)
      .optional(),
    /** Web klient mosligi: soniyada (durationListenedMs berilmasa). */
    listenedSec: z
      .number()
      .int()
      .min(0)
      .max(24 * 3600)
      .optional(),
    source: z.enum(PLAY_SOURCES).default('other'),
    contextType: z
      .enum(['album', 'playlist', 'artist', 'radio', 'chart', 'search', 'queue', 'other'])
      .optional(),
    contextId: uuid.optional(),
    skipped: z.boolean().default(false),
    quality: z.enum(AUDIO_QUALITIES).optional(),
    isOffline: z.boolean().default(false),
    platform: z.enum(DEVICE_PLATFORMS).optional(),
    appVersion: z.string().max(40).optional(),
  })
  .refine((v) => v.durationListenedMs !== undefined || v.listenedSec !== undefined, {
    message: 'durationListenedMs yoki listenedSec kerak',
  });
export type PlayEventInput = z.infer<typeof playEventInputSchema>;

/** `POST /plays`: bitta hodisa yoki `{ events: [...] }` (offline sinxronlash, ≤ 200). */
export const playBatchSchema = z.union([
  z.object({ events: z.array(playEventInputSchema).min(1).max(200) }),
  playEventInputSchema,
]);
export type PlayBatch = z.infer<typeof playBatchSchema>;

export const playIngestResultSchema = z.object({
  accepted: z.number().int(),
  duplicates: z.number().int(),
  counted: z.number().int(),
  rejected: z.array(
    z.object({ index: z.number().int(), clientEventId: z.string().nullable(), code: z.string() }),
  ),
});
export type PlayIngestResult = z.infer<typeof playIngestResultSchema>;

export const historyItemSchema = z.object({ playedAt: iso, track: trackSummarySchema });
export type HistoryItem = z.infer<typeof historyItemSchema>;
export const pagedHistorySchema = paginated(historyItemSchema);

// =====================================================================
// Pleyer: stream huquqi, skip limiti, offline litsenziya
// =====================================================================

export const streamQuerySchema = z.object({
  quality: z.enum(AUDIO_QUALITIES).optional(),
  /** `1` — foydalanuvchi oldingi trekni o'tkazib yubordi (skip limiti hisoblanadi). */
  skip: z
    .enum(['0', '1', 'true', 'false'])
    .optional()
    .transform((v) => v === '1' || v === 'true'),
});

export const streamGrantSchema = z.object({
  url: z.string().url(),
  type: z.literal('hls'),
  quality: z.enum(AUDIO_QUALITIES),
  expiresAt: iso,
  trackId: uuid,
  /** Bepul foydalanuvchi: shu soatda qolgan skiplar (null — cheksiz). */
  skipsRemaining: z.number().int().nullable(),
  /** Reklama navbati keldi: klient `GET /ads/next?placement=audio_skip` chaqirsin. */
  adDue: z.boolean(),
  /**
   * Ovoz balandligini normallashtirish (EBU R128): `loudness_target_lufs` ga yetkazish uchun tavsiya etilgan kuchaytirish (dB),
   * true peak −1 dBTP dan oshmaydigan qilib cheklangan. null — o'lchanmagan.
   */
  gainDb: z.number().nullable().optional(),
  /**
   * Oqim himoyasi (presale): AES-128 kalit so'roviga `x-zn-key-token` sarlavhasida yuboriladigan qisqa muddatli token
   * (foydalanuvchi + sessiya + trekka bog'langan). Bo'lmasa — kalit faqat sessiya bilan beriladi.
   */
  keyToken: z.object({ token: z.string(), expiresAt: iso }).optional(),
});
export type StreamGrant = z.infer<typeof streamGrantSchema>;

export const playerEntitlementsSchema = z.object({
  premium: z.boolean(),
  allFreeMode: z.boolean(),
  maxQuality: z.enum(AUDIO_QUALITIES),
  skipLimitPerHour: z.number().int().nullable(),
  skipsRemaining: z.number().int().nullable(),
  adsEnabled: z.boolean(),
  /**
   * Audio reklama chastotasi (`ad_frequency_tracks` sozlamasi): necha trekdan keyin. null — reklama yo'q (premium,
   * bepul rejim yoki `ads_enabled=false`). Navbatni oldindan yuklaydigan klientlar (mobil) shu bilan hisoblaydi;
   * server baribir `GET /ads/next` da o'z hisobini tekshiradi.
   */
  adFrequencyTracks: z.number().int().positive().nullable().optional(),
  offline: z.object({
    allowed: z.boolean(),
    maxDevices: z.number().int(),
    licenseDays: z.number().int(),
  }),
  hideExplicit: z.boolean(),
  /** Oqim ("Mening to'lqinim"): boshlash va sozlash/yoqmadi huquqi (`oqim_access` + Premium). */
  oqimCanPlay: z.boolean(),
  oqimCanTune: z.boolean(),
  /** Bepul tarif: to'plamlarda faqat aralash ijro, "bittasini takrorlash" yo'q (`free_shuffle_only`). */
  shuffleOnly: z.boolean().optional(),
  /** Xush kelibsiz Premium sinovi tugash vaqti (faol bo'lsa), aks holda null. */
  trialEndsAt: iso.nullable().optional(),
});
export type PlayerEntitlements = z.infer<typeof playerEntitlementsSchema>;

/** `POST /downloads` — `X-Device-Id` sarlavhasi majburiy (litsenziya shu qurilmaga bog'lanadi). */
export const createDownloadSchema = z.object({
  trackId: uuid,
  quality: z.enum(AUDIO_QUALITIES).optional(),
});
export type CreateDownload = z.infer<typeof createDownloadSchema>;

export const downloadLicenseSchema = z.object({
  id: uuid,
  trackId: uuid,
  deviceId: uuid,
  status: z.enum(DOWNLOAD_STATUSES),
  quality: z.enum(AUDIO_QUALITIES),
  keyVersion: z.number().int(),
  licenseExpiresAt: iso,
  lastValidatedAt: iso.nullable(),
  /** Faqat yaratish/yangilashda: HLS manifest havolasi (qisqa muddatli) va AES kalit ID'lari (`/media/keys/:id`). */
  url: z.string().url().nullable(),
  urlExpiresAt: iso.nullable(),
  keyIds: z.array(uuid),
  track: trackSummarySchema.nullable(),
});
export type DownloadLicense = z.infer<typeof downloadLicenseSchema>;
export const pagedDownloadsSchema = paginated(downloadLicenseSchema);

export const validateDownloadsSchema = z.object({ ids: z.array(uuid).min(1).max(1000) });
export const validateDownloadsResultSchema = z.object({
  valid: z.array(z.object({ id: uuid, licenseExpiresAt: iso })),
  /** O'chirilishi kerak bo'lgan fayllar (premium tugagan, bekor qilingan, boshqa qurilma, trek olib tashlangan). */
  revoked: z.array(z.object({ id: uuid, reason: z.string() })),
});

// =====================================================================
// Reklama
// =====================================================================

/** Klient joylashuvlari → `AdPlacement`: banner → home_banner/sidebar_banner, audio_skip → on_skip/between_tracks, player_cover. */
export const AD_CLIENT_PLACEMENTS = ['banner', 'audio_skip', 'player_cover'] as const;
export type AdClientPlacement = (typeof AD_CLIENT_PLACEMENTS)[number];
export const adNextQuerySchema = z.object({ placement: z.enum(AD_CLIENT_PLACEMENTS) });

export const servedAdSchema = z.object({
  /** Ko'rsatish tokeni: impression/click shu bilan yuboriladi (bir martalik, 1 soat). */
  token: z.string(),
  creativeId: uuid,
  campaignId: uuid,
  format: z.enum(AD_FORMATS),
  placement: z.enum(AD_PLACEMENTS),
  title: z.string().nullable(),
  body: z.string().nullable(),
  clickUrl: z.string().nullable(),
  mediaUrl: z.string().url().nullable(),
  durationMs: z.number().int().nullable(),
  skippableAfterMs: z.number().int().nullable(),
});
export type ServedAd = z.infer<typeof servedAdSchema>;

export const adNextResultSchema = z.object({
  ad: servedAdSchema.nullable(),
  /** ad null bo'lsa sabab: premium | ads_disabled | frequency | no_fill. */
  reason: z.enum(['premium', 'ads_disabled', 'frequency', 'no_fill']).nullable(),
});
export type AdNextResult = z.infer<typeof adNextResultSchema>;

export const adImpressionSchema = z.object({
  token: z.string().min(10).max(100),
  viewedMs: z.number().int().min(0).max(3600_000).optional(),
  completed: z.boolean().default(false),
  skipped: z.boolean().default(false),
});
export const adClickSchema = z.object({ token: z.string().min(10).max(100) });
export const adTrackResultSchema = z.object({
  recorded: z.boolean(),
  clickUrl: z.string().nullable().optional(),
});

// =====================================================================
// Izohlar
// =====================================================================

export const commentSchema = z.object({
  id: uuid,
  body: z.string(),
  timestampMs: z.number().int().nullable(),
  parentId: uuid.nullable(),
  rootId: uuid.nullable(),
  user: z.object({ id: uuid, displayName: z.string(), avatarUrl: z.string().url().nullable() }),
  /** Artist nomidan javob (artist kabineti a'zosi yozgan). */
  isArtistReply: z.boolean(),
  artist: artistSummarySchema.nullable(),
  likeCount: z.number().int(),
  replyCount: z.number().int(),
  liked: z.boolean(),
  isOwn: z.boolean(),
  isPinned: z.boolean(),
  /** published | pending (moderatsiyada — faqat muallifga ko'rinadi). */
  status: z.enum(['published', 'pending']),
  createdAt: iso,
  editedAt: iso.nullable(),
});
export type CommentView = z.infer<typeof commentSchema>;
export const pagedCommentsSchema = paginated(commentSchema);

export const createCommentSchema = z.object({
  body: z.string().trim().min(1).max(2000),
  parentId: uuid.optional(),
  timestampMs: z
    .number()
    .int()
    .min(0)
    .max(24 * 3600_000)
    .optional(),
  /** Artist nomidan yozish (foydalanuvchi shu artist kabineti a'zosi va artist trekda ishtirok etgan bo'lishi kerak). */
  asArtistId: uuid.optional(),
});
export type CreateComment = z.infer<typeof createCommentSchema>;

export const reportSchema = z.object({
  reason: z.enum(REPORT_REASONS),
  details: z.string().trim().max(2000).optional(),
});
export type ReportInput = z.infer<typeof reportSchema>;

// =====================================================================
// Ulashish
// =====================================================================

export const SHAREABLE_TYPES = [
  'track',
  'album',
  'playlist',
  'artist',
] as const satisfies readonly (typeof SHARE_TARGET_TYPES)[number][];
export type ShareableType = (typeof SHAREABLE_TYPES)[number];

/** Web (`zornavo.com`) OG teglar uchun ommaviy metama'lumot. */
export const shareMetaSchema = z.object({
  type: z.enum(SHAREABLE_TYPES),
  id: uuid,
  title: z.string(),
  /** Ikkinchi qator: artist(lar), egasi yoki tur. */
  subtitle: z.string().nullable(),
  description: z.string().nullable(),
  imageUrl: z.string().url().nullable(),
  /** Kanonik web havola (`/track/<id>` ...). */
  url: z.string().url(),
  explicit: z.boolean(),
  durationSec: z.number().int().nullable(),
  /** OG `music:*` teglari uchun. */
  artists: z.array(artistSummarySchema),
});
export type ShareMeta = z.infer<typeof shareMetaSchema>;

export const createShareSchema = z.object({
  targetType: z.enum(SHAREABLE_TYPES),
  targetId: uuid,
  channel: z.enum(SHARE_CHANNELS).default('copy_link'),
});
export type CreateShare = z.infer<typeof createShareSchema>;

export const shareLinkSchema = z.object({
  shortCode: z.string(),
  url: z.string().url(),
  meta: shareMetaSchema,
});
export type ShareLink = z.infer<typeof shareLinkSchema>;

export const shortLinkResolveSchema = z.object({
  targetType: z.enum(SHAREABLE_TYPES),
  targetId: uuid,
  path: z.string(),
  url: z.string().url(),
});

// =====================================================================
// Bildirishnomalar
// =====================================================================

export const notificationSchema = z.object({
  id: uuid,
  type: z.enum(NOTIFICATION_TYPES),
  /** i18n kaliti (klient tarjima qiladi). */
  titleKey: z.string(),
  params: z.record(z.string(), z.unknown()).nullable(),
  data: z.record(z.string(), z.unknown()).nullable(),
  imageUrl: z.string().nullable(),
  read: z.boolean(),
  readAt: iso.nullable(),
  createdAt: iso,
});
export type NotificationView = z.infer<typeof notificationSchema>;
export const pagedNotificationsSchema = paginated(notificationSchema);
export const notificationListQuerySchema = listQuerySchema.extend({
  unreadOnly: z
    .enum(['0', '1', 'true', 'false'])
    .optional()
    .transform((v) => v === '1' || v === 'true'),
});
export const unreadCountSchema = z.object({ unread: z.number().int() });
export const markReadSchema = z
  .object({ ids: z.array(uuid).min(1).max(200) })
  .or(z.object({ all: z.literal(true) }));
export type MarkRead = z.infer<typeof markReadSchema>;

/** Foydalanuvchi o'zgartira oladigan kanallar (ilova ichidagi inbox doim yoziladi). `system` turi o'chirilmaydi. */
export const USER_NOTIFICATION_CHANNELS = [
  'push',
  'email',
  'telegram',
] as const satisfies readonly (typeof NOTIFICATION_CHANNELS)[number][];
/**
 * Sozlama yozuvi bo'lmaganda kanal yoqilganmi. Marketing — faqat rozilik bilan. Telegram'da mayda ijtimoiy xabarlar
 * (layk, yangi obunachi) sukut bo'yicha o'chiq: ko'p xabar odamni botni bloklashga undaydi.
 */
export const notificationDefaultEnabled = (
  type: (typeof NOTIFICATION_TYPES)[number],
  channel: (typeof USER_NOTIFICATION_CHANNELS)[number],
): boolean =>
  type !== 'marketing' &&
  !(channel === 'telegram' && (type === 'comment_like' || type === 'new_follower')) &&
  !(channel === 'email' && type === 'artist_weekly');
export const notificationPreferenceSchema = z.object({
  type: z.enum(NOTIFICATION_TYPES),
  channel: z.enum(USER_NOTIFICATION_CHANNELS),
  enabled: z.boolean(),
});
export const notificationPreferencesSchema = z.object({
  items: z.array(notificationPreferenceSchema),
});
export const updateNotificationPreferencesSchema = z.object({
  items: z.array(notificationPreferenceSchema).min(1).max(100),
});
export type NotificationPreferenceItem = z.infer<typeof notificationPreferenceSchema>;

export const registerPushTokenSchema = z.object({
  provider: z.enum(PUSH_PROVIDERS),
  token: z.string().min(10).max(512),
  locale: z.enum(LOCALES).optional(),
});
export type RegisterPushToken = z.infer<typeof registerPushTokenSchema>;
export const unregisterPushTokenSchema = z.object({ token: z.string().min(10).max(512) });

// =====================================================================
// BullMQ navbatlari (API → worker). Worker shu sxemalar bilan parse qiladi.
// =====================================================================

export const LISTENER_QUEUES = { notifications: 'notifications', privacy: 'privacy' } as const;

/**
 * `notifications` navbati. Job nomi: `deliver`. jobId = `notif-<notificationId>` (takroriy enqueue dublikat yaratmaydi).
 * Inbox yozuvi (`notifications` jadvali) API tomonidan ALLAQACHON yaratilgan; worker foydalanuvchi sozlamalari
 * (`notification_preferences`, default — yoqilgan, `marketing` — o'chirilgan) va faol `push_tokens` bo'yicha
 * push/email yuboradi, har kanal uchun `notification_deliveries` yozadi, yaroqsiz tokenni `revokedAt` bilan belgilaydi.
 */
export const notificationJobSchema = z.object({
  version: z.literal(1),
  notificationId: uuid,
  userId: uuid,
  type: z.enum(NOTIFICATION_TYPES),
  titleKey: z.string(),
  /** Matn kaliti (`<titleKey>.body` odatda) — worker foydalanuvchi tilida tarjima qiladi. */
  bodyKey: z.string().nullable(),
  params: z.record(z.string(), z.unknown()).nullable(),
  data: z.record(z.string(), z.unknown()).nullable(),
  imageUrl: z.string().nullable(),
  /** Qaysi kanallarga urinish (in_app allaqachon yozilgan). */
  channels: z.array(z.enum(NOTIFICATION_CHANNELS)),
  createdAt: iso,
});
export type NotificationJob = z.infer<typeof notificationJobSchema>;
export const NOTIFICATION_JOB_NAME = 'deliver';

/**
 * `privacy` navbati. Job nomi: `export` yoki `delete`. jobId = `privacy-<requestId>`.
 * - export: worker foydalanuvchi ma'lumotlarini (profil, layklar, pleylistlar, tarix, to'lovlar) JSON/ZIP qilib maxfiy
 *   bucket'ga yozadi, `data_requests.result_asset_id`/`status=completed`/`expires_at` ni yangilaydi va
 *   `system` bildirishnomasini yaratadi.
 * - delete: `notBefore` dan keyin (BullMQ delay) ishlaydi; so'rov hali `pending` bo'lsa (bekor qilinmagan)
 *   `UsersService.anonymize` mantiqini bajaradi va `status=completed` qiladi.
 */
export const privacyJobSchema = z.object({
  version: z.literal(1),
  requestId: uuid,
  userId: uuid,
  type: z.enum(DATA_REQUEST_TYPES),
  notBefore: iso,
  requestedAt: iso,
});
export type PrivacyJob = z.infer<typeof privacyJobSchema>;

// =====================================================================
// Profil va maxfiylik
// =====================================================================

export const setAvatarSchema = z.object({ assetId: uuid });

export const dataRequestSchema = z.object({
  id: uuid,
  type: z.enum(DATA_REQUEST_TYPES),
  status: z.enum(DATA_REQUEST_STATUSES),
  createdAt: iso,
  processedAt: iso.nullable(),
  /** delete: shu vaqtgacha bekor qilish mumkin. export: natija havolasi amal qilish muddati. */
  scheduledFor: iso.nullable(),
  expiresAt: iso.nullable(),
  /** export: natija fayli tayyor va muddati o'tmagan — `GET /me/data-requests/:id/download`. */
  downloadReady: z.boolean().optional(),
});
export type DataRequestView = z.infer<typeof dataRequestSchema>;
export const dataRequestListSchema = z.object({ items: z.array(dataRequestSchema) });
export const accountDeletionSchema = z
  .object({ reason: z.string().trim().max(1000).optional() })
  .default({});

// =====================================================================
// Kutubxona umumiy ko'rinishi
// =====================================================================

export const librarySummarySchema = z.object({
  counts: z.object({
    likedTracks: z.number().int(),
    savedAlbums: z.number().int(),
    followedArtists: z.number().int(),
    followedPlaylists: z.number().int(),
    playlists: z.number().int(),
    downloads: z.number().int(),
  }),
  recentlyPlayed: z.array(historyItemSchema),
  playlists: z.array(playlistSummarySchema),
});
export type LibrarySummary = z.infer<typeof librarySummarySchema>;
