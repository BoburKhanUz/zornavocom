/**
 * San'atkor va leybl kabinetlari (studio) uchun API kontraktlari.
 * `apps/studio` shu sxemalar bo'yicha so'rov yuboradi va javobni tekshiradi.
 */
import { z } from 'zod';
import { httpUrlSchema } from './http-url';
import {
  CONTENT_STATUSES,
  LABEL_MEMBER_ROLES,
  LOCALES,
  PLAY_SOURCES,
  RELEASE_TYPES,
} from './enums';
import {
  APPLICATION_STATUSES,
  ARTIST_MEMBER_ROLES,
  CREDIT_ROLES,
  PAYOUT_ACCOUNT_STATUSES,
  type ApplicationStatus,
} from './domain-enums';

// ---------- Fayl yuklash (presigned URL) ----------
export const UPLOAD_KINDS = [
  'audio',
  'cover',
  'avatar',
  'banner',
  'document',
  'lyrics',
  'video',
  'thumbnail',
  'ringtone',
  'bulk_csv',
  'bulk_zip',
] as const;
export type UploadKind = (typeof UPLOAD_KINDS)[number];

/** Har bir yuklash turi uchun ruxsat etilgan MIME turlari va maksimal hajm (bayt). Klient ham, API ham tekshiradi. */
export const UPLOAD_RULES: Record<
  UploadKind,
  { mime: readonly string[]; ext: readonly string[]; maxBytes: number }
> = {
  audio: {
    mime: ['audio/wav', 'audio/x-wav', 'audio/wave', 'audio/flac', 'audio/x-flac', 'audio/mpeg'],
    ext: ['wav', 'flac', 'mp3'],
    maxBytes: 500 * 1024 * 1024,
  },
  cover: {
    mime: ['image/jpeg', 'image/png'],
    ext: ['jpg', 'jpeg', 'png'],
    maxBytes: 30 * 1024 * 1024,
  },
  avatar: {
    mime: ['image/jpeg', 'image/png', 'image/webp'],
    ext: ['jpg', 'jpeg', 'png', 'webp'],
    maxBytes: 10 * 1024 * 1024,
  },
  banner: {
    mime: ['image/jpeg', 'image/png', 'image/webp'],
    ext: ['jpg', 'jpeg', 'png', 'webp'],
    maxBytes: 15 * 1024 * 1024,
  },
  document: {
    mime: ['application/pdf', 'image/jpeg', 'image/png'],
    ext: ['pdf', 'jpg', 'jpeg', 'png'],
    maxBytes: 20 * 1024 * 1024,
  },
  lyrics: {
    mime: ['text/plain', 'application/octet-stream', ''],
    ext: ['lrc', 'txt'],
    maxBytes: 256 * 1024,
  },
  /** 2000 MB: antivirus (ClamAV) chegarasi; API `upload-policy` bilan bir xil. */
  video: {
    mime: ['video/mp4', 'video/quicktime'],
    ext: ['mp4', 'mov'],
    maxBytes: 2000 * 1024 * 1024,
  },
  /** Video muqova kadri (16:9). */
  thumbnail: {
    mime: ['image/jpeg', 'image/png', 'image/webp'],
    ext: ['jpg', 'jpeg', 'png', 'webp'],
    maxBytes: 10 * 1024 * 1024,
  },
  /** Alohida yuklangan rington (trekdan kesilmagan) — worker 30 s gacha kesadi. */
  ringtone: {
    mime: ['audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/wave', 'audio/flac', 'audio/x-flac'],
    ext: ['mp3', 'wav', 'flac'],
    maxBytes: 50 * 1024 * 1024,
  },
  bulk_csv: {
    mime: ['text/csv', 'application/vnd.ms-excel', ''],
    ext: ['csv'],
    maxBytes: 20 * 1024 * 1024,
  },
  bulk_zip: {
    mime: ['application/zip', 'application/x-zip-compressed', ''],
    ext: ['zip'],
    maxBytes: 10 * 1024 * 1024 * 1024,
  },
};

/** Muqova talabi: kvadrat, kamida 1000x1000 (saytda va ilovada ko'pi bilan 640 px nusxa ko'rsatiladi). */
export const COVER_MIN_SIZE = 1000;
/** Tavsiya: boshqa xizmatlar ham shu o'lchamni qabul qiladi. */
export const COVER_RECOMMENDED_SIZE = 3000;

