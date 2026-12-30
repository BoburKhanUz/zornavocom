/**
 * Admin: kontent, muharrirlik, foydalanuvchilar, hamkorlar, ishonch va mualliflik API kontraktlari.
 * API (`apps/api/src/admin/**`) va admin panel (`apps/admin/src/lib/api.ts`) shu sxemalardan foydalanadi.
 * Ro'yxat endpointlari massiv qaytaradi (admin jadvallari klientda filtrlaydi), `limit` ≤ 200, `offset` bilan.
 */
import { z } from 'zod';
import { partialPatch } from '../zod-compat';
import { LOCALES, RELEASE_TYPES, ROLES } from '../enums';
import {
  COPYRIGHT_CLAIM_STATUSES,
  CONTRACT_AUDIENCES,
  HOME_SECTION_TYPES,
  MERGE_ENTITY_TYPES,
  MODERATION_TARGET_TYPES,
  REPORT_STATUSES,
  TAKEDOWN_REASONS,
  TICKET_CATEGORIES,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  VIDEO_TYPES,
} from '../domain-enums';
import { REJECTION_REASONS } from '../admin';
import { RELEASE_LANGUAGES, studioTrackInputSchema, studioUploadCreateSchema } from './studio';
import { otpCodeSchema, uzPhoneSchema } from '../schemas';
import { labelApplicationSchema, socialLinksSchema } from '../studio';

const uuid = z.string().uuid();
const isoDate = z.string().datetime({ offset: true });
const localized = z
  .object(
    Object.fromEntries(LOCALES.map((l) => [l, z.string().max(200)])) as Record<
      (typeof LOCALES)[number],
      z.ZodString
    >,
  )
  .partial();
const localizedLong = z
  .object(
    Object.fromEntries(LOCALES.map((l) => [l, z.string().max(50_000)])) as Record<
      (typeof LOCALES)[number],
      z.ZodString
    >,
  )
  .partial();

export const adminListQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
});
export type AdminListQuery = z.infer<typeof adminListQuerySchema>;

/** Sabab bilan amal (blok, rad etish va h.k.). */
export const reasonBodySchema = z.object({ reason: z.string().trim().min(3).max(1000) });

// ---------------------------------------------------------------- To'rt ko'z (generic)

/**
 * Kontent sohasidagi qo'shimcha to'rt ko'z amallari. `FOUR_EYES_ACTIONS` (admin.ts) bilan birga ApprovalService
 * ijro etadi. `roles.grant` — foydalanuvchi rollari/admin rollarini o'zgartirish, `admins.create` — admin taklifi.
 */
export const CONTENT_FOUR_EYES_ACTIONS = [
  'roles.grant',
  'admins.create',
  'staff.mfa_reset',
  'takedown.restore',
] as const;
export type ContentFourEyesAction = (typeof CONTENT_FOUR_EYES_ACTIONS)[number];

export const approvalCreateSchema = z.object({
  action: z.string().min(3).max(100),
  payload: z.record(z.string(), z.unknown()).default({}),
  reason: z.string().trim().max(1000).optional(),
});
export type ApprovalCreate = z.infer<typeof approvalCreateSchema>;

// ---------------------------------------------------------------- Moderatsiya

export const moderationQueueQuerySchema = adminListQuerySchema.extend({
  type: z.enum(MODERATION_TARGET_TYPES).optional(),
  status: z
    .enum(['open', 'pending', 'in_review', 'escalated', 'changes_requested', 'resolved'])
    .default('open'),
  priority: z.enum(['normal', 'high']).optional(),
  mine: z.coerce.boolean().optional(),
});
export type ModerationQueueQuery = z.infer<typeof moderationQueueQuerySchema>;

export const moderationCheckSchema = z.object({
  code: z.string(),
  status: z.enum(['pass', 'warn', 'fail']),
  detail: z.string(),
});
export type ModerationCheck = z.infer<typeof moderationCheckSchema>;

