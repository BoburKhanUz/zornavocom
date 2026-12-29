/**
 * Studio (san'atkor va leybl kabinetlari) — API kontraktlarining kengaytmasi (w3-studio).
 * Asosiy sxemalar `../studio.ts` da; bu fayl yangi endpointlar, navbat (BullMQ) vazifalari va javoblar uchun.
 * API (`apps/api/src/studio`) ham, klient (`apps/studio`) ham shu sxemalardan foydalanadi.
 */
import { z } from 'zod';
import { partialPatch } from '../zod-compat';
import { httpUrlSchema } from '../http-url';
import { CONTENT_STATUSES, LABEL_MEMBER_ROLES, RELEASE_TYPES } from '../enums';
import {
  APPLICATION_STATUSES,
  AVAILABILITY_MODES,
  COMMENT_STATUSES,
  CREDIT_ROLES,
  PAYOUT_ACCOUNT_STATUSES,
  PAYOUT_REQUEST_STATUSES,
  REVISION_STATUSES,
  TAKEDOWN_REASONS,
} from '../domain-enums';
import {
  artistApplicationSchema,
  artistProfileSchema,
  bankDetailsSchema,
  fanCommentSchema,
  labelApplicationSchema,
  labelArtistPermissionsSchema,
  publisherScopeSchema,
  revenueStatementSchema,
  socialLinksSchema,
  UPLOAD_KINDS,
} from '../studio';

const uuid = z.string().uuid();
const uzPhone = z.string().regex(/^\+998\d{9}$/);
const isoDateTime = z.string().datetime({ offset: true });
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const territory = z.string().regex(/^[A-Z]{2}$/);

// =====================================================================
// Navbat vazifalari (API → worker). Worker shu sxemalar bilan payload'ni tekshiradi.
// =====================================================================

/** Media qayta ishlash navbati: yuklangan faylni tekshirish va transkodlash (FFmpeg HLS, waveform, loudness). */
export const MEDIA_PROCESSING_QUEUE = 'media-processing' as const;
/** Hujjatlar navbati: imzolangan shartnoma PDF'ini yaratish (maxfiy bucket'ga). */
export const DOCUMENTS_QUEUE = 'documents' as const;

export const MEDIA_PROCESSING_JOBS = [
  'validate-upload',
  'transcode-release',
  'transcode-track-revision',
] as const;
export type MediaProcessingJobName = (typeof MEDIA_PROCESSING_JOBS)[number];

/**
 * `validate-upload` — `/studio/uploads/:id/complete` dan keyin: magic bytes / ffprobe / rasm o'lchami.
 * Worker natijani `media_assets` ga yozadi (validatedAt, durationMs, codec, width/height yoki status=failed + errorMessage).
 */
export const validateUploadJobSchema = z.object({
  type: z.literal('validate-upload'),
  assetId: uuid,
  /** Kutilgan tur (UPLOAD_KINDS). */
  kind: z.enum(UPLOAD_KINDS),
  requestedByUserId: uuid,
});
/**
 * `transcode-release` — reliz moderatsiyaga yuborilganda. Har trek uchun: asl audio (S3_BUCKET_ORIGINALS) →
 * HLS variantlar (media_assets kind=audio_stream, parentId=audioAssetId), preview, waveform, loudness, fingerprint;
 * `tracks.duration_ms` yangilanadi. Xato bo'lsa — moderation_items.auto_checks.processing = { failed: [...] }.
 */
export const transcodeReleaseJobSchema = z.object({
  type: z.literal('transcode-release'),
  albumId: uuid,
  trackIds: z.array(uuid).min(1),
  moderationItemId: uuid,
  requestedByUserId: uuid,
});
/** `transcode-track-revision` — e'lon qilingan trekka yangi audio (track_revisions.audio_asset_id). */
export const transcodeTrackRevisionJobSchema = z.object({
  type: z.literal('transcode-track-revision'),
  revisionId: uuid,
  trackId: uuid,
  assetId: uuid,
  requestedByUserId: uuid,
});
export const mediaProcessingJobSchema = z.discriminatedUnion('type', [
  validateUploadJobSchema,
  transcodeReleaseJobSchema,
  transcodeTrackRevisionJobSchema,
]);
export type MediaProcessingJob = z.infer<typeof mediaProcessingJobSchema>;