export const presignUploadRequestSchema = z.object({
  kind: z.enum(UPLOAD_KINDS),
  fileName: z.string().min(1).max(255),
  contentType: z.string().max(120),
  size: z.number().int().positive(),
});
export type PresignUploadRequest = z.infer<typeof presignUploadRequestSchema>;

export const presignUploadResponseSchema = z.object({
  uploadId: z.string(),
  url: z.string().url(),
  method: z.enum(['PUT', 'POST']),
  headers: z.record(z.string(), z.string()).default({}),
  expiresAt: z.string(),
});
export type PresignUploadResponse = z.infer<typeof presignUploadResponseSchema>;

export const completeUploadRequestSchema = z.object({ uploadId: z.string() });

// ---------- Ijtimoiy tarmoqlar va bank ----------
export const socialLinksSchema = z.object({
  instagram: httpUrlSchema.or(z.literal('')).optional(),
  telegram: httpUrlSchema.or(z.literal('')).optional(),
  youtube: httpUrlSchema.or(z.literal('')).optional(),
  tiktok: httpUrlSchema.or(z.literal('')).optional(),
  website: httpUrlSchema.or(z.literal('')).optional(),
});
export type SocialLinks = z.infer<typeof socialLinksSchema>;

/**
 * Bank rekvizitlari validatsiya xato KODLARI (Zod `message` sifatida). Klientlar ularni i18n orqali
 * tarjima qiladi (`validationCodes.<KOD>`, panel-ui umumiy lug'ati, 4 til); API esa `VALIDATION_ERROR.details[].message`
 * da shu kodni qaytaradi. Matnni sxemaga yozmang — u faqat bitta tilda bo'lib qoladi.
 */
export const BANK_DETAILS_ERROR_CODES = [
  'HOLDER_NAME_INVALID',
  'BANK_NAME_INVALID',
  'ACCOUNT_NUMBER_INVALID',
  'MFO_INVALID',
  'INN_INVALID',
] as const;
export type BankDetailsErrorCode = (typeof BANK_DETAILS_ERROR_CODES)[number];
export function isBankDetailsErrorCode(v: unknown): v is BankDetailsErrorCode {
  return typeof v === 'string' && (BANK_DETAILS_ERROR_CODES as readonly string[]).includes(v);
}
const bankErr = (code: BankDetailsErrorCode) => ({ message: code });

export const bankDetailsSchema = z.object({
  holderName: z
    .string()
    .min(3, bankErr('HOLDER_NAME_INVALID'))
    .max(120, bankErr('HOLDER_NAME_INVALID')),
  bankName: z.string().min(2, bankErr('BANK_NAME_INVALID')).max(120, bankErr('BANK_NAME_INVALID')),
  /** 20 xonali hisob raqami yoki 16 xonali karta raqami */
  account: z.string().regex(/^(\d{16}|\d{20})$/, bankErr('ACCOUNT_NUMBER_INVALID')),
  mfo: z
    .string()
    .regex(/^\d{5}$/, bankErr('MFO_INVALID'))
    .optional()
    .or(z.literal('')),
  inn: z
    .string()
    .regex(/^\d{9}$/, bankErr('INN_INVALID'))
    .optional()
    .or(z.literal('')),
});
export type BankDetails = z.infer<typeof bankDetailsSchema>;

/** API bank rekvizitlarini saqlagandan keyin faqat niqoblangan ko'rinishda qaytaradi. */
export const maskedBankDetailsSchema = z.object({
  holderName: z.string(),
  bankName: z.string(),
  accountMasked: z.string().describe('masalan **** **** **** 1234'),
  updatedAt: z.string(),
  /** SEC2-N10: admin tekshiruvi holati (to'lovlar faqat `verified` hisobga). */
  status: z.enum(PAYOUT_ACCOUNT_STATUSES).optional(),
  /** Rad etilgan bo'lsa — admin ko'rsatgan sabab. */
  rejectionReason: z.string().nullable().optional(),
});
export type MaskedBankDetails = z.infer<typeof maskedBankDetailsSchema>;

