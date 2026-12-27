/**
 * "Erta tinglash" (presale) API kelishuvi — API (`apps/api/src/presale`), studio, admin, web va mobil shu
 * sxemalardan foydalanadi. Tadqiqot va V1 doirasi: `docs/research/PRESALE.md` §5, ishlash tartibi: `docs/PRESALE.md`.
 *
 * Pul: studio/admin/tinglovchi kontraktlarida **so'm** (`*Uzs`, butun son); checkout javobida billing kabi
 * **tiyin** (`amountMinor`). Narx chegaralari, komissiya, oyna va kanallar — `settings` jadvalida (kodda emas).
 */
import { z } from 'zod';
import { partialPatch } from '../zod-compat';
import { PAYMENT_PROVIDERS } from '../enums';
import { trackSummarySchema } from '../schemas';

const uuid = z.string().uuid();
const isoDate = z.string().datetime({ offset: true });
const uzs = z.number().int().nonnegative();

// ---------- Enumlar (Prisma bilan bir xil — apps/api/src/prisma/enum-consistency.spec.ts) ----------
export const PRESALE_STATUSES = [
  'draft',
  'pending_review',
  'approved',
  'rejected',
  'live',
  'ended',
  'cancelled',
] as const;
export type PresaleStatus = (typeof PRESALE_STATUSES)[number];
export const PRESALE_PURCHASE_STATUSES = [
  'pending',
  'paid',
  'failed',
  'canceled',
  'refunded',
] as const;
export type PresalePurchaseStatus = (typeof PRESALE_PURCHASE_STATUSES)[number];
/** Qaytarish holati: `manual_required` — provayderda API orqali qaytarish yo'q, admin merchant kabinetidan qaytaradi. */
export const PRESALE_REFUND_STATES = ['none', 'requested', 'manual_required', 'refunded'] as const;
export type PresaleRefundState = (typeof PRESALE_REFUND_STATES)[number];
export const PRESALE_LABEL_APPROVALS = ['not_required', 'pending', 'approved', 'rejected'] as const;
export type PresaleLabelApproval = (typeof PRESALE_LABEL_APPROVALS)[number];
/** Alohida presale hisobi (pro-rata royalti puliga kirmaydi). */
export const PRESALE_LEDGER_TYPES = [
  'sale',
  'commission',
  'store_fee',
  'refund',
  'refund_commission',
  'refund_store_fee',
  'refund_reversal',
  'refund_commission_reversal',
  'refund_store_fee_reversal',
  'payout',
] as const;
export type PresaleLedgerType = (typeof PRESALE_LEDGER_TYPES)[number];

/** Xarid qaysi to'lov kanali orqali: mahalliy provayderlar yoki ilova do'konlari. */
export const PRESALE_PURCHASE_PROVIDERS = [
  ...PAYMENT_PROVIDERS,
  'app_store',
  'google_play',
] as const;
export type PresalePurchaseProvider = (typeof PRESALE_PURCHASE_PROVIDERS)[number];

/** Klient platformasi (mobil ilova qaysi do'kondan o'rnatilgani bilan). Web — har doim mahalliy provayderlar. */
export const PRESALE_CLIENT_PLATFORMS = ['web', 'ios', 'android_play', 'android_apk'] as const;
export type PresaleClientPlatform = (typeof PRESALE_CLIENT_PLATFORMS)[number];
/** Ilova ichidagi sotib olish tugmasining xatti-harakati. */
export const PRESALE_PURCHASE_CHANNELS = ['apple_iap', 'google_play', 'local', 'web_only'] as const;
export type PresalePurchaseChannel = (typeof PRESALE_PURCHASE_CHANNELS)[number];
export const PRESALE_CHANNELS_IOS = ['apple_iap', 'local', 'web_only'] as const;
export const PRESALE_CHANNELS_ANDROID_PLAY = ['google_play', 'local', 'web_only'] as const;
export const PRESALE_CHANNELS_ANDROID_APK = ['local', 'web_only'] as const;