/** Admin moderatsiya navbati elementi (`moderationItemSchema` + holat, qulf, haqiqiy target turi). */
export const adminModerationItemSchema = z.object({
  id: uuid,
  type: z.enum(['track', 'album', 'video', 'comment', 'profile']),
  targetType: z.enum(MODERATION_TARGET_TYPES),
  targetId: uuid,
  status: z.string(),
  title: z.string(),
  subtitle: z.string(),
  /** I-10: yuborgan artist/leybl nomi (bo'lsa), aks holda foydalanuvchi. */
  submittedBy: z.string(),
  /** Yuborgan foydalanuvchi (ism · email/telefon) — artist nomi bilan birga ko'rsatiladi. */
  submittedByUser: z.string().nullable().optional(),
  submittedAt: z.string(),
  /** I-10: reliz elementlari uchun haqiqiy tur (single/ep/album/compilation) — sarlavhada "Albom" o'rniga. */
  releaseType: z.enum(['single', 'ep', 'album', 'compilation']).nullable().optional(),
  priority: z.enum(['normal', 'high']),
  coverUrl: z.string().nullable(),
  audioUrl: z.string().nullable(),
  /** Yuklangan klip: `null` — fayl hali tayyor emas; maydon yo'q — yuklangan klip emas (YouTube yoki boshqa tur). */
  videoUrl: z.string().nullable().optional(),
  durationSec: z.number().nullable(),
  explicit: z.boolean(),
  body: z.string().nullable(),
  diff: z.array(
    z.object({ field: z.string(), before: z.string().nullable(), after: z.string().nullable() }),
  ),
  checks: z.array(moderationCheckSchema),
  autoApproveEligible: z.boolean(),
  revision: z.number().int(),
  assignedTo: z.string().nullable(),
  lockedUntil: z.string().nullable(),
  isrcConflicts: z.array(
    z.object({ trackId: z.string(), isrc: z.string(), conflictingTrackIds: z.array(z.string()) }),
  ),
  tracks: z.array(
    z.object({
      id: uuid,
      title: z.string(),
      isrc: z.string().nullable(),
      durationSec: z.number(),
      explicit: z.boolean(),
      /** Ishtirokchi (feat.) artistlar — moderator tasdiqlashdan oldin ko'radi. `managed` — yuboruvchining o'z artisti. */
      featuredArtists: z
        .array(
          z.object({ id: uuid, name: z.string(), verified: z.boolean(), managed: z.boolean() }),
        )
        .optional(),
    }),
  ),
});
export type AdminModerationItem = z.infer<typeof adminModerationItemSchema>;

export const moderationDecideSchema = z.object({
  itemIds: z.array(uuid).min(1).max(50),
  decision: z.enum(['approve', 'reject', 'request_changes']),
  reason: z.enum(REJECTION_REASONS).optional(),
  note: z.string().trim().max(1000).optional(),
  /** ISRC to'qnashuvi bo'lsa: to'qnashgan treklardan ISRC'ni olib tashlab tasdiqlash (moderator qarori). */
  isrcResolution: z.enum(['clear_new']).optional(),
});
export type ModerationDecide = z.infer<typeof moderationDecideSchema>;

export const moderationDecideResultSchema = z.object({
  results: z.array(
    z.object({
      itemId: uuid,
      ok: z.boolean(),
      status: z.string().optional(),
      code: z.string().optional(),
      message: z.string().optional(),
    }),
  ),
});
export type ModerationDecideResult = z.infer<typeof moderationDecideResultSchema>;

export const previewUrlSchema = z.object({ url: z.string(), expiresAt: z.string() });

// ---------------------------------------------------------------- Katalog

export const catalogArtistPatchSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    slug: z.string().regex(/^[a-z0-9-]{2,120}$/),
    bio: z.string().max(5000).nullable(),
    city: z.string().trim().max(100).nullable(),
    socials: socialLinksSchema,
    /** Yangi rasmlar; qayta ishlanib bo'lmaguncha `COVER_NOT_READY`. */
    avatarUploadId: uuid,
    bannerUploadId: uuid,
    verified: z.boolean(),
    ai: z.boolean(),
    autoApprove: z.boolean(),
    isClaimable: z.boolean(),
    status: z.enum(['published', 'taken_down']),
  })
  .partial()
  .strict();