/**
 * `contract-pdf` (navbat `documents`) — YAGONA sxema: studio ham, worker outbox dispatcheri ham shu bilan qo'yadi
 * (contracts/worker-jobs `JOBS.contractPdf`). Imzodan keyin. Worker imzo yozuvidan (contract_signatures) matn, xesh, imzolovchi, IP, vaqtni oladi,
 * PDF yaratadi, S3_BUCKET_PRIVATE_LOCAL ga `contracts/<signatureId>.pdf` qilib yozadi va
 * contract_signatures.pdf_storage_key / pdf_sha256 / pdf_asset_id ni to'ldiradi (trigger shu maydonlarga ruxsat beradi).
 */
export const contractPdfJobSchema = z.object({
  type: z.literal('contract-pdf'),
  signatureId: uuid,
});
export type ContractPdfJob = z.infer<typeof contractPdfJobSchema>;
export const documentsJobSchema = z.discriminatedUnion('type', [contractPdfJobSchema]);
export type DocumentsJob = z.infer<typeof documentsJobSchema>;

// =====================================================================
// Fayl yuklash (presigned; audio — multipart)
// =====================================================================

/** Studio yuklash turlari (UPLOAD_KINDS ichidan). */
export const STUDIO_UPLOAD_KINDS = [
  'audio',
  'cover',
  'avatar',
  'banner',
  'document',
  'lyrics',
  'video',
  'thumbnail',
  'ringtone',
] as const;
export type StudioUploadKind = (typeof STUDIO_UPLOAD_KINDS)[number];

export const studioUploadCreateSchema = z.object({
  kind: z.enum(STUDIO_UPLOAD_KINDS),
  fileName: z.string().trim().min(1).max(255),
  contentType: z.string().max(120),
  size: z.number().int().positive(),
});
export type StudioUploadCreate = z.infer<typeof studioUploadCreateSchema>;

export const studioUploadTicketSchema = z.object({
  uploadId: uuid,
  /** single — bitta PUT; multipart — har qism alohida PUT, keyin complete'da ETag'lar. */
  mode: z.enum(['single', 'multipart']),
  /** single rejimda. */
  url: z.string().url().optional(),
  method: z.literal('PUT'),
  headers: z.record(z.string(), z.string()).default({}),
  /** multipart rejimda: qism hajmi (oxirgisidan tashqari) va imzolangan havolalar. */
  partSize: z.number().int().positive().optional(),
  parts: z
    .array(z.object({ partNumber: z.number().int().min(1), url: z.string().url() }))
    .optional(),
  expiresAt: z.string(),
});
export type StudioUploadTicket = z.infer<typeof studioUploadTicketSchema>;

export const studioUploadCompleteSchema = z.object({
  parts: z
    .array(
      z.object({
        partNumber: z.number().int().min(1).max(10000),
        etag: z.string().min(1).max(128),
      }),
    )
    .max(10000)
    .optional(),
});
export type StudioUploadComplete = z.infer<typeof studioUploadCompleteSchema>;

export const studioUploadStateSchema = z.object({
  uploadId: uuid,
  status: z.enum(['pending_upload', 'uploaded', 'processing', 'ready', 'failed', 'deleted']),
});

// =====================================================================
// Ulanish arizalari
// =====================================================================

/** Artist arizasi: asosiy forma + shaxsiy ma'lumotlar (shifrlanadi). */
export const studioArtistApplicationSchema = artistApplicationSchema.extend({
  birthDate: isoDate,
  phone: uzPhone.optional(),
  email: z.string().email().max(254).optional(),
  pinfl: z
    .string()
    .regex(/^\d{14}$/)
    .optional(),
  passportSeries: z
    .string()
    .regex(/^[A-Z]{2}\d{7}$/)
    .optional(),
  address: z.string().max(500).optional(),
  documentUploadIds: z.array(uuid).min(1).max(10),
});
export type StudioArtistApplication = z.infer<typeof studioArtistApplicationSchema>;

export const studioLabelApplicationSchema = labelApplicationSchema.extend({
  directorFullName: z.string().trim().min(3).max(200).optional(),
  bankAccount: z
    .string()
    .regex(/^\d{20}$/)
    .optional(),
  bankMfo: z
    .string()
    .regex(/^\d{5}$/)
    .optional(),
  documentUploadIds: z.array(uuid).min(1).max(10),
});
export type StudioLabelApplication = z.infer<typeof studioLabelApplicationSchema>;

