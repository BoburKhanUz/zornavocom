/**
 * Klip/videolar va ringtonlar: tinglovchi (web, mobil) va studio (artist/leybl kabineti) API kontraktlari.
 * Admin tomoni (`/admin/catalog/videos|ringtones`, moderatsiya `targetType=video|ringtone`) — `admin-content.ts`.
 *
 * Holatlar: studio yaratgan video/rington `draft` → moderatsiyaga yuborilganda `in_review` → moderator
 * tasdiqlasa `published` (yoki `scheduled`), rad etsa `rejected`. Tinglovchi faqat `published` ni ko'radi.
 */
import { z } from 'zod';
import { CONTENT_STATUSES } from '../enums';
import { VIDEO_SOURCES, VIDEO_TYPES } from '../domain-enums';
import { artistSummarySchema, trackSummarySchema } from '../schemas';
import { parseYoutubeId } from './admin-content';
import { videoAdSchema } from './video-ads';

const uuid = z.string().uuid();
const e = encodeURIComponent;

// =====================================================================
// Tinglovchi: videolar
// =====================================================================

export const videoSummarySchema = z.object({
  id: uuid,
  slug: z.string(),
  title: z.string(),
  type: z.enum(VIDEO_TYPES),
  source: z.enum(VIDEO_SOURCES),
  /** 16:9 muqova kadri (yuklangan, avtomatik kadr yoki YouTube muqovasi). */
  thumbnailUrl: z.string().url().nullable(),
  durationSec: z.number().int().nullable(),
  explicit: z.boolean(),
  viewCount: z.number().int().nonnegative(),
  publishedAt: z.string().nullable(),
  artists: z.array(artistSummarySchema),
  trackId: uuid.nullable(),
  albumId: uuid.nullable(),
});
export type VideoSummary = z.infer<typeof videoSummarySchema>;

export const videoDetailSchema = videoSummarySchema.extend({
  description: z.string().nullable(),
  likeCount: z.number().int().nonnegative(),
  track: trackSummarySchema.nullable(),
  /** Shu artistning boshqa videolari. */
  more: z.array(videoSummarySchema),
});
export type VideoDetail = z.infer<typeof videoDetailSchema>;

/**
 * Ijro: yuklangan video — imzolangan HLS master playlist (360/480/720/1080p), YouTube — embed.
 * `adFree=false` — bepul foydalanuvchi; `ad` berilgan bo'lsa klient avval shu pre-roll reklamani ko'rsatadi.
 */
/** Pre-roll reklama (W34, `contracts/video-ads.ts`): server qaror qiladi; null/yo'q — reklamasiz darhol ijro. */
const playbackAd = videoAdSchema.nullable().default(null);
export const videoPlaybackSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('hls'),
    url: z.string().url(),
    expiresAt: z.string(),
    adFree: z.boolean(),
    backgroundPlay: z.boolean(),
    ad: playbackAd,
  }),
  z.object({
    kind: z.literal('youtube'),
    youtubeVideoId: z.string(),
    embedUrl: z.string().url(),
    adFree: z.boolean(),
    backgroundPlay: z.boolean(),
    ad: playbackAd,
  }),
]);
export type VideoPlayback = z.infer<typeof videoPlaybackSchema>;

/** Ko'rish: `min_play_seconds` (sozlama) dan ko'p ko'rilgan bo'lsa `viewCount` oshadi (soatiga bir marta). */
export const videoViewSchema = z.object({
  watchedSec: z
    .number()
    .int()
    .min(0)
    .max(24 * 3600),
});
export type VideoViewInput = z.infer<typeof videoViewSchema>;
export const videoViewResultSchema = z.object({ counted: z.boolean() });
export type VideoViewResult = z.infer<typeof videoViewResultSchema>;

export const videoListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  offset: z.coerce.number().int().min(0).max(10_000).default(0),
  type: z.enum(VIDEO_TYPES).optional(),
});
export type VideoListQuery = z.infer<typeof videoListQuerySchema>;
export const videoListSchema = z.object({
  items: z.array(videoSummarySchema),
  total: z.number().int().nonnegative(),
});
export type VideoList = z.infer<typeof videoListSchema>;

// =====================================================================
// Tinglovchi: ringtonlar
// =====================================================================

/** Yuklab olish formatlari: m4r — iPhone (AAC), mp3 — Android/umumiy, ogg — Android (Vorbis). */
export const RINGTONE_FORMATS = ['m4r', 'mp3', 'ogg'] as const;
export type RingtoneFormat = (typeof RINGTONE_FORMATS)[number];