export type CatalogArtistPatch = z.infer<typeof catalogArtistPatchSchema>;

/** Artistni tahrirlash sahifasi. `account` — sahifa egasi (telefon maskalangan). */
export const adminArtistDetailSchema = z.object({
  id: uuid,
  name: z.string(),
  slug: z.string(),
  bio: z.string(),
  city: z.string().nullable(),
  socials: socialLinksSchema,
  avatarUrl: z.string().nullable(),
  bannerUrl: z.string().nullable(),
  verified: z.boolean(),
  ai: z.boolean(),
  status: z.enum(['published', 'taken_down']),
  tracks: z.number().int(),
  account: z
    .object({ userId: uuid, name: z.string(), phone: z.string(), since: z.string() })
    .nullable(),
});
export type AdminArtistDetail = z.infer<typeof adminArtistDetailSchema>;

/** Artist sahifasini akkauntga biriktirish: telefonga kod yuboriladi, kod to'g'ri bo'lsa sahifa o'sha akkauntniki. */
export const artistAccountCodeSchema = z.object({ phone: uzPhoneSchema }).strict();
export const artistAccountLinkSchema = z
  .object({ phone: uzPhoneSchema, code: otpCodeSchema })
  .strict();
export const artistAccountLinkResultSchema = z.object({
  account: adminArtistDetailSchema.shape.account.unwrap(),
  /** Bu raqamda akkaunt yo'q edi — yangisi ochildi. */
  created: z.boolean(),
});
export type ArtistAccountLinkResult = z.infer<typeof artistAccountLinkResultSchema>;

/** Biriktirishni bekor qilish. `userId` — xodim ekranda ko'rgan egasi: orada almashgan bo'lsa amal bajarilmaydi. */
export const artistAccountUnlinkSchema = z
  .object({ userId: uuid, reason: z.string().trim().min(3).max(255) })
  .strict();
export type ArtistAccountUnlinkInput = z.infer<typeof artistAccountUnlinkSchema>;

export const catalogAlbumPatchSchema = z
  .object({
    title: z.string().trim().min(1).max(255),
    slug: z.string().regex(/^[a-z0-9-]{2,160}$/),
    type: z.enum(['single', 'ep', 'album', 'compilation']),
    explicit: z.boolean(),
    upc: z
      .string()
      .regex(/^\d{12,14}$/)
      .nullable(),
    releaseAt: isoDate.nullable(),
    genreId: uuid.nullable(),
    status: z.enum(['published', 'taken_down']),
    takedownReason: z.enum(TAKEDOWN_REASONS),
  })
  .partial()
  .strict();
export const catalogTrackPatchSchema = z
  .object({
    title: z.string().trim().min(1).max(255),
    slug: z.string().regex(/^[a-z0-9-]{2,160}$/),
    version: z.string().max(120).nullable(),
    isrc: z
      .string()
      .regex(/^[A-Z]{2}[A-Z0-9]{3}\d{7}$/)
      .nullable(),
    explicit: z.boolean(),
    ai: z.boolean(),
    genreId: uuid.nullable(),
    commentsEnabled: z.boolean(),
    status: z.enum(['published', 'taken_down']),
    takedownReason: z.enum(TAKEDOWN_REASONS),
  })
  .partial()
  .strict();

export const genreUpsertSchema = z.object({
  slug: z.string().regex(/^[a-z0-9-]{2,80}$/),
  names: z.object(
    Object.fromEntries(LOCALES.map((l) => [l, z.string().trim().min(1).max(80)])) as Record<
      (typeof LOCALES)[number],
      z.ZodString
    >,
  ),
  active: z.boolean().default(true),
});
export const genrePatchSchema = partialPatch(genreUpsertSchema);

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
/** YouTube havolasidan (yoki to'g'ridan-to'g'ri ID) video ID'ni ajratadi. Noto'g'ri bo'lsa null. */
export function parseYoutubeId(input: string): string | null {
  const s = input.trim();
  if (YOUTUBE_ID.test(s)) return s;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.replace(/^www\.|^m\./, '');
  let id: string | null = null;
  if (host === 'youtu.be') id = u.pathname.slice(1).split('/')[0] ?? null;
  else if (host === 'youtube.com' || host === 'music.youtube.com') {
    if (u.pathname === '/watch') id = u.searchParams.get('v');
    else {
      const m = u.pathname.match(/^\/(?:embed|shorts|live)\/([^/]+)/);
      id = m?.[1] ?? null;
    }
  }
  return id && YOUTUBE_ID.test(id) ? id : null;
}