export const studioApplicationSchema = z.object({
  id: uuid,
  kind: z.enum(['artist', 'label']),
  status: z.enum(APPLICATION_STATUSES),
  submittedAt: z.string().nullable(),
  rejectionReason: z.string().nullable(),
  /** Ochiq maydonlar (moderator ro'yxati uchun): nom, shahar, ijtimoiy tarmoqlar. Shaxsiy ma'lumotlar qaytarilmaydi. */
  summary: z.record(z.string(), z.unknown()),
  documentCount: z.number().int(),
  artistId: z.string().nullable(),
  labelId: z.string().nullable(),
  createdAt: z.string(),
});
export type StudioApplication = z.infer<typeof studioApplicationSchema>;

export const claimableArtistSchema = z.object({
  id: uuid,
  name: z.string(),
  avatarUrl: z.string().nullable(),
  trackCount: z.number().int(),
});
export type ClaimableArtist = z.infer<typeof claimableArtistSchema>;

export const artistClaimCreateSchema = z.object({
  artistId: uuid,
  message: z.string().trim().max(2000).optional(),
  documentUploadIds: z.array(uuid).min(1).max(10),
});
export const artistClaimSchema = z.object({
  id: uuid,
  artistId: uuid,
  artistName: z.string(),
  status: z.enum(['pending', 'approved', 'rejected', 'cancelled']),
  createdAt: z.string(),
  decisionNote: z.string().nullable(),
});
export type ArtistClaim = z.infer<typeof artistClaimSchema>;

// =====================================================================
// Profil
// =====================================================================

export const studioArtistProfileSchema = artistProfileSchema.extend({
  countryCode: z.string().nullable(),
  city: z.string().nullable(),
  /** Moderatsiyani kutayotgan o'zgarishlar (e'lon qilingan artistda ism va rasmlar moderatsiyadan o'tadi). */
  pendingChanges: z
    .object({
      moderationItemId: uuid,
      stageName: z.string().optional(),
      avatarUploadId: z.string().optional(),
      bannerUploadId: z.string().optional(),
      submittedAt: z.string(),
    })
    .nullable(),
  /** Profilni tahrirlash mumkinmi (leybl bog'lanishlari canEditProfile=false bo'lsa — yo'q). */
  editable: z.boolean(),
});
export type StudioArtistProfile = z.infer<typeof studioArtistProfileSchema>;

export const studioArtistProfileUpdateSchema = z
  .object({
    stageName: z.string().trim().min(1).max(80),
    bio: z.string().max(3000),
    socials: socialLinksSchema,
    city: z.string().max(100).nullable(),
    countryCode: territory.nullable(),
    avatarUploadId: uuid,
    bannerUploadId: uuid,
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'AT_LEAST_ONE_FIELD' });
export type StudioArtistProfileUpdate = z.infer<typeof studioArtistProfileUpdateSchema>;

// =====================================================================
// Relizlar
// =====================================================================

export const LYRICS_LANGUAGES = [
  'uz-Latn',
  'uz-Cyrl',
  'ru',
  'en',
  'tg',
  'kk',
  'tr',
  'other',
] as const;
export const RELEASE_LANGUAGES = ['uz', 'ru', 'en', 'tg', 'kk', 'tr', 'other'] as const;
const releaseLanguage = z.enum(RELEASE_LANGUAGES);

export const studioCreditInputSchema = z.object({
  role: z.enum(CREDIT_ROLES),
  name: z.string().trim().min(1).max(200),
  artistId: uuid.optional(),
});

export const rightsSplitInputSchema = z
  .object({
    holderType: z.enum(['artist', 'label']),
    artistId: uuid.optional(),
    labelId: uuid.optional(),
    shareBps: z.number().int().min(1).max(10000),
  })
  .refine(
    (s) =>
      s.holderType === 'artist'
        ? Boolean(s.artistId) && !s.labelId
        : Boolean(s.labelId) && !s.artistId,
    {
      message: 'holderType bilan artistId/labelId mos emas',
    },
  );
export const rightsSplitsUpdateSchema = z
  .object({ splits: z.array(rightsSplitInputSchema).min(1).max(20) })
  .refine((v) => v.splits.reduce((a, s) => a + s.shareBps, 0) === 10000, {
    message: "Ulushlar yig'indisi 100% (10000) bo'lishi kerak",
    path: ['splits'],
  });