// ---------- Ulanish arizalari ----------
// Holatlar — DB `ApplicationStatus` (domain-enums). Ariza yo'qligi — `application: null` (alohida 'none' qiymati yo'q).
/** Ko'rib chiqilayotgan (foydalanuvchi kutayotgan) ariza holatlari. */
export const APPLICATION_PENDING_STATUSES = [
  'submitted',
  'in_review',
] as const satisfies readonly ApplicationStatus[];
export function isApplicationPending(status: ApplicationStatus | null | undefined): boolean {
  return !!status && (APPLICATION_PENDING_STATUSES as readonly string[]).includes(status);
}

export const artistApplicationSchema = z.object({
  stageName: z.string().min(1).max(80),
  realName: z.string().min(3).max(120),
  country: z.string().length(2).default('UZ'),
  city: z.string().max(80).optional(),
  documentUploadIds: z.array(z.string()).min(1, 'Kamida bitta hujjat yuklang'),
  socials: socialLinksSchema,
  bank: bankDetailsSchema,
  claimExistingArtistId: z.string().uuid().optional(),
});
export type ArtistApplication = z.infer<typeof artistApplicationSchema>;

export const labelApplicationSchema = z.object({
  companyName: z.string().min(2).max(160),
  inn: z.string().regex(/^\d{9}$/, bankErr('INN_INVALID')),
  legalAddress: z.string().min(5).max(255),
  contactName: z.string().min(3).max(120),
  contactPhone: z.string().regex(/^\+998\d{9}$/),
  contactEmail: z.string().email(),
  documentUploadIds: z.array(z.string()).min(1, 'Kamida bitta hujjat yuklang'),
  website: httpUrlSchema.or(z.literal('')).optional(),
});
export type LabelApplication = z.infer<typeof labelApplicationSchema>;

export const applicationStateSchema = z.object({
  kind: z.enum(['artist', 'label']),
  status: z.enum(APPLICATION_STATUSES),
  submittedAt: z.string().nullable(),
  rejectionReason: z.string().nullable(),
});
export type ApplicationState = z.infer<typeof applicationStateSchema>;

// ---------- Relizlar ----------
// Mualliflar rollari — DB `CreditRole` (domain-enums: CREDIT_ROLES).
export const creditSchema = z.object({
  role: z.enum(CREDIT_ROLES),
  name: z.string().min(1).max(120),
  artistId: z.string().uuid().optional(),
});
export type Credit = z.infer<typeof creditSchema>;

export const isrcSchema = z
  .string()
  .regex(/^[A-Z]{2}-?[A-Z0-9]{3}-?\d{2}-?\d{5}$/, 'ISRC formati: UZ-ABC-26-00001')
  .optional()
  .or(z.literal(''));

/** Bitta qo'shiqdagi ishtirokchi artistlar chegarasi. */
export const FEATURED_ARTISTS_MAX = 10;

export const releaseTrackInputSchema = z.object({
  id: z.string().optional(),
  title: z.string().min(1).max(200),
  version: z.string().max(80).optional(),
  audioUploadId: z.string().min(1, 'Audio fayl yuklanmagan'),
  durationSec: z.number().int().positive().optional(),
  explicit: z.boolean(),
  isrc: isrcSchema,
  language: z.enum(['uz', 'ru', 'en', 'tg', 'kk', 'tr', 'other']),
  credits: z.array(creditSchema).min(1, "Kamida bitta muallif ko'rsating"),
  /** Ishtirokchi (feat.) artistlar, tartibi bilan. API'ga faqat id'lar ketadi; nom — formada ko'rsatish uchun. */
  featuredArtists: z
    .array(z.object({ id: z.string().uuid(), name: z.string() }))
    .max(FEATURED_ARTISTS_MAX)
    .optional(),
  lyricsPlain: z.string().max(20000).optional(),
  lyricsLrc: z.string().max(40000).optional(),
  /** Ixtiyoriy oqim teglari (kayfiyat id'lari va faoliyatlar), har biri ≤ 3. */
  moodIds: z.array(z.string()).max(3).optional(),
  activities: z
    .array(z.enum(['wake_up', 'commute', 'focus', 'workout', 'relax', 'sleep', 'celebration']))
    .max(3)
    .optional(),
});
export type ReleaseTrackInput = z.infer<typeof releaseTrackInputSchema>;