export const videoCreateSchema = z
  .object({
    title: z.string().trim().min(1).max(255),
    type: z.enum(VIDEO_TYPES).default('music_video'),
    artistId: uuid,
    trackId: uuid.optional(),
    explicit: z.boolean().default(false),
    youtubeUrl: z.string().max(300).optional(),
    originalAssetId: uuid.optional(),
    thumbnailAssetId: uuid.optional(),
    publish: z.boolean().default(false),
  })
  .refine((v) => Boolean(v.youtubeUrl) !== Boolean(v.originalAssetId), {
    message: 'youtubeUrl yoki originalAssetId (bittasi)',
    path: ['youtubeUrl'],
  })
  .refine((v) => !v.youtubeUrl || parseYoutubeId(v.youtubeUrl) !== null, {
    message: "YouTube havolasi noto'g'ri",
    path: ['youtubeUrl'],
  });
export type VideoCreate = z.infer<typeof videoCreateSchema>;
export const videoPatchSchema = z
  .object({
    title: z.string().trim().min(1).max(255),
    explicit: z.boolean(),
    status: z.enum(['published', 'taken_down']),
    trackId: uuid.nullable(),
    type: z.enum(VIDEO_TYPES),
    artistId: uuid,
    /** Faqat YouTube manbali video uchun. */
    youtubeUrl: z.string().max(300),
    thumbnailAssetId: uuid.nullable(),
  })
  .partial()
  .strict()
  .refine((v) => v.youtubeUrl === undefined || parseYoutubeId(v.youtubeUrl) !== null, {
    message: "YouTube havolasi noto'g'ri",
    path: ['youtubeUrl'],
  });

/** Yuklangan klip faylini almashtirish: yangi `video` yuklamasi (media asset) ID'si. */
export const videoReplaceFileSchema = z.object({ originalAssetId: uuid }).strict();
export type VideoReplaceFile = z.infer<typeof videoReplaceFileSchema>;

export const ringtoneCreateSchema = z.object({
  title: z.string().trim().min(1).max(255),
  trackId: uuid,
  startMs: z.number().int().min(0).max(3_600_000),
  durationMs: z.number().int().min(5_000).max(40_000).default(30_000),
  publish: z.boolean().default(false),
});
export const ringtonePatchSchema = z
  .object({
    title: z.string().trim().min(1).max(255),
    status: z.enum(['published', 'taken_down']),
    /** Bo'lak o'zgarsa, fayl qaytadan kesiladi. */
    startMs: z.number().int().min(0).max(3_600_000),
    durationMs: z.number().int().min(5_000).max(40_000),
  })
  .partial()
  .strict();

/** Ommaviy import CSV ustunlari (`track_title`/`release_title` ham qabul qilinadi). */
export const IMPORT_CSV_COLUMNS = [
  'title',
  'artist',
  'album',
  'isrc',
  'genre',
  'language',
  'explicit',
  'release_date',
  'audio_file',
  'cover_file',
] as const;
export const bulkImportRequestSchema = z.object({
  type: z.enum(['tracks']).default('tracks'),
  csv: z.string().min(1).max(5_000_000),
  /** Tanlangan fayllar nomi — audio_file/cover_file shu ro'yxatda borligi tekshiriladi. */
  fileNames: z.array(z.string().max(500)).max(10_000).optional(),
  /** Katalogda yo'q artist xato hisoblanmaydi (import paytida klient avval artistni yaratadi). */
  allowNewArtists: z.boolean().default(false),
  /** Import faqat tekshiradi: relizlar fayllari bilan `POST /admin/catalog/releases` orqali yaratiladi. */
  dryRun: z.literal(true).default(true),
});
export type BulkImportRequest = z.infer<typeof bulkImportRequestSchema>;
export const bulkImportReportSchema = z.object({
  jobId: uuid,
  dryRun: z.boolean(),
  status: z.string(),
  totalRows: z.number().int(),
  validRows: z.number().int(),
  failedRows: z.number().int(),
  createdTracks: z.number().int(),
  rows: z.array(
    z.object({
      row: z.number().int(),
      status: z.enum(['pending', 'success', 'failed', 'skipped']),
      errors: z.array(z.string()),
      entityId: z.string().nullable(),
      /** Topilgan artist va janr — klient relizni shu id'lar bilan yaratadi. */
      artistId: z.string().nullable().optional(),
      genreId: z.string().nullable().optional(),
      /** Shu reliz (artist, nom va treklar ro'yxati bir xil) katalogda bor — qayta yuklanmaydi (`skipped`). */
      existingReleaseId: z.string().nullable().optional(),
    }),
  ),
});
export type BulkImportReport = z.infer<typeof bulkImportReportSchema>;