export type RightsSplitsUpdate = z.infer<typeof rightsSplitsUpdateSchema>;

export const rightsSplitSchema = z.object({
  id: uuid,
  holderType: z.enum(['artist', 'label']),
  artistId: z.string().nullable(),
  labelId: z.string().nullable(),
  holderName: z.string(),
  shareBps: z.number().int(),
  validFrom: z.string(),
});

export const lyricsUpdateSchema = z
  .object({
    language: z.enum(LYRICS_LANGUAGES),
    plainText: z.string().max(20000).nullable().optional(),
    /** LRC formatidagi sinxron matn ([mm:ss.xx] qator). */
    syncedLrc: z.string().max(40000).nullable().optional(),
  })
  .refine((v) => v.plainText !== undefined || v.syncedLrc !== undefined, {
    message: 'plainText yoki syncedLrc kerak',
  });
export type LyricsUpdate = z.infer<typeof lyricsUpdateSchema>;

export const lyricsSchema = z.object({
  language: z.string(),
  plainText: z.string().nullable(),
  syncedLrc: z.string().nullable(),
  lineCount: z.number().int(),
  updatedAt: z.string(),
});

export const studioTrackInputSchema = z.object({
  title: z.string().trim().min(1).max(200),
  version: z.string().trim().max(80).optional(),
  audioUploadId: uuid.optional(),
  durationSec: z
    .number()
    .int()
    .positive()
    .max(24 * 3600)
    .optional(),
  explicit: z.boolean().default(false),
  isrc: z
    .string()
    .regex(/^[A-Z]{2}-?[A-Z0-9]{3}-?\d{2}-?\d{5}$/)
    .optional()
    .or(z.literal('')),
  language: releaseLanguage.optional(),
  credits: z.array(studioCreditInputSchema).max(50).optional(),
  featuredArtistIds: z.array(uuid).max(10).optional(),
  lyricsPlain: z.string().max(20000).optional(),
  lyricsLrc: z.string().max(40000).optional(),
  /** Ixtiyoriy oqim teglari: kayfiyatlar (`GET /moods` id) va faoliyatlar (OQIM_ACTIVITIES). */
  moodIds: z.array(uuid).max(3).optional(),
  activities: z
    .array(z.enum(['wake_up', 'commute', 'focus', 'workout', 'relax', 'sleep', 'celebration']))
    .max(3)
    .optional(),
});
export type StudioTrackInput = z.infer<typeof studioTrackInputSchema>;
export const studioTrackUpdateSchema = partialPatch(studioTrackInputSchema);

export const releaseCreateSchema = z.object({
  type: z.enum(RELEASE_TYPES),
  title: z.string().trim().min(1).max(200),
  primaryArtistId: uuid,
  /** null — mustaqil; aks holda artist faol a'zo bo'lgan va canUpload ruxsati bor leybl (leybl rejimida — o'z leybli). */
  publisherLabelId: uuid.nullable().default(null),
});
export type ReleaseCreate = z.infer<typeof releaseCreateSchema>;

/** Qoralamani yangilash (draft/rejected). `tracks` berilsa — treklar ro'yxati to'liq almashtiriladi (tartib bilan). */
export const releaseUpdateSchema = z
  .object({
    type: z.enum(RELEASE_TYPES),
    title: z.string().trim().min(1).max(200),
    publisherLabelId: uuid.nullable(),
    genreId: uuid.nullable(),
    language: releaseLanguage.nullable(),
    coverUploadId: uuid.nullable(),
    /** Ko'rsatiladigan reliz sanasi. */
    releaseDate: isoDate.nullable(),
    /** Aniq ochilish vaqti (rejalashtirilgan reliz / premyera). Kelajakda bo'lishi kerak. */
    releaseAt: isoDateTime.nullable(),
    /** Premium uchun erta kirish (releaseAt dan oldin). */
    earlyAccessAt: isoDateTime.nullable(),
    copyrightLine: z.string().max(200).nullable(),
    phonographicLine: z.string().max(200).nullable(),
    upc: z
      .string()
      .regex(/^\d{12,13}$/)
      .nullable()
      .or(z.literal('')),
    description: z.string().max(5000).nullable(),
    tracks: z.array(studioTrackInputSchema.extend({ id: uuid.optional() })).max(100),
  })
  .partial();
export type ReleaseUpdate = z.infer<typeof releaseUpdateSchema>;