export const releaseInputSchema = z.object({
  type: z.enum(RELEASE_TYPES),
  title: z.string().min(1).max(200),
  primaryArtistId: z.string().uuid(),
  genreId: z.string().min(1),
  secondaryGenreId: z.string().optional(),
  language: z.enum(['uz', 'ru', 'en', 'tg', 'kk', 'tr', 'other']),
  coverUploadId: z.string().min(1, 'Muqova yuklanmagan'),
  releaseDate: z.string().describe("ISO sana; kelajakda bo'lsa — rejalashtirilgan"),
  copyrightLine: z.string().max(200).optional(),
  upc: z
    .string()
    .regex(/^\d{12,13}$/)
    .optional()
    .or(z.literal('')),
  tracks: z.array(releaseTrackInputSchema).min(1),
  /** Kim nashr qiladi: null — mustaqil (reliz san'atkorning o'ziniki), aks holda san'atkor faol a'zo bo'lgan leybl id. Leybl rejimida — shu leybl. */
  publisherLabelId: z.string().nullable(),
});
export type ReleaseInput = z.infer<typeof releaseInputSchema>;

/** Qoralama: hamma maydonlar ixtiyoriy, avtomatik saqlanadi. */
// Zod 4 da `.deepPartial()` yo'q — Zod 3 dagi natija qo'lda: obyektlar (reliz → treklar → mualliflar) ixtiyoriy maydonli.
const releaseTrackDraftSchema = releaseTrackInputSchema
  .extend({ credits: z.array(creditSchema.partial()).min(1, "Kamida bitta muallif ko'rsating") })
  .partial();
export const releaseDraftSchema = releaseInputSchema
  .extend({ tracks: z.array(releaseTrackDraftSchema).min(1) })
  .partial()
  .extend({ id: z.string(), updatedAt: z.string() });
export type ReleaseDraft = z.infer<typeof releaseDraftSchema>;

export const releaseSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  type: z.enum(RELEASE_TYPES),
  status: z.enum(CONTENT_STATUSES),
  coverUrl: z.string().nullable(),
  artistName: z.string(),
  artistId: z.string(),
  trackCount: z.number().int(),
  releaseDate: z.string().nullable(),
  updatedAt: z.string(),
  rejectionReason: z.string().nullable(),
  streams: z.number().int(),
  /** Relizga egalik qiluvchi leybl; null — mustaqil reliz (san'atkorniki). Leybl kabineti faqat o'z labelId relizlarini ko'radi. */
  labelId: z.string().nullable(),
  labelName: z.string().nullable(),
});
export type ReleaseSummary = z.infer<typeof releaseSummarySchema>;

// ---------- Nashriyotchi doirasi ----------
/** San'atkor statistikasi/daromadi filtri: 'all' — hammasi, 'independent' — mustaqil relizlar, yoki leybl id. */
export const PUBLISHER_SCOPE_ALL = 'all' as const;
export const PUBLISHER_SCOPE_INDEPENDENT = 'independent' as const;
export const publisherScopeSchema = z.string().min(1).describe("'all' | 'independent' | labelId");
export type PublisherScope = z.infer<typeof publisherScopeSchema>;

// ---------- Statistika ----------
export const STATS_RANGES = ['7d', '28d', '90d', '365d'] as const;
export type StatsRange = (typeof STATS_RANGES)[number];
export const STATS_GRANULARITIES = ['day', 'week', 'month'] as const;
export type StatsGranularity = (typeof STATS_GRANULARITIES)[number];

export const statsQuerySchema = z.object({
  range: z.enum(STATS_RANGES).default('28d'),
  granularity: z.enum(STATS_GRANULARITIES).default('day'),
  artistId: z.string().optional(),
  publisher: publisherScopeSchema.optional(),
});
export type StatsQuery = z.infer<typeof statsQuerySchema>;

export const statsPointSchema = z.object({
  date: z.string(),
  streams: z.number().int(),
  listeners: z.number().int(),
  followers: z.number().int(),
  likes: z.number().int(),
});
export type StatsPoint = z.infer<typeof statsPointSchema>;

export const kpiSchema = z.object({ value: z.number(), previous: z.number() });