// ---------- Admin reliz yuklash ("Qo'shiq qo'shish") ----------
/** Admin yuklaydigan fayl turlari (yuklash bileti — studiyadagi bilan bir xil). */
export const adminReleaseUploadSchema = studioUploadCreateSchema.extend({
  kind: z.enum(['audio', 'cover', 'avatar', 'banner']),
});
export type AdminReleaseUpload = z.infer<typeof adminReleaseUploadSchema>;

export const adminArtistCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  city: z.string().trim().max(80).optional(),
  ai: z.boolean().optional(),
});
export type AdminArtistCreate = z.infer<typeof adminArtistCreateSchema>;

/**
 * Trekni birga aytgan artistlar orasida daromad bo'linishi (artistlar ulushidan). Faqat shu trek ijrochilari; yig'indi
 * 10000 bps. Bo'sh — bo'linmaydi, hammasi asosiy artistga. Ulushi 0 bo'lgan artist yuborilmaydi.
 */
const artistSharesSchema = z
  .array(z.object({ artistId: uuid, shareBps: z.number().int().min(1).max(10000) }).strict())
  .max(11)
  .refine((v) => !v.length || v.reduce((a, s) => a + s.shareBps, 0) === 10000, {
    message: "Ulushlar yig'indisi 100% (10000) bo'lishi kerak",
  })
  .refine((v) => new Set(v.map((s) => s.artistId)).size === v.length, {
    message: "Bir artist ikki marta ko'rsatilgan",
  });

/** Reliz bitta so'rovda to'liq yaratiladi va moderatsiyaga yuboriladi (yarim qoralama qolmaydi). */
export const adminReleaseCreateSchema = z.object({
  artistId: uuid,
  type: z.enum(RELEASE_TYPES),
  title: z.string().trim().min(1).max(200),
  genreId: uuid,
  language: z.enum(RELEASE_LANGUAGES),
  coverUploadId: uuid,
  /** YYYY-MM-DD. Kelajakda — o'sha kuni 00:00 (Toshkent) da ochiladi; o'tgan sana — faqat ko'rsatiladi; null — bugun. */
  releaseDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .refine((v) => !Number.isNaN(Date.parse(v)))
    .nullable()
    .default(null),
  copyrightLine: z.string().trim().max(200).optional(),
  upc: z
    .string()
    .regex(/^\d{12,13}$/)
    .optional(),
  tracks: z
    .array(
      studioTrackInputSchema
        .pick({
          title: true,
          version: true,
          durationSec: true,
          explicit: true,
          isrc: true,
          credits: true,
          featuredArtistIds: true,
        })
        .extend({
          audioUploadId: uuid,
          ai: z.boolean().optional(),
          artistShares: artistSharesSchema.optional(),
        }),
    )
    .min(1)
    .max(100),
  /** Yuklovchi platformada bu yozuvlarni tarqatish huquqi borligini tasdiqlaydi (auditga yoziladi). */
  rightsConfirmed: z.literal(true),
});
export type AdminReleaseCreate = z.input<typeof adminReleaseCreateSchema>;