export const trackOrderSchema = z.object({
  items: z
    .array(z.object({ trackId: uuid, discNumber: z.number().int().min(1).max(20).default(1) }))
    .min(1)
    .max(100),
});

export const availabilityUpdateSchema = z.object({
  mode: z.enum(AVAILABILITY_MODES),
  territories: z.array(territory).min(1).max(250),
  startsAt: isoDateTime.nullable().optional(),
  endsAt: isoDateTime.nullable().optional(),
});
export type AvailabilityUpdate = z.infer<typeof availabilityUpdateSchema>;

export const studioTrackSchema = z.object({
  id: uuid,
  position: z.number().int(),
  discNumber: z.number().int(),
  title: z.string(),
  version: z.string().nullable(),
  status: z.enum(CONTENT_STATUSES),
  durationMs: z.number().int(),
  explicit: z.boolean(),
  ai: z.boolean().optional(),
  isrc: z.string().nullable(),
  language: z.string().nullable(),
  audio: z
    .object({ uploadId: z.string(), status: z.string(), fileName: z.string().nullable() })
    .nullable(),
  credits: z.array(
    z.object({ role: z.enum(CREDIT_ROLES), name: z.string(), artistId: z.string().nullable() }),
  ),
  featuredArtistIds: z.array(z.string()),
  featuredArtists: z.array(z.object({ id: z.string(), name: z.string() })).optional(),
  moodIds: z.array(z.string()).default([]),
  activities: z
    .array(z.enum(['wake_up', 'commute', 'focus', 'workout', 'relax', 'sleep', 'celebration']))
    .default([]),
  lyrics: z.array(lyricsSchema),
  splits: z.array(rightsSplitSchema),
});
export type StudioTrack = z.infer<typeof studioTrackSchema>;

export const releaseDetailSchema = z.object({
  id: uuid,
  type: z.enum(RELEASE_TYPES),
  title: z.string(),
  status: z.enum(CONTENT_STATUSES),
  primaryArtist: z.object({ id: uuid, name: z.string() }),
  publisherLabel: z.object({ id: uuid, name: z.string() }).nullable(),
  genreId: z.string().nullable(),
  language: z.string().nullable(),
  cover: z.object({ uploadId: z.string(), url: z.string().nullable() }).nullable(),
  releaseDate: z.string().nullable(),
  releaseAt: z.string().nullable(),
  earlyAccessAt: z.string().nullable(),
  copyrightLine: z.string().nullable(),
  phonographicLine: z.string().nullable(),
  upc: z.string().nullable(),
  description: z.string().nullable(),
  explicit: z.boolean(),
  tracks: z.array(studioTrackSchema),
  availability: z
    .object({
      mode: z.enum(AVAILABILITY_MODES),
      territories: z.array(z.string()),
      startsAt: z.string().nullable(),
      endsAt: z.string().nullable(),
    })
    .nullable(),
  rejectionReason: z.string().nullable(),
  /** E'lon qilingan relizga kutilayotgan tahrir. */
  pendingRevision: z
    .object({ id: uuid, status: z.enum(REVISION_STATUSES), createdAt: z.string() })
    .nullable(),
  takedownRequested: z.boolean(),
  editable: z.boolean(),
  submittedAt: z.string().nullable(),
  publishedAt: z.string().nullable(),
  updatedAt: z.string(),
});
export type ReleaseDetail = z.infer<typeof releaseDetailSchema>;

export const releaseSubmitResultSchema = z.object({
  release: releaseDetailSchema,
  moderationItemId: uuid,
  isrcConflicts: z.array(
    z.object({ trackId: z.string(), isrc: z.string(), conflictingTrackIds: z.array(z.string()) }),
  ),
  jobId: z.string().nullable(),
});
export type ReleaseSubmitResult = z.infer<typeof releaseSubmitResultSchema>;

/** E'lon qilingan relizni tahrirlash (album_revisions → moderatsiya). */
export const albumRevisionCreateSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    genreId: uuid,
    coverUploadId: uuid,
    copyrightLine: z.string().max(200).nullable(),
    phonographicLine: z.string().max(200).nullable(),
    description: z.string().max(5000).nullable(),
    trackOrder: z.array(uuid).min(1).max(100),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'AT_LEAST_ONE_FIELD' });