export const ringtoneSummarySchema = z.object({
  id: uuid,
  title: z.string(),
  durationSec: z.number().int(),
  artist: artistSummarySchema.nullable(),
  trackId: uuid.nullable(),
  coverUrl: z.string().url().nullable(),
  downloadCount: z.number().int().nonnegative(),
  /** Tayyor formatlar (worker yaratgan). Bo'sh — hali tayyorlanmoqda. */
  formats: z.array(z.enum(RINGTONE_FORMATS)),
});
export type RingtoneSummary = z.infer<typeof ringtoneSummarySchema>;

/** Yuklab olish huquqi: Premium (yoki "hamma bepul") — cheksiz; bepul — `ringtone_free_downloads` (sozlama). */
export const ringtoneQuotaSchema = z.object({
  unlimited: z.boolean(),
  /** Bepul limit (davr ichida). `unlimited` bo'lsa null. */
  limit: z.number().int().nonnegative().nullable(),
  used: z.number().int().nonnegative(),
  remaining: z.number().int().nonnegative().nullable(),
  periodDays: z.number().int().positive(),
});
export type RingtoneQuota = z.infer<typeof ringtoneQuotaSchema>;

export const ringtoneDownloadRequestSchema = z.object({ format: z.enum(RINGTONE_FORMATS) });
export type RingtoneDownloadRequest = z.infer<typeof ringtoneDownloadRequestSchema>;
export const ringtoneDownloadSchema = z.object({
  url: z.string().url(),
  format: z.enum(RINGTONE_FORMATS),
  mimeType: z.string(),
  fileName: z.string(),
  expiresAt: z.string(),
  quota: ringtoneQuotaSchema,
});
export type RingtoneDownload = z.infer<typeof ringtoneDownloadSchema>;

/** Tinglovchi endpointlari (web va mobil bir xil yo'llardan foydalanadi). */
export const MEDIA_EXTRAS_ENDPOINTS = {
  videos: (q?: { limit?: number; offset?: number }) =>
    `/videos?limit=${q?.limit ?? 20}&offset=${q?.offset ?? 0}`,
  video: (id: string) => `/videos/${e(id)}`,
  videoPlay: (id: string) => `/videos/${e(id)}/play`,
  videoView: (id: string) => `/videos/${e(id)}/views`,
  trackVideos: (id: string) => `/tracks/${e(id)}/videos`,
  artistVideos: (id: string) => `/artists/${e(id)}/videos`,
  trackRingtones: (id: string) => `/tracks/${e(id)}/ringtones`,
  artistRingtones: (id: string) => `/artists/${e(id)}/ringtones`,
  ringtoneQuota: '/me/ringtones/quota',
  ringtoneDownload: (id: string) => `/ringtones/${e(id)}/download`,
} as const;

// =====================================================================
// Studio: videolar
// =====================================================================

const trimmedTitle = z.string().trim().min(1).max(255);
const youtubeUrl = z
  .string()
  .trim()
  .max(300)
  .refine((v) => parseYoutubeId(v) !== null, { message: "YouTube havolasi noto'g'ri" });

/**
 * Video yaratish: yuklangan fayl (`uploadId`, studio upload kind=video) YOKI YouTube havolasi — bittasi.
 * Muqova (`thumbnailUploadId`, kind=thumbnail) ixtiyoriy: berilmasa worker kadrdan oladi.
 * Egasi: `labelId` berilsa — leybl (`artistId` — leyblga bog'langan ijrochi, ixtiyoriy), aks holda artist (`artistId`
 * yoki birinchi a'zolik). Trek/reliz shu egaga tegishli bo'lishi shart.
 */
export const studioVideoCreateSchema = z
  .object({
    title: trimmedTitle,
    description: z.string().trim().max(5000).optional(),
    type: z.enum(VIDEO_TYPES).default('music_video'),
    artistId: uuid.optional(),
    labelId: uuid.optional(),
    trackId: uuid.optional(),
    albumId: uuid.optional(),
    explicit: z.boolean().default(false),
    uploadId: uuid.optional(),
    youtubeUrl: youtubeUrl.optional(),
    thumbnailUploadId: uuid.optional(),
    releaseAt: z.string().datetime({ offset: true }).optional(),
  })
  .refine((v) => Boolean(v.uploadId) !== Boolean(v.youtubeUrl), {
    message: 'uploadId yoki youtubeUrl (bittasi)',
    path: ['uploadId'],
  });
export type StudioVideoCreate = z.infer<typeof studioVideoCreateSchema>;

/** Faqat qoralama (`draft`/`rejected`) tahrirlanadi. `null` — bog'lanishni olib tashlash. */
export const studioVideoUpdateSchema = z
  .object({
    title: trimmedTitle,
    description: z.string().trim().max(5000).nullable(),
    type: z.enum(VIDEO_TYPES),
    trackId: uuid.nullable(),
    albumId: uuid.nullable(),
    explicit: z.boolean(),
    thumbnailUploadId: uuid.nullable(),
    releaseAt: z.string().datetime({ offset: true }).nullable(),
  })
  .partial()
  .strict();