/**
 * Reliz tahrirlash sahifasi: faqat o'zgargan maydonlar yuboriladi, hammasi bitta tranzaksiyada saqlanadi.
 * `tracks` berilsa — relizdagi barcha treklar yangi tartibda (qo'shish/o'chirish yo'q).
 */
export const adminReleaseUpdateSchema = z
  .object({
    title: adminReleaseCreateSchema.shape.title,
    type: z.enum(RELEASE_TYPES),
    genreId: uuid,
    language: z.enum(RELEASE_LANGUAGES),
    /** Yangi muqova; qayta ishlanib bo'lmaguncha `COVER_NOT_READY`. */
    coverUploadId: uuid,
    releaseDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .refine((v) => !Number.isNaN(Date.parse(v))),
    copyrightLine: z.string().trim().max(200),
    tracks: z
      .array(
        z
          .object({
            id: uuid,
            title: z.string().trim().min(1).max(200),
            isrc: z.string().regex(/^[A-Z]{2}-?[A-Z0-9]{3}-?\d{2}-?\d{5}$/),
            explicit: z.boolean(),
            ai: z.boolean(),
            /** Bir nechta ism vergul bilan; bo'sh satr — olib tashlash. */
            composer: z.string().trim().max(400),
            lyricist: z.string().trim().max(400),
            /** Ishtirokchi artistlar (feat.) — ro'yxat to'liq almashtiriladi, asosiy artist kirmaydi. */
            featuredArtistIds: z.array(uuid).max(10),
            artistShares: artistSharesSchema,
          })
          .partial()
          .required({ id: true })
          .strict(),
      )
      .min(1)
      .max(100),
  })
  .partial()
  .strict();
export type AdminReleaseUpdate = z.infer<typeof adminReleaseUpdateSchema>;

export const mergeRequestSchema = z.object({
  entityType: z.enum([
    'artist',
    'album',
    'track',
  ] as const satisfies readonly (typeof MERGE_ENTITY_TYPES)[number][]),
  targetId: uuid,
  sourceIds: z.array(uuid).min(1).max(20),
});
export type MergeRequest = z.infer<typeof mergeRequestSchema>;
/** Dublikat juftligini birlashtirish (UI): `primary` — qaysi biri qoladi. */
export const duplicateMergeSchema = z.object({ primary: z.enum(['a', 'b']) });

export const historyQuerySchema = adminListQuerySchema.extend({
  entityType: z.enum(['artist', 'album', 'track', 'video', 'genre']).optional(),
  entityId: uuid.optional(),
});

// ---------------------------------------------------------------- Muharrirlik

export const homeSectionUpsertSchema = z.object({
  type: z.enum(HOME_SECTION_TYPES),
  title: localized,
  locales: z.array(z.enum(LOCALES)).min(1),
  visible: z.boolean().default(true),
  startsAt: isoDate.nullable().default(null),
  endsAt: isoDate.nullable().default(null),
  config: z.record(z.string(), z.unknown()).optional(),
});
export const homeSectionPatchSchema = partialPatch(homeSectionUpsertSchema);
export const homePublishSchema = z.object({
  locale: z.enum(LOCALES),
  order: z.array(z.string().uuid()).min(1).max(100),
});

export const bannerUpsertSchema = z.object({
  title: localized,
  imageAssetId: uuid.nullable().optional(),
  /** Faqat ichki deep-link yoki https havola. */
  targetUrl: z
    .string()
    .max(500)
    .regex(/^(zornavo:\/\/|https:\/\/)/, 'zornavo:// yoki https:// bilan boshlanishi kerak'),
  targetType: z.enum(['track', 'album', 'video', 'playlist', 'artist']).default('playlist'),
  targetId: uuid.optional(),
  startsAt: isoDate,
  endsAt: isoDate.nullable().default(null),
  locales: z.array(z.enum(LOCALES)).min(1),
  active: z.boolean().default(true),
});
export const bannerPatchSchema = partialPatch(bannerUpsertSchema);

export const editorialPlaylistUpsertSchema = z.object({
  name: z.string().trim().min(1).max(200),
  description: z.string().max(1000).default(''),
  trackIds: z.array(uuid).max(500).default([]),
  status: z.enum(['draft', 'scheduled', 'published']).default('draft'),
  publishAt: isoDate.nullable().default(null),
});
export const editorialPlaylistPatchSchema = partialPatch(editorialPlaylistUpsertSchema);