/** E'lon qilingan trekni tahrirlash (track_revisions → moderatsiya). */
export const trackRevisionCreateSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    version: z.string().trim().max(80).nullable(),
    explicit: z.boolean(),
    isrc: z
      .string()
      .regex(/^[A-Z]{2}-?[A-Z0-9]{3}-?\d{2}-?\d{5}$/)
      .nullable(),
    credits: z.array(studioCreditInputSchema).max(50),
    /** Ishtirokchi artistlar (to'liq ro'yxat, tartibi bilan); moderator tasdiqlagach qo'llanadi. */
    featuredArtistIds: z.array(uuid).max(10),
    audioUploadId: uuid,
    coverUploadId: uuid,
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'AT_LEAST_ONE_FIELD' });
export const revisionSchema = z.object({
  id: uuid,
  entityType: z.enum(['album', 'track']),
  entityId: uuid,
  revision: z.number().int(),
  status: z.enum(REVISION_STATUSES),
  moderationItemId: z.string().nullable(),
  createdAt: z.string(),
});
export type Revision = z.infer<typeof revisionSchema>;

export const studioTakedownRequestSchema = z.object({
  reason: z.enum(TAKEDOWN_REASONS),
  note: z.string().trim().min(3).max(2000),
});
export const takedownResultSchema = z.object({
  moderationItemId: uuid,
  status: z.literal('pending'),
});

// =====================================================================
// Leybl
// =====================================================================

export const labelProfileSchema = z.object({
  id: uuid,
  name: z.string(),
  legalName: z.string().nullable(),
  description: z.string().nullable(),
  website: z.string().nullable(),
  contactEmail: z.string().nullable(),
  contactPhone: z.string().nullable(),
  countryCode: z.string().nullable(),
  logoUrl: z.string().nullable(),
  bannerUrl: z.string().nullable(),
  socials: socialLinksSchema,
  verified: z.boolean(),
  status: z.enum(['pending', 'active', 'suspended']),
  role: z.enum(LABEL_MEMBER_ROLES).nullable(),
});
export type LabelProfile = z.infer<typeof labelProfileSchema>;

export const labelProfileUpdateSchema = z
  .object({
    description: z.string().max(5000).nullable(),
    website: httpUrlSchema.pipe(z.string().max(255)).nullable().or(z.literal('')),
    contactEmail: z.string().email().max(254).nullable(),
    contactPhone: uzPhone.nullable(),
    socials: socialLinksSchema,
    logoUploadId: uuid,
    bannerUploadId: uuid,
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'AT_LEAST_ONE_FIELD' });

/** Artistni taklif qilish: telefon, email yoki mavjud artist sahifasi (kamida bittasi) — yoki faqat havola. */
export const labelArtistInviteSchema = z.object({
  phone: uzPhone.optional(),
  email: z.string().email().max(254).optional(),
  artistId: uuid.optional(),
  permissions: labelArtistPermissionsSchema,
  message: z.string().trim().max(1000).optional(),
});
/** Telefon/email/artist berilmasa — ochiq havola (token bilan istalgan artist egasi qabul qiladi). */
export type LabelArtistInvite = z.infer<typeof labelArtistInviteSchema>;

export const labelMemberInviteSchema = z
  .object({
    phone: uzPhone.optional(),
    email: z.string().email().max(254).optional(),
    role: z.enum(LABEL_MEMBER_ROLES),
  })
  .refine((v) => Boolean(v.phone || v.email), { message: 'Telefon yoki email kerak' });
export type LabelMemberInvite = z.infer<typeof labelMemberInviteSchema>;

export const labelInviteResultSchema = z.object({
  invitationId: uuid,
  inviteUrl: z.string(),
  expiresAt: z.string(),
});

export const sentInvitationSchema = z.object({
  id: uuid,
  type: z.enum(['member', 'artist']),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  artistId: z.string().nullable(),
  role: z.enum(LABEL_MEMBER_ROLES).nullable(),
  status: z.enum(['pending', 'accepted', 'declined', 'revoked', 'expired']),
  createdAt: z.string(),
  expiresAt: z.string(),
});