export const statsOverviewSchema = z.object({
  totals: z.object({
    streams: kpiSchema,
    listeners: kpiSchema,
    followers: kpiSchema,
    likes: kpiSchema,
  }),
  series: z.array(statsPointSchema),
  topTracks: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      artistName: z.string(),
      coverUrl: z.string().nullable(),
      streams: z.number().int(),
      listeners: z.number().int(),
      saves: z.number().int(),
    }),
  ),
  sources: z.array(z.object({ source: z.enum(PLAY_SOURCES), streams: z.number().int() })),
  geography: z.array(
    z.object({
      country: z.string(),
      city: z.string(),
      listeners: z.number().int(),
      streams: z.number().int(),
    }),
  ),
  devices: z.array(z.object({ device: z.enum(['android', 'ios', 'web']), share: z.number() })),
});
export type StatsOverview = z.infer<typeof statsOverviewSchema>;

// ---------- Profil ----------
export const artistProfileSchema = z.object({
  id: z.string(),
  stageName: z.string().min(1).max(80),
  bio: z.string().max(3000),
  avatarUrl: z.string().nullable(),
  bannerUrl: z.string().nullable(),
  socials: socialLinksSchema,
  verified: z.boolean(),
  /** San'atkor bir vaqtda bir nechta leyblda faol bo'lishi mumkin. */
  labels: z.array(z.object({ id: z.string(), name: z.string() })),
  /** E'lon qilingan artistda ism va rasmlar avval moderatsiyadan o'tadi. */
  pendingChanges: z.object({ submittedAt: z.string() }).passthrough().nullish(),
});
export type ArtistProfile = z.infer<typeof artistProfileSchema>;

export const artistProfileUpdateSchema = artistProfileSchema
  .pick({ stageName: true, bio: true, socials: true })
  .extend({ avatarUploadId: z.string().optional(), bannerUploadId: z.string().optional() });
export type ArtistProfileUpdate = z.infer<typeof artistProfileUpdateSchema>;

// ---------- Daromad ----------
export const revenueStatementSchema = z.object({
  period: z.string().describe('YYYY-MM'),
  countedStreams: z.number().int(),
  totalPlatformStreams: z.number().int(),
  sharePercent: z.number(),
  grossUzs: z.number(),
  netUzs: z.number(),
  /** Shu hisobotda qo'llangan platforma ulushi, % (null — eski hisobot). */
  platformSharePercent: z.number().nullable(),
  status: z.enum(['open', 'calculated', 'paid']),
  /** Hisobot doirasi: null — mustaqil relizlar (to'lov san'atkorga), aks holda shu leybl relizlari (to'lov leybl orqali). */
  labelId: z.string().nullable(),
  labelName: z.string().nullable(),
});
export type RevenueStatement = z.infer<typeof revenueStatementSchema>;

export const payoutRequestSchema = z.object({
  amountUzs: z.number().int().positive(),
  method: z.enum(['bank_account', 'card']),
});
export type PayoutRequest = z.infer<typeof payoutRequestSchema>;

// ---------- Shartnomalar ----------
export const contractSummarySchema = z.object({
  id: z.string(),
  templateCode: z.string(),
  title: z.string(),
  version: z.number().int(),
  status: z.enum(['pending', 'signed', 'superseded']),
  signedAt: z.string().nullable(),
  textHash: z.string().nullable(),
});
export type ContractSummary = z.infer<typeof contractSummarySchema>;

export const contractDetailSchema = contractSummarySchema.extend({
  body: z.string().describe('oddiy matn, HTML emas'),
});
export type ContractDetail = z.infer<typeof contractDetailSchema>;

export const contractSignStartSchema = z.object({ contractId: z.string(), agree: z.literal(true) });
export const contractSignConfirmSchema = z.object({
  contractId: z.string(),
  code: z.string().regex(/^\d{6}$/),
});

// ---------- Leybl ----------
export const labelArtistPermissionsSchema = z.object({
  canUpload: z.boolean(),
  canEditProfile: z.boolean(),
  canViewRevenue: z.boolean(),
});
export type LabelArtistPermissions = z.infer<typeof labelArtistPermissionsSchema>;