/** Ko'proq to'lash tayyor tugmalari (narx ×2, ×3); ixtiyoriy summa ham mumkin. */
export const PRESALE_PAY_MORE_MULTIPLIERS = [2, 3] as const;

/** Mashina o'qiydigan presale xato kodlari (`apiErrorSchema.code`) — matnlari `i18n/api-errors.ts` da. */
export const PRESALE_ERROR_CODES = {
  disabled: 'PRESALE_DISABLED',
  notFound: 'PRESALE_NOT_FOUND',
  notLive: 'PRESALE_NOT_LIVE',
  alreadyPurchased: 'PRESALE_ALREADY_PURCHASED',
  priceOutOfRange: 'PRESALE_PRICE_OUT_OF_RANGE',
  selfPurchase: 'PRESALE_SELF_PURCHASE',
  channelDisabled: 'PRESALE_CHANNEL_DISABLED',
  windowInvalid: 'PRESALE_WINDOW_INVALID',
  notEditable: 'PRESALE_NOT_EDITABLE',
  rightsRequired: 'PRESALE_RIGHTS_REQUIRED',
  exists: 'PRESALE_EXISTS',
  velocityLimit: 'PRESALE_VELOCITY_LIMIT',
  payMoreDisabled: 'PRESALE_PAY_MORE_DISABLED',
  payMoreTooHigh: 'PRESALE_PAY_MORE_TOO_HIGH',
  releaseNotEligible: 'PRESALE_RELEASE_NOT_ELIGIBLE',
  labelApprovalRequired: 'PRESALE_LABEL_APPROVAL_REQUIRED',
  notRefundable: 'PRESALE_NOT_REFUNDABLE',
  notRestorable: 'PRESALE_NOT_RESTORABLE',
  storeNotConfigured: 'PRESALE_STORE_NOT_CONFIGURED',
  storeVerificationFailed: 'PRESALE_STORE_VERIFICATION_FAILED',
  storeProductMismatch: 'PRESALE_STORE_PRODUCT_MISMATCH',
  transactionUsed: 'PRESALE_TRANSACTION_USED',
  previewNotReady: 'PRESALE_PREVIEW_NOT_READY',
} as const;
export type PresaleErrorCode = (typeof PRESALE_ERROR_CODES)[keyof typeof PRESALE_ERROR_CODES];

/** Oqim himoyasi (shifrlangan HLS kaliti) xato kodlari. */
export const STREAM_PROTECTION_ERROR_CODES = {
  keyTokenInvalid: 'STREAM_KEY_TOKEN_INVALID',
  keyRateLimited: 'STREAM_KEY_RATE_LIMITED',
  concurrencyLimit: 'STREAM_CONCURRENCY_LIMIT',
} as const;

/** Kalit tokeni sarlavhasi: player AES-128 kalit so'roviga qo'shadi (`/media/keys/:id`). */
export const STREAM_KEY_TOKEN_HEADER = 'x-zn-key-token';
/** Qisqa muddatli, foydalanuvchi + sessiya + trekka bog'langan kalit tokeni (`StreamGrant.keyToken`). */
export const streamKeyTokenSchema = z.object({
  token: z.string().min(20).max(512),
  expiresAt: isoDate,
});
export type StreamKeyToken = z.infer<typeof streamKeyTokenSchema>;

// ---------- Sozlamalar (ochiq qismi) ----------
export const presalePublicConfigSchema = z.object({
  enabled: z.boolean(),
  priceMinUzs: uzs,
  priceMaxUzs: uzs,
  priceDefaultUzs: uzs,
  previewSeconds: z.number().int().positive(),
  windowMinDays: z.number().int().nonnegative(),
  windowMaxDays: z.number().int().positive(),
  commissionPercent: z.number().min(0).max(100),
  premiumDiscountPercent: z.number().min(0).max(100),
  channels: z.object({
    ios: z.enum(PRESALE_CHANNELS_IOS),
    android_play: z.enum(PRESALE_CHANNELS_ANDROID_PLAY),
    android_apk: z.enum(PRESALE_CHANNELS_ANDROID_APK),
  }),
});
export type PresalePublicConfig = z.infer<typeof presalePublicConfigSchema>;