/** Menga kelgan taklif (artist yoki xodim). */
export const myInvitationSchema = z.object({
  id: uuid,
  type: z.enum(['member', 'artist']),
  labelId: uuid,
  labelName: z.string(),
  role: z.enum(LABEL_MEMBER_ROLES).nullable(),
  permissions: labelArtistPermissionsSchema.nullable(),
  message: z.string().nullable(),
  invitedAt: z.string(),
  expiresAt: z.string(),
  status: z.enum(['pending', 'accepted', 'declined', 'revoked', 'expired']),
});
export type MyInvitation = z.infer<typeof myInvitationSchema>;
export const invitationAcceptSchema = z.object({ artistId: uuid.optional() });
export const invitationTokenAcceptSchema = z.object({
  token: z.string().min(20).max(200),
  artistId: uuid.optional(),
});
/** I-11: havola-taklifni qabul qilishdan oldin ko'rish (leybl nomi, tur, rol/huquqlar). Token URL/logga tushmasligi uchun POST. */
export const invitationTokenPreviewSchema = z.object({ token: z.string().min(20).max(200) });

// =====================================================================
// Shartnomalar
// =====================================================================

export const contractSignRequestSchema = z.object({
  agree: z.literal(true),
  locale: z.enum(['uz-Latn', 'uz-Cyrl', 'ru', 'en']).optional(),
});
export const contractSignStartResultSchema = z.object({
  sent: z.literal(true),
  expiresInSec: z.number().int(),
  phoneMasked: z.string(),
});
export const contractConfirmSchema = z.object({ code: z.string().regex(/^\d{6}$/) });
export const contractSignatureSchema = z.object({
  id: uuid,
  versionId: uuid,
  templateCode: z.string(),
  version: z.number().int(),
  signedAt: z.string(),
  textSha256: z.string(),
  method: z.string(),
  pdfReady: z.boolean(),
});
export type ContractSignatureInfo = z.infer<typeof contractSignatureSchema>;
export const signedUrlSchema = z.object({
  url: z.string().url(),
  expiresAt: z.string(),
  disposition: z.enum(['inline', 'attachment']).optional(),
});

// =====================================================================
// Statistika va daromad
// =====================================================================

export const itemStatsSchema = z.object({
  id: uuid,
  title: z.string(),
  totals: z.object({
    streams: z.number().int(),
    listeners: z.number().int(),
    likes: z.number().int(),
    playlistAdds: z.number().int(),
  }),
  series: z.array(
    z.object({ date: z.string(), streams: z.number().int(), listeners: z.number().int() }),
  ),
  sources: z.array(z.object({ source: z.string(), streams: z.number().int() })),
  cities: z.array(z.object({ city: z.string(), streams: z.number().int() })),
  countries: z.array(z.object({ country: z.string(), streams: z.number().int() })),
});
export type ItemStats = z.infer<typeof itemStatsSchema>;

/** Kabinet ro'yxati: `revenueStatementSchema` + id va egasi turi (batafsil ko'rish/CSV uchun). */
export const studioRevenueStatementSchema = revenueStatementSchema.extend({
  id: uuid,
  holderType: z.enum(['artist', 'label']),
});
export type StudioRevenueStatement = z.infer<typeof studioRevenueStatementSchema>;
export const revenueQuerySchema = z.object({
  artistId: uuid.optional(),
  labelId: uuid.optional(),
  publisher: publisherScopeSchema.optional(),
  limit: z.coerce.number().int().min(1).max(60).default(24),
});

/**
 * Leybl daromadi san'atkorlar kesimida (`GET /studio/label/revenue/artists`): leybl treklari bo'yicha tasdiqlangan
 * royalti — umumiy (gross = leybl ulushi + san'atkor(lar) ulushi), leybl ulushi va san'atkor ulushi. Trek asosiy
 * (primary) san'atkoriga biriktiriladi. `period` (YYYY-MM) berilmasa — barcha tasdiqlangan davrlar (oxirgi 24).
 */
export const labelArtistRevenueQuerySchema = z.object({
  labelId: uuid.optional(),
  period: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .optional(),
  artistId: uuid.optional(),
});
export type LabelArtistRevenueQuery = z.infer<typeof labelArtistRevenueQuerySchema>;
export const labelArtistRevenueRowSchema = z.object({
  artistId: z.string().min(1),
  artistName: z.string(),
  countedStreams: z.number().int(),
  grossUzs: z.number(),
  labelShareUzs: z.number(),
  artistShareUzs: z.number(),
});
export type LabelArtistRevenueRow = z.infer<typeof labelArtistRevenueRowSchema>;
export const labelArtistRevenueSchema = z.object({
  /** Tanlangan davr (null — barcha davrlar). */
  period: z.string().nullable(),
  /** Filtr uchun mavjud davrlar (yangi → eski). */
  periods: z.array(z.string()),
  rows: z.array(labelArtistRevenueRowSchema),
  totals: z.object({
    countedStreams: z.number().int(),
    grossUzs: z.number(),
    labelShareUzs: z.number(),
    artistShareUzs: z.number(),
  }),
});
export type LabelArtistRevenue = z.infer<typeof labelArtistRevenueSchema>;