/** San'atkorning bitta leybldagi a'zoligi (san'atkor bir nechta leyblda bo'lishi mumkin). Ruxsatlar faqat shu leybl relizlariga taalluqli. */
export const artistLabelMembershipSchema = z.object({
  labelId: z.string(),
  labelName: z.string(),
  labelVerified: z.boolean(),
  status: z.enum(['active', 'ended']),
  joinedAt: z.string(),
  permissions: labelArtistPermissionsSchema,
});
export type ArtistLabelMembership = z.infer<typeof artistLabelMembershipSchema>;

export const labelArtistSchema = z.object({
  artistId: z.string(),
  name: z.string(),
  avatarUrl: z.string().nullable(),
  verified: z.boolean(),
  status: z.enum(['active', 'invited', 'left']),
  joinedAt: z.string().nullable(),
  monthlyListeners: z.number().int(),
  releases: z.number().int(),
  permissions: labelArtistPermissionsSchema,
});
export type LabelArtist = z.infer<typeof labelArtistSchema>;

export const labelInviteSchema = z.object({
  phone: z
    .string()
    .regex(/^\+998\d{9}$/)
    .optional(),
  permissions: labelArtistPermissionsSchema,
});
export type LabelInvite = z.infer<typeof labelInviteSchema>;

export const labelInvitationSchema = z.object({
  id: z.string(),
  labelId: z.string(),
  labelName: z.string(),
  invitedAt: z.string(),
  permissions: labelArtistPermissionsSchema,
  status: z.enum(['pending', 'accepted', 'declined', 'expired']),
});
export type LabelInvitation = z.infer<typeof labelInvitationSchema>;

export const labelTeamMemberSchema = z.object({
  userId: z.string(),
  name: z.string(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  role: z.enum(LABEL_MEMBER_ROLES),
  status: z.enum(['active', 'invited']),
  addedAt: z.string(),
});
export type LabelTeamMember = z.infer<typeof labelTeamMemberSchema>;

// ---------- Izohlar ----------
export const fanCommentSchema = z.object({
  id: z.string(),
  trackId: z.string(),
  trackTitle: z.string(),
  authorName: z.string(),
  authorAvatarUrl: z.string().nullable(),
  body: z.string(),
  createdAt: z.string(),
  likes: z.number().int(),
  reply: z.object({ body: z.string(), createdAt: z.string() }).nullable(),
});
export type FanComment = z.infer<typeof fanCommentSchema>;

export const commentReplySchema = z.object({ body: z.string().trim().min(1).max(1000) });

// 2FA (TOTP sozlash, zaxira kodlar) va qayta tasdiqlash (step-up) kelishuvi umumiy — `api-schemas.ts`
// (`totpSetupResultSchema`, `stepUpSchema`) va `contracts/mfa-recovery.ts`. Step-up tokeni yo'q: server sessiyada belgilaydi.

export const localeSchema = z.enum(LOCALES);

/** GET /studio/context — joriy foydalanuvchining kabinet konteksti (GET /me ustiga). */
export const studioContextSchema = z.object({
  artist: z
    .object({
      id: z.string(),
      name: z.string(),
      verified: z.boolean(),
      labels: z.array(artistLabelMembershipSchema),
    })
    .nullable(),
  label: z
    .object({
      id: z.string(),
      name: z.string(),
      role: z.enum(LABEL_MEMBER_ROLES),
      verified: z.boolean(),
    })
    .nullable(),
  application: applicationStateSchema.nullable(),
  totpEnabled: z.boolean(),
  /**
   * Foydalanuvchining barcha artist profillari va leybllaridagi roli (API `GET /studio/context` qaytaradi).
   * UI pul amallarini (masalan daromad bo'linishi — faqat huquq egasining egasi, `SPLIT_OWNER_REQUIRED`) shu bo'yicha
   * yashiradi; haqiqiy tekshiruv API'da. Eski javoblar bilan moslik uchun ixtiyoriy.
   */
  artists: z
    .array(z.object({ id: z.string(), name: z.string(), role: z.enum(ARTIST_MEMBER_ROLES) }))
    .optional(),
  labels: z
    .array(z.object({ id: z.string(), name: z.string(), role: z.enum(LABEL_MEMBER_ROLES) }))
    .optional(),
});
export type StudioContextResponse = z.infer<typeof studioContextSchema>;