// ---------- Studio ----------
/** `POST /studio/presales`, `PATCH /studio/presales/:id`. */
export const presaleUpsertSchema = z.object({
  albumId: uuid,
  /** Preview va sahifada ko'rsatiladigan trek (bo'lmasa relizning birinchi treki). */
  previewTrackId: uuid.nullable().optional(),
  priceUzs: z.number().int().positive().max(10_000_000),
  allowPayMore: z.boolean().default(true),
  startsAt: isoDate,
  premiereAt: isoDate,
  /** Fonogramma va asar huquqlari menda (yoki leyblda) — kafolat. Yuborishdan oldin majburiy. */
  rightsWarrantyAccepted: z.boolean().default(false),
});
export type PresaleUpsert = z.infer<typeof presaleUpsertSchema>;
export const presaleUpdateSchema = partialPatch(presaleUpsertSchema.omit({ albumId: true }));
export type PresaleUpdate = z.infer<typeof presaleUpdateSchema>;

export const presaleStudioViewSchema = z.object({
  id: uuid,
  albumId: uuid,
  albumTitle: z.string(),
  artistName: z.string(),
  coverUrl: z.string().nullable(),
  previewTrackId: uuid.nullable(),
  priceUzs: uzs,
  allowPayMore: z.boolean(),
  startsAt: isoDate,
  premiereAt: isoDate,
  status: z.enum(PRESALE_STATUSES),
  rightsWarrantyAccepted: z.boolean(),
  labelApproval: z.enum(PRESALE_LABEL_APPROVALS),
  labelName: z.string().nullable(),
  rejectionReason: z.string().nullable(),
  cancelReason: z.string().nullable(),
  previewReady: z.boolean(),
  editable: z.boolean(),
  submittedAt: isoDate.nullable(),
  decidedAt: isoDate.nullable(),
  createdAt: isoDate,
  updatedAt: isoDate,
});
export type PresaleStudioView = z.infer<typeof presaleStudioViewSchema>;

export const presaleSalesDashboardSchema = z.object({
  presaleId: uuid,
  salesCount: z.number().int().nonnegative(),
  grossUzs: uzs,
  commissionUzs: uzs,
  storeFeeUzs: uzs,
  netUzs: z.number().int(),
  refundedCount: z.number().int().nonnegative(),
  refundedUzs: uzs,
  payMoreCount: z.number().int().nonnegative(),
  /** Ko'proq to'laganlar ulushi (0..1). */
  payMoreShare: z.number().min(0).max(1),
  avgCheckUzs: uzs,
  previewListeners: z.number().int().nonnegative(),
  /** Preview → xarid konversiyasi (0..1); preview bo'lmasa null. */
  conversion: z.number().min(0).nullable(),
  reminderSubscribers: z.number().int().nonnegative(),
  payout: z.object({
    /** Hold muddati (kanal bo'yicha: mahalliy / App Store / Google Play) tugamagan sof summa. */
    heldUzs: z.number().int(),
    availableUzs: z.number().int(),
    paidUzs: uzs,
    /** Mahalliy provayderlar hold'i (`presale_payout_hold_days`). */
    holdDays: z.number().int().nonnegative(),
    /** Do'kon sotuvlari do'kon platformaga to'lagach ochiladi: `presale_payout_hold_days_apple` / `_google`. */
    holdDaysApple: z.number().int().nonnegative(),
    holdDaysGoogle: z.number().int().nonnegative(),
    nextReleaseAt: isoDate.nullable(),
  }),
  byProvider: z.array(
    z.object({
      provider: z.enum(PRESALE_PURCHASE_PROVIDERS),
      count: z.number().int(),
      grossUzs: uzs,
    }),
  ),
  /** Top qo'llab-quvvatlovchilar — anonimlashtirilgan (ism bosh harfi). */
  topSupporters: z.array(
    z.object({
      supporterNumber: z.number().int().positive(),
      displayName: z.string(),
      amountUzs: uzs,
    }),
  ),
  daily: z.array(
    z.object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      count: z.number().int(),
      grossUzs: uzs,
    }),
  ),
});
export type PresaleSalesDashboard = z.infer<typeof presaleSalesDashboardSchema>;