export type StudioVideoUpdate = z.infer<typeof studioVideoUpdateSchema>;

/** Fayl qayta ishlash holati: `pending` — kutilmoqda, `processing` — HLS tayyorlanmoqda, `ready`, `failed`. */
export const MEDIA_PROCESSING_STATES = [
  'none',
  'pending',
  'processing',
  'ready',
  'failed',
] as const;
export type MediaProcessingState = (typeof MEDIA_PROCESSING_STATES)[number];

/**
 * Yuklangan klip faylini almashtirish holati (`null` — almashtirish yo'q). Yangi fayl tayyor bo'lguncha (studioda e'lon
 * qilingan klip uchun — moderator tasdig'igacha ham) eski fayl ijro etiladi.
 * `processing` — tayyorlanmoqda, `in_review` — moderatsiyada, `failed` — ishlov xatosi (eski fayl qoldi), `rejected` —
 * moderator rad etdi (eski fayl qoldi).
 */
export const VIDEO_REPLACEMENT_STATES = ['processing', 'in_review', 'failed', 'rejected'] as const;
export const videoReplacementSchema = z.object({
  state: z.enum(VIDEO_REPLACEMENT_STATES),
  fileName: z.string().nullable(),
  /** Ishlov xatosi kodi (`failed`). */
  error: z.string().nullable(),
  requestedAt: z.string(),
});
export type VideoReplacement = z.infer<typeof videoReplacementSchema>;

/** Klip fayli bo'yicha foydalanuvchiga ko'rsatiladigan ogohlantirishlar (studio va admin bir xil ko'rsatadi). */
export type VideoFileNotice =
  | 'publishPending'
  | 'publishBlocked'
  | 'replaceProcessing'
  | 'replaceInReview'
  | 'replaceFailed'
  | 'replaceRejected';

export function videoFileNotices(v: {
  status: string;
  processing?: MediaProcessingState;
  publishPending?: boolean;
  replacement?: Pick<VideoReplacement, 'state'> | null;
}): VideoFileNotice[] {
  const out: VideoFileNotice[] = [];
  if (v.publishPending) out.push('publishPending');
  if ((v.status === 'scheduled' || v.status === 'published') && v.processing === 'failed')
    out.push('publishBlocked');
  if (v.replacement)
    out.push(
      (
        {
          processing: 'replaceProcessing',
          in_review: 'replaceInReview',
          failed: 'replaceFailed',
          rejected: 'replaceRejected',
        } as const
      )[v.replacement.state],
    );
  return out;
}

/** Fayl (yoki uning almashtirilayotgan nusxasi) hali tayyorlanmoqda — ro'yxat o'zi yangilanib turadi. */
export const isVideoFileBusy = (v: {
  processing?: MediaProcessingState;
  replacement?: Pick<VideoReplacement, 'state'> | null;
}): boolean =>
  v.processing === 'pending' ||
  v.processing === 'processing' ||
  v.replacement?.state === 'processing';

/** Klip faylini almashtirish: studio — yuklash (`kind=video`) ID'si. Faqat `source=upload` kliplar. */
export const studioVideoReplaceFileSchema = z.object({ uploadId: uuid }).strict();
export type StudioVideoReplaceFile = z.infer<typeof studioVideoReplaceFileSchema>;

export const studioVideoSchema = z.object({
  id: uuid,
  title: z.string(),
  description: z.string().nullable(),
  type: z.enum(VIDEO_TYPES),
  source: z.enum(VIDEO_SOURCES),
  status: z.enum(CONTENT_STATUSES),
  processing: z.enum(MEDIA_PROCESSING_STATES),
  /** Qayta ishlash xatosi kodi (masalan UNSUPPORTED_VIDEO_TYPE). */
  processingError: z.string().nullable(),
  /** Nashrga ruxsat berilgan, fayl hali tayyorlanmoqda: tayyor bo'lgach o'zi e'lon qilinadi. */
  publishPending: z.boolean().default(false),
  replacement: videoReplacementSchema.nullable().default(null),
  youtubeVideoId: z.string().nullable(),
  thumbnailUrl: z.string().url().nullable(),
  durationSec: z.number().int().nullable(),
  explicit: z.boolean(),
  trackId: uuid.nullable(),
  trackTitle: z.string().nullable(),
  albumId: uuid.nullable(),
  albumTitle: z.string().nullable(),
  artistId: uuid.nullable(),
  labelId: uuid.nullable(),
  viewCount: z.number().int().nonnegative(),
  releaseAt: z.string().nullable(),
  publishedAt: z.string().nullable(),
  /** Moderator izohi (rad etilganda yoki o'zgartirish so'ralganda). */
  moderationNote: z.string().nullable(),
  createdAt: z.string(),
});
export type StudioVideo = z.infer<typeof studioVideoSchema>;