/** Kunlik agregat `by_city` kaliti: "CC:Shahar" (masalan "UZ:Toshkent"); `by_country` — ISO2; `by_platform` — android|ios|web. */
export const STATS_CITY_KEY_SEPARATOR = ':';

export const revenueStatementDetailSchema = z.object({
  id: uuid,
  period: z.string(),
  periodStart: z.string(),
  periodEnd: z.string(),
  holderType: z.enum(['artist', 'label']),
  labelId: z.string().nullable(),
  labelName: z.string().nullable(),
  countedStreams: z.number().int(),
  amountUzs: z.number(),
  heldAmountUzs: z.number(),
  status: z.enum(['open', 'calculated', 'paid']),
  lines: z.array(
    z.object({
      trackId: uuid,
      trackTitle: z.string(),
      countedStreams: z.number().int(),
      shareBps: z.number().int(),
      amountUzs: z.number(),
      heldAmountUzs: z.number(),
    }),
  ),
});
export type RevenueStatementDetail = z.infer<typeof revenueStatementDetailSchema>;

export const balanceSchema = z.object({
  availableUzs: z.number(),
  heldUzs: z.number(),
  pendingPayoutUzs: z.number(),
  minPayoutUzs: z.number(),
  currency: z.literal('UZS'),
});
export type Balance = z.infer<typeof balanceSchema>;

export const payoutAccountSchema = z.object({
  id: uuid,
  type: z.enum(['bank_account', 'card']),
  holderName: z.string(),
  bankName: z.string().nullable(),
  accountMasked: z.string(),
  status: z.enum(PAYOUT_ACCOUNT_STATUSES),
  isDefault: z.boolean(),
  updatedAt: z.string(),
  /** `rejected` holatida — admin ko'rsatgan sabab (aks holda null). */
  rejectionReason: z.string().nullable().default(null),
});
export type PayoutAccountInfo = z.infer<typeof payoutAccountSchema>;
export const payoutAccountUpdateSchema = bankDetailsSchema;

export const payoutRequestCreateSchema = z.object({
  amountUzs: z.number().int().positive().max(10_000_000_000),
  method: z.enum(['bank_account', 'card']).optional(),
});
export const payoutRequestInfoSchema = z.object({
  id: uuid,
  amountUzs: z.number(),
  status: z.enum(PAYOUT_REQUEST_STATUSES),
  accountMasked: z.string(),
  createdAt: z.string(),
  reviewedAt: z.string().nullable(),
  rejectionReason: z.string().nullable(),
  /** I-1: to'langan vaqt va bank to'lov topshirig'i raqami (admin "To'landi" belgilagach). */
  paidAt: z.string().nullable().optional(),
  paymentReference: z.string().nullable().optional(),
});
export type PayoutRequestInfo = z.infer<typeof payoutRequestInfoSchema>;

// =====================================================================
// Izohlar
// =====================================================================

export const studioCommentsQuerySchema = z.object({
  status: z.enum(COMMENT_STATUSES).optional(),
  trackId: uuid.optional(),
  unanswered: z.coerce.boolean().optional(),
  cursor: uuid.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export const studioFanCommentSchema = fanCommentSchema.extend({
  status: z.enum(COMMENT_STATUSES),
  isPinned: z.boolean(),
  replyCount: z.number().int(),
});
export type StudioFanComment = z.infer<typeof studioFanCommentSchema>;
export const studioCommentsPageSchema = z.object({
  items: z.array(studioFanCommentSchema),
  nextCursor: z.string().nullable(),
});
export const commentModerationSchema = z.object({
  action: z.enum(['hide', 'unhide', 'pin', 'unpin']),
});

/** Kabinet konteksti tanlovi: so'rovlarda `?artistId=` / `?labelId=` (bir nechta a'zolik bo'lsa). */
export const studioScopeQuerySchema = z.object({
  artistId: uuid.optional(),
  labelId: uuid.optional(),
});