/** Leybl: o'z artistlari presale'ini tasdiqlash/rad etish. */
export const presaleLabelDecisionSchema = z.object({
  decision: z.enum(['approve', 'reject']),
  reason: z.string().trim().max(500).optional(),
});
export type PresaleLabelDecision = z.infer<typeof presaleLabelDecisionSchema>;

// ---------- Admin ----------
export const presaleAdminItemSchema = presaleStudioViewSchema.extend({
  salesCount: z.number().int().nonnegative(),
  grossUzs: uzs,
  albumStatus: z.string(),
});
export type PresaleAdminItem = z.infer<typeof presaleAdminItemSchema>;
export const presaleAdminListQuerySchema = z.object({
  status: z.enum(PRESALE_STATUSES).optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});
export const presaleModerationDecisionSchema = z
  .object({
    decision: z.enum(['approve', 'reject']),
    reason: z.string().trim().max(1000).optional(),
  })
  .refine((v) => v.decision === 'approve' || (v.reason && v.reason.length >= 3), {
    message: 'reason',
    path: ['reason'],
  });
export type PresaleModerationDecision = z.infer<typeof presaleModerationDecisionSchema>;
export const presaleCancelSchema = z.object({ reason: z.string().trim().min(3).max(1000) });
export const presaleRefundRequestSchema = z.object({ reason: z.string().trim().min(3).max(500) });

/**
 * Qaytarilgan xaridni tiklash (kirish qayta ochiladi, ledger `refund*` yozuvlari teskari yoziladi).
 * Avtomatik: Apple `REFUND_REVERSED`. Qo'lda: admin — to'rt ko'z (`presale.restore`), chunki artist balansiga pul qaytadi.
 */
export const PRESALE_RESTORE_APPROVAL_ACTION = 'presale.restore';
export const PRESALE_RESTORE_OUTCOMES = [
  'restored',
  'already_active',
  'stale',
  'not_restorable',
  'conflict',
] as const;
export type PresaleRestoreOutcome = (typeof PRESALE_RESTORE_OUTCOMES)[number];
export const presaleRestoreRequestSchema = z.object({ reason: z.string().trim().min(3).max(500) });
export type PresaleRestoreRequest = z.infer<typeof presaleRestoreRequestSchema>;