export const studioVideoSubmitResultSchema = z.object({
  video: studioVideoSchema,
  moderationItemId: uuid,
  jobId: z.string().nullable(),
});
export type StudioVideoSubmitResult = z.infer<typeof studioVideoSubmitResultSchema>;

// =====================================================================
// Studio: ringtonlar
// =====================================================================

/** Rington maksimal davomiyligi (ms). iOS 40 s gacha qabul qiladi; platforma qoidasi — 30 s. */
export const RINGTONE_MAX_MS = 30_000;
export const RINGTONE_MIN_MS = 5_000;

/**
 * Rington: o'z trekidan bo'lak (`trackId` + `startMs`/`durationMs`) YOKI alohida yuklangan audio (`uploadId`,
 * kind=ringtone; `startMs` — fayl ichidagi boshlanish). Davomiylik 5–30 s.
 */
export const studioRingtoneCreateSchema = z
  .object({
    title: trimmedTitle,
    artistId: uuid.optional(),
    trackId: uuid.optional(),
    uploadId: uuid.optional(),
    startMs: z.number().int().min(0).max(3_600_000).default(0),
    durationMs: z.number().int().min(RINGTONE_MIN_MS).max(RINGTONE_MAX_MS).default(RINGTONE_MAX_MS),
  })
  .refine((v) => Boolean(v.trackId) !== Boolean(v.uploadId), {
    message: 'trackId yoki uploadId (bittasi)',
    path: ['trackId'],
  });
export type StudioRingtoneCreate = z.infer<typeof studioRingtoneCreateSchema>;

export const studioRingtoneUpdateSchema = z
  .object({
    title: trimmedTitle,
    startMs: z.number().int().min(0).max(3_600_000),
    durationMs: z.number().int().min(RINGTONE_MIN_MS).max(RINGTONE_MAX_MS),
  })
  .partial()
  .strict();
export type StudioRingtoneUpdate = z.infer<typeof studioRingtoneUpdateSchema>;

export const studioRingtoneSchema = z.object({
  id: uuid,
  title: z.string(),
  status: z.enum(CONTENT_STATUSES),
  source: z.enum(['track', 'upload']),
  trackId: uuid.nullable(),
  trackTitle: z.string().nullable(),
  artistId: uuid.nullable(),
  startMs: z.number().int().nullable(),
  durationMs: z.number().int(),
  processing: z.enum(MEDIA_PROCESSING_STATES),
  formats: z.array(z.enum(RINGTONE_FORMATS)),
  /** Tayyor bo'lsa — oldindan eshitish (mp3, qisqa muddatli imzolangan havola). */
  previewUrl: z.string().url().nullable(),
  downloadCount: z.number().int().nonnegative(),
  moderationNote: z.string().nullable(),
  createdAt: z.string(),
});
export type StudioRingtone = z.infer<typeof studioRingtoneSchema>;

export const studioRingtoneSubmitResultSchema = z.object({
  ringtone: studioRingtoneSchema,
  moderationItemId: uuid,
});
export type StudioRingtoneSubmitResult = z.infer<typeof studioRingtoneSubmitResultSchema>;

/** Rington uchun tanlanadigan o'z treklari (studio formasi). */
export const studioRingtoneSourceTrackSchema = z.object({
  id: uuid,
  title: z.string(),
  durationMs: z.number().int().nonnegative(),
  previewStartMs: z.number().int().nullable(),
  coverUrl: z.string().url().nullable(),
  albumId: uuid.nullable(),
  albumTitle: z.string().nullable(),
});
export type StudioRingtoneSourceTrack = z.infer<typeof studioRingtoneSourceTrackSchema>;

/** Studio ro'yxatlari doirasi: artist (standart, `artistId` ixtiyoriy) yoki leybl (`labelId` ixtiyoriy). */
export const studioMediaScopeQuerySchema = z.object({
  mode: z.enum(['artist', 'label']).default('artist'),
  artistId: uuid.optional(),
  labelId: uuid.optional(),
});
export type StudioMediaScopeQuery = z.infer<typeof studioMediaScopeQuerySchema>;

export const STUDIO_MEDIA_EXTRAS_ENDPOINTS = {
  videos: '/studio/videos',
  video: (id: string) => `/studio/videos/${e(id)}`,
  videoSubmit: (id: string) => `/studio/videos/${e(id)}/submit`,
  videoFile: (id: string) => `/studio/videos/${e(id)}/file`,
  ringtones: '/studio/ringtones',
  ringtone: (id: string) => `/studio/ringtones/${e(id)}`,
  ringtoneSubmit: (id: string) => `/studio/ringtones/${e(id)}/submit`,
  ringtoneTracks: '/studio/ringtones/source-tracks',
} as const;