export const premiereUpsertSchema = z.object({
  kind: z.enum(['premiere', 'featured']),
  targetType: z.enum(['track', 'album', 'video']),
  targetId: uuid,
  startsAt: isoDate,
  endsAt: isoDate,
  slot: z.number().int().min(1).max(20).default(1),
  locale: z.enum(LOCALES).nullable().default(null),
});
export const premierePatchSchema = partialPatch(premiereUpsertSchema);

export const cmsPageUpsertSchema = z.object({
  slug: z.string().regex(/^[a-z0-9-]{2,120}$/),
  title: localized,
  /** Oddiy matn yoki markdown; klient xavfsiz render qiladi (HTML qabul qilinmaydi). */
  body: localizedLong,
  status: z.enum(['published', 'draft']).default('draft'),
});
export const cmsPagePatchSchema = partialPatch(cmsPageUpsertSchema);

export const translationPatchSchema = z
  .object(
    Object.fromEntries(LOCALES.map((l) => [l, z.string().max(5000)])) as Record<
      (typeof LOCALES)[number],
      z.ZodString
    >,
  )
  .partial();

// ---------------------------------------------------------------- Foydalanuvchilar

export const adminUserRowSchema = z.object({
  id: uuid,
  name: z.string(),
  phone: z.string(),
  email: z.string().nullable(),
  plan: z.string(),
  region: z.string(),
  status: z.enum(['active', 'blocked']),
  blockedUntil: z.string().nullable(),
  registeredAt: z.string(),
  lastSeenAt: z.string(),
  roles: z.array(z.string()),
  streams30d: z.number().int(),
  device: z.string(),
});
export type AdminUserRow = z.infer<typeof adminUserRowSchema>;

export const userBanSchema = z.object({
  reason: z.string().trim().min(3).max(1000),
  days: z.number().int().min(0).max(3650).default(0).describe('0 — muddatsiz'),
  scope: z.enum(['full', 'comments', 'uploads', 'payments']).default('full'),
  note: z.string().max(1000).optional(),
});
export const userUnbanSchema = z.object({
  reason: z.string().trim().min(3).max(1000).default('unban'),
});

/** Rollarni o'zgartirish — to'rt ko'z (`roles.grant`). */
export const roleChangeSchema = z.object({
  roles: z.array(z.enum(ROLES)).optional(),
  adminRoleIds: z.array(uuid).max(20).optional(),
  reason: z.string().trim().min(3).max(1000),
});
export type RoleChange = z.infer<typeof roleChangeSchema>;
export const adminInviteSchema = z.object({
  userId: uuid,
  adminRoleIds: z.array(uuid).min(1).max(20),
  reason: z.string().trim().min(3).max(1000),
});
export const staffMfaResetSchema = z.object({ reason: z.string().trim().min(10).max(1000) });
export const viewAsSchema = z.object({ reason: z.string().trim().min(5).max(500) });

export const ticketReplySchema = z.object({
  body: z.string().trim().min(1).max(10_000),
  internal: z.boolean().default(false),
  attachmentAssetIds: z.array(uuid).max(10).default([]),
  status: z.enum(TICKET_STATUSES).optional(),
});
export const ticketPatchSchema = z
  .object({
    status: z.enum(TICKET_STATUSES),
    priority: z.enum(TICKET_PRIORITIES),
    category: z.enum(TICKET_CATEGORIES),
    assigneeId: uuid.nullable(),
  })
  .partial()
  .strict();