export const presalePurchaseAdminItemSchema = z.object({
  id: uuid,
  presaleId: uuid,
  albumTitle: z.string(),
  userId: uuid.nullable(),
  userDisplay: z.string(),
  amountUzs: uzs,
  payMoreUzs: uzs,
  provider: z.enum(PRESALE_PURCHASE_PROVIDERS),
  status: z.enum(PRESALE_PURCHASE_STATUSES),
  refundState: z.enum(PRESALE_REFUND_STATES),
  supporterNumber: z.number().int().positive().nullable(),
  paymentId: uuid.nullable(),
  fiscalReceiptStatus: z.string().nullable(),
  paidAt: isoDate.nullable(),
  createdAt: isoDate,
});
export type PresalePurchaseAdminItem = z.infer<typeof presalePurchaseAdminItemSchema>;
export const presalePurchaseListQuerySchema = z.object({
  presaleId: uuid.optional(),
  status: z.enum(PRESALE_PURCHASE_STATUSES).optional(),
  refundState: z.enum(PRESALE_REFUND_STATES).optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export const presalePagedSchema = <T extends z.ZodTypeAny>(item: T) =>
  z.object({ items: z.array(item), nextCursor: z.string().nullable() });

// ---------- Tinglovchi ----------
export const presalePlatformQuerySchema = z.object({
  platform: z.enum(PRESALE_CLIENT_PLATFORMS).default('web'),
});

export const presalePublicViewSchema = z.object({
  id: uuid,
  status: z.enum(PRESALE_STATUSES),
  album: z.object({
    id: uuid,
    slug: z.string(),
    title: z.string(),
    type: z.string(),
    coverUrl: z.string().nullable(),
    trackCount: z.number().int(),
  }),
  artist: z.object({ id: uuid, name: z.string(), slug: z.string().nullable() }),
  previewTrack: z.object({ id: uuid, title: z.string(), durationMs: z.number().int() }).nullable(),
  priceUzs: uzs,
  /** Premium chegirmasi qo'llangan narx (`presale_premium_discount_percent`; 0 — chegirma yo'q). */
  effectivePriceUzs: uzs,
  allowPayMore: z.boolean(),
  payMoreMultipliers: z.array(z.number().int().min(2)),
  payMoreMaxUzs: uzs,
  startsAt: isoDate,
  premiereAt: isoDate,
  previewSeconds: z.number().int().positive(),
  supportersCount: z.number().int().nonnegative(),
  me: z
    .object({
      purchased: z.boolean(),
      supporterNumber: z.number().int().positive().nullable(),
      reminded: z.boolean(),
      /** Artist yoki uning jamoasi — sotib olish o'rniga ko'rish rejimi. */
      isOwner: z.boolean(),
    })
    .nullable(),
  /** Joriy platforma uchun sotib olish xatti-harakati (`presale_channel_*`). */
  purchase: z.object({
    channel: z.enum(PRESALE_PURCHASE_CHANNELS),
    providers: z.array(z.enum(PAYMENT_PROVIDERS)),
    /** Do'kon mahsuloti (apple_iap / google_play kanalida). */
    storeProductId: z.string().nullable(),
  }),
});
export type PresalePublicView = z.infer<typeof presalePublicViewSchema>;

export const presaleCardSchema = z.object({
  id: uuid,
  albumId: uuid,
  albumSlug: z.string(),
  title: z.string(),
  artistName: z.string(),
  /** Asosiy artist (mobil artist sahifasidagi "Erta tinglash" kirish nuqtasi uchun; eski server — yo'q). */
  artistId: uuid.optional(),
  coverUrl: z.string().nullable(),
  priceUzs: uzs,
  status: z.enum(PRESALE_STATUSES),
  startsAt: isoDate,
  premiereAt: isoDate,
  supportersCount: z.number().int().nonnegative(),
});
export type PresaleCard = z.infer<typeof presaleCardSchema>;
/** `GET /presales/premieres` — bosh sahifa "Premyeralar" bo'limi. */
export const presalePremieresSchema = z.object({ items: z.array(presaleCardSchema) });

/** `POST /presales/:id/checkout` (mahalliy provayderlar). */
export const presaleCheckoutRequestSchema = z.object({
  provider: z.enum(PAYMENT_PROVIDERS),
  /** Narxdan tashqari ixtiyoriy qo'shimcha (so'm). */
  payMoreUzs: z.number().int().min(0).max(10_000_000).default(0),
  returnTo: z.enum(['web', 'mobile']).default('web'),
  platform: z.enum(PRESALE_CLIENT_PLATFORMS).default('web'),
});
export type PresaleCheckoutRequest = z.infer<typeof presaleCheckoutRequestSchema>;
export const presaleCheckoutResponseSchema = z.object({
  kind: z.literal('redirect'),
  purchaseId: uuid,
  paymentId: uuid,
  provider: z.enum(PAYMENT_PROVIDERS),
  redirectUrl: z.string().url(),
  amountMinor: z.number().int().positive(),
  currency: z.string().length(3),
  expiresAt: isoDate,
});
export type PresaleCheckoutResponse = z.infer<typeof presaleCheckoutResponseSchema>;

export const presalePurchaseStatusSchema = z.object({
  purchaseId: uuid,
  presaleId: uuid,
  albumId: uuid,
  status: z.enum(PRESALE_PURCHASE_STATUSES),
  supporterNumber: z.number().int().positive().nullable(),
  amountUzs: uzs,
  fiscalReceiptUrl: z.string().nullable(),
});
export type PresalePurchaseStatusView = z.infer<typeof presalePurchaseStatusSchema>;

/** `POST /presales/:id/store/apple` — StoreKit 2 `jwsRepresentation` (App Store imzolagan JWS). */
export const presaleAppleVerifySchema = z.object({
  signedTransaction: z.string().min(50).max(20_000),
});
/** `POST /presales/:id/store/google` — Play Billing purchase token. */
export const presaleGoogleVerifySchema = z.object({
  productId: z.string().min(1).max(150),
  purchaseToken: z.string().min(10).max(4096),
});
export type PresaleAppleVerify = z.infer<typeof presaleAppleVerifySchema>;
export type PresaleGoogleVerify = z.infer<typeof presaleGoogleVerifySchema>;

/**
 * `GET /presales/:id/tracks` — relizning treklari (faqat xaridor, jamoa, Premium erta kirish yoki premyeradan
 * keyin; aks holda 403). Treklar audio URL'siz: ijro odatdagi `tracks/:id/stream` orqali (shifrlangan HLS).
 */
export const presaleTracksSchema = z.object({ items: z.array(trackSummarySchema) });
export type PresaleTracks = z.infer<typeof presaleTracksSchema>;

export const presaleReminderSchema = z.object({ reminded: z.boolean() });

/** Preview: alohida 30 soniyalik **shifrlangan** HLS (to'liq oqim emas). */
export const presalePreviewGrantSchema = z.object({
  url: z.string().url(),
  type: z.literal('hls'),
  durationSec: z.number().int().positive(),
  expiresAt: isoDate,
  trackId: uuid,
  keyToken: streamKeyTokenSchema,
});
export type PresalePreviewGrant = z.infer<typeof presalePreviewGrantSchema>;

export const supporterBadgeSchema = z.object({
  presaleId: uuid,
  albumId: uuid,
  albumTitle: z.string(),
  artistName: z.string(),
  supporterNumber: z.number().int().positive(),
  purchasedAt: isoDate,
});
export type SupporterBadge = z.infer<typeof supporterBadgeSchema>;
export const supporterBadgesSchema = z.object({ items: z.array(supporterBadgeSchema) });

// ---------- Worker vazifalari ----------
export const PRESALE_QUEUE = 'presale';
export const PRESALE_JOBS = {
  /** Har 5 daqiqa: approved → live, live → ended, premyera eslatmalari (−24 soat / −1 soat), avtomatik qaytarish. */
  sweep: 'presale.sweep',
  /** Kunlik: artistga sotuvlar dayjesti. */
  digest: 'presale.digest',
  /** Bitta xaridni qaytarish (bekor qilingan/kechikkan presale). */
  refund: 'presale.refund',
  /** Har soat: Google Play `voidedpurchases` (RTDN kelmay qolgan qaytarish/chargeback'lar uchun zaxira). */
  storeVoidedPoll: 'presale.store-voided-poll',
} as const;
export type PresaleJobName = (typeof PRESALE_JOBS)[keyof typeof PRESALE_JOBS];
export const presaleJobPayloadSchemas = {
  [PRESALE_JOBS.sweep]: z.object({
    now: isoDate.optional(),
    limit: z.number().int().min(1).max(5000).optional(),
  }),
  [PRESALE_JOBS.digest]: z.object({ now: isoDate.optional() }),
  [PRESALE_JOBS.refund]: z.object({ purchaseId: uuid, reason: z.string().max(200) }),
  [PRESALE_JOBS.storeVoidedPoll]: z.object({ now: isoDate.optional() }),
} as const;
/** media-processing navbatida: presale preview (30 s shifrlangan HLS) tayyorlash. */
export const PRESALE_PREVIEW_JOB = 'presale.preview';
export const presalePreviewJobSchema = z.object({ presaleId: uuid });