export const attachmentUploadSchema = z.object({
  filename: z.string().min(1).max(255),
  contentType: z.enum(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
  sizeBytes: z
    .number()
    .int()
    .min(1)
    .max(10 * 1024 * 1024),
});

export const privacyDecisionSchema = z.object({
  decision: z.enum(['start', 'complete', 'reject']),
  note: z.string().max(1000).optional(),
  /** `export` uchun tayyor arxiv (maxfiy bucket) media_asset ID'si. */
  resultAssetId: uuid.optional(),
});

// ---------------------------------------------------------------- Hamkorlar va shartnomalar

export const applicationDecisionSchema = z.object({
  decision: z.enum(['approve', 'reject', 'needs_changes']),
  note: z.string().max(2000).optional(),
});
export const claimDecisionSchema = z.object({
  decision: z.enum(['approve', 'reject']),
  note: z.string().max(2000).optional(),
});
/** Leybl tahriri: nom va STIR arizadagi (`labelApplicationSchema`) bilan bir xil tekshiriladi. Ega bu yerda almashmaydi. */
export const labelPatchSchema = z
  .object({
    name: z.string().trim().pipe(labelApplicationSchema.shape.companyName).optional(),
    inn: labelApplicationSchema.shape.inn.optional(),
    status: z.enum(['active', 'suspended']).optional(),
    verified: z.boolean().optional(),
    autoApprove: z.boolean().optional(),
  })
  .strict();
export type LabelPatch = z.infer<typeof labelPatchSchema>;

export const labelArtistLinkSchema = z.object({
  labelId: uuid,
  artistId: uuid,
  canUpload: z.boolean().default(true),
  canEditProfile: z.boolean().default(true),
  canViewRevenue: z.boolean().default(false),
});
export const labelArtistUnlinkSchema = z.object({ reason: z.string().trim().min(3).max(255) });

export const contractTemplateCreateSchema = z.object({
  code: z.string().regex(/^[a-z0-9_-]{2,64}$/),
  audience: z.enum(CONTRACT_AUDIENCES),
  title: localized,
  requiresSignature: z.boolean().default(true),
});
export const contractVersionDraftSchema = z.object({
  changelog: z.string().max(5000).default(''),
  requiresResign: z.boolean().default(true),
  /** Har til uchun matn (oddiy matn/markdown). Chop etilgandan keyin o'zgarmaydi. */
  texts: localizedLong,
});
export const contractPublishSchema = z.object({ effectiveAt: isoDate.optional() });
export const countersignSchema = z.object({ note: z.string().max(500).optional() });

// ---------------------------------------------------------------- Ishonch va mualliflik

export const fraudDecisionSchema = z.object({
  decision: z.enum(['exclude', 'dismiss', 'reopen']),
  note: z.string().max(1000).optional(),
});
export const takedownCreateSchema = z.object({
  claimantName: z.string().trim().min(2).max(200),
  claimantOrganization: z.string().max(255).optional(),
  claimantEmail: z.string().email().max(254).optional(),
  targetType: z.enum(['track', 'album', 'video']),
  targetId: uuid,
  originalWork: z.string().max(5000).optional(),
  description: z.string().trim().min(10).max(10_000),
  declarationAccepted: z.literal(true),
});
export const takedownActionSchema = z.object({
  action: z.enum(['hide', 'uphold', 'reject', 'counter_notice', 'restore']),
  note: z.string().max(2000).optional(),
  /** counter_notice uchun: egasining e'tirozi matni. */
  statement: z.string().max(10_000).optional(),
});
export const TAKEDOWN_UI_STATUSES = [
  'received',
  'content_hidden',
  'disputed',
  'upheld',
  'rejected',
] as const;
/** DB `CopyrightClaimStatus` → admin UI holati: submitted=qabul qilindi, in_review=kontent yashirilgan, accepted=qoldirildi. */
export const copyrightStatusToUi = (
  s: (typeof COPYRIGHT_CLAIM_STATUSES)[number],
): (typeof TAKEDOWN_UI_STATUSES)[number] =>
  s === 'submitted'
    ? 'received'
    : s === 'in_review'
      ? 'content_hidden'
      : s === 'disputed'
        ? 'disputed'
        : s === 'accepted'
          ? 'upheld'
          : 'rejected';

export const reportsQuerySchema = adminListQuerySchema.extend({
  status: z.enum(REPORT_STATUSES).optional(),
  targetType: z.enum(MODERATION_TARGET_TYPES).optional(),
});
export const reportDecisionSchema = z.object({
  decision: z.enum(['remove_content', 'resolve', 'dismiss']),
  note: z.string().max(1000).optional(),
});
