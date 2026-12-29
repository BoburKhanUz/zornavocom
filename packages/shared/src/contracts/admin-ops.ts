/**
 * Admin operatsiyalari API kontraktlari: moliya (daromad paneli, to'lovlar, qaytarish), reklama, push kampaniyalar,
 * tizim holati, funksiya bayroqlari (+ mijozlar uchun `GET /flags`), ilova versiyasi, analitika, xavfsizlik.
 * Ro'yxat endpointlari admin UI resurslari (`/admin/<resource>`) shakliga mos (`admin.ts` dagi sxemalar).
 */
import { z } from 'zod';
import { partialPatch } from '../zod-compat';
import { ADMIN_PERMISSIONS, LOCALES, PLAN_CODES } from '../enums';
import { AD_TYPES, DEVICE_TYPES, localizedNameSchema } from '../admin';
import { AD_PLACEMENTS } from '../domain-enums';
import { minorAmountSchema } from './royalty';
import { httpUrlSchema } from '../http-url';

// ---------------------------------------------------------------- moliya

export const financeOverviewSchema = z.object({
  currency: z.literal('UZS'),
  days: z.number().int(),
  revenueMinor: minorAmountSchema,
  refundsMinor: minorAmountSchema,
  feesMinor: minorAmountSchema,
  mrrMinor: minorAmountSchema,
  arpuMinor: minorAmountSchema,
  activeSubscriptions: z.number().int(),
  newSubscriptions: z.number().int(),
  canceledSubscriptions: z.number().int(),
  churnRate: z.number(),
  failedPaymentRate: z.number(),
  allFree: z.boolean(),
  series: z.array(
    z.object({ date: z.string(), revenueMinor: minorAmountSchema, payments: z.number().int() }),
  ),
  byProvider: z.array(
    z.object({
      provider: z.string(),
      revenueMinor: minorAmountSchema,
      payments: z.number().int(),
      failed: z.number().int(),
    }),
  ),
  byPlan: z.array(
    z.object({ plan: z.string(), active: z.number().int(), mrrMinor: minorAmountSchema }),
  ),
});
export type FinanceOverview = z.infer<typeof financeOverviewSchema>;

export const transactionsQuerySchema = z.object({
  status: z.enum(['succeeded', 'failed', 'pending', 'refunded']).optional(),
  provider: z.string().max(32).optional(),
  q: z.string().max(100).optional(),
  before: z.string().datetime().optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});

export const refundRequestSchema = z.object({
  /** Bo'sh — to'liq qaytarish (qolgan summa). */
  amountMinor: z
    .string()
    .regex(/^\d{1,18}$/)
    .optional(),
  reason: z.string().min(3).max(1000),
});
export const refundResultSchema = z.object({
  refundId: z.string(),
  status: z.enum(['pending', 'succeeded', 'failed']),
  providerRefundId: z.string().nullable(),
  amountMinor: minorAmountSchema,
});
export type RefundResult = z.infer<typeof refundResultSchema>;

export const planUpsertSchema = z.object({
  code: z.enum(PLAN_CODES),
  name: localizedNameSchema,
  maxMembers: z.number().int().min(1).max(6),
  trialDays: z.number().int().min(0).max(90),
  prices: z
    .array(
      z.object({
        period: z.enum(['day', 'week', 'month', 'year']),
        amountUzs: z.number().int().min(0).max(100_000_000),
      }),
    )
    .max(4),
  active: z.boolean(),
});
export const planPatchSchema = planUpsertSchema.partial().omit({ code: true });

export const promoUpsertSchema = z.object({
  code: z.string().regex(/^[A-Z0-9_-]{4,24}$/),
  discountPercent: z.number().int().min(1).max(100),
  plans: z.array(z.enum(PLAN_CODES)).max(5),
  maxRedemptions: z.number().int().positive().nullable(),
  expiresAt: z.string().datetime().nullable(),
  active: z.boolean(),
});
export const promoPatchSchema = promoUpsertSchema.partial().omit({ code: true });

export const allFreeRequestSchema = z.object({
  enabled: z.boolean(),
  reason: z.string().max(500).optional(),
});

// ---------------------------------------------------------------- reklama

export const AD_STATUSES_UI = ['draft', 'scheduled', 'active', 'paused', 'ended'] as const;
export const AD_CREATIVE_FORMATS = ['banner', 'video', 'player_cover', 'audio'] as const;

export const advertiserSchema = z.object({
  id: z.string(),
  name: z.string(),
  legalName: z.string().nullable(),
  taxId: z.string().nullable(),
  contactEmail: z.string().nullable(),
  contactPhone: z.string().nullable(),
  status: z.enum(['pending', 'active', 'suspended']),
  campaigns: z.number().int(),
  createdAt: z.string(),
});
export type AdvertiserView = z.infer<typeof advertiserSchema>;
export const advertiserUpsertSchema = z.object({
  name: z.string().min(2).max(200),
  legalName: z.string().max(255).nullish(),
  taxId: z
    .string()
    .regex(/^\d{9,14}$/)
    .nullish(),
  contactEmail: z.string().email().max(254).nullish(),
  contactPhone: z
    .string()
    .regex(/^\+?\d{9,15}$/)
    .nullish(),
  status: z.enum(['pending', 'active', 'suspended']).default('active'),
});

export const adTargetingSchema = z.object({
  languages: z.array(z.enum(LOCALES)).max(4),
  cities: z.array(z.string().min(1).max(100)).max(50),
  ageMin: z.number().int().min(13).max(99),
  ageMax: z.number().int().min(13).max(99),
  devices: z.array(z.enum(DEVICE_TYPES)).max(3),
  plans: z.array(z.enum(PLAN_CODES)).max(5).default(['free']),
});

/** Kampaniya maydonlari (tekshiruvlarsiz) — PATCH sxemasi uchun (Zod 4 da refine'li obyektdan `.partial()` olinmaydi). */
export const adCampaignFieldsSchema = z.object({
  name: z.string().min(2).max(120),
  advertiserId: z.string().uuid().nullish(),
  advertiser: z.string().min(2).max(120).optional(),
  type: z.enum(AD_TYPES),
  status: z.enum(AD_STATUSES_UI).default('draft'),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
  targeting: adTargetingSchema,
  frequencyEveryNTracks: z.number().int().min(1).max(50),
  dailyCap: z.number().int().positive().nullable(),
  perUserDailyCap: z.number().int().positive().max(100).nullish(),
  clickUrl: z
    .string()
    .url()
    .max(1000)
    .refine((u) => /^https?:\/\//i.test(u), 'http(s) havola'),
  budgetUzs: z.number().int().min(0).nullish(),
  priority: z.number().int().min(0).max(100).default(0),
});
export const adCampaignUpsertSchema = adCampaignFieldsSchema
  .refine((v) => new Date(v.endsAt) > new Date(v.startsAt), {
    message: 'endsAt > startsAt',
    path: ['endsAt'],
  })
  .refine((v) => v.targeting.ageMax >= v.targeting.ageMin, {
    message: 'ageMax >= ageMin',
    path: ['targeting', 'ageMax'],
  });
export type AdCampaignUpsert = z.infer<typeof adCampaignUpsertSchema>;

export const adCreativeSchema = z.object({
  id: z.string(),
  campaignId: z.string(),
  name: z.string(),
  format: z.enum(AD_CREATIVE_FORMATS),
  placements: z.array(z.enum(AD_PLACEMENTS)),
  status: z.enum(['draft', 'in_review', 'approved', 'rejected', 'archived']),
  title: z.string().nullable(),
  body: z.string().nullable(),
  clickUrl: z.string().nullable(),
  assetId: z.string().nullable(),
  durationMs: z.number().int().nullable(),
  skippableAfterMs: z.number().int().nullable(),
  locale: z.string().nullable(),
  weight: z.number().int(),
  /**
   * Fayl holati (W34): `pending_upload` | `uploaded` | `processing` | `ready` | `failed`. Video kreativ worker'da
   * HLS'ga aylantiriladi — tasdiqlash faqat `ready` (HLS tayyor) bo'lganda. `assetError` — rad etilgan fayl kodi.
   */
  assetStatus: z.string().nullable().optional(),
  assetError: z.string().nullable().optional(),
});
export type AdCreativeView = z.infer<typeof adCreativeSchema>;
/** Video kreativ faqat `video_preroll` joylashuvida; `video_preroll` faqat video kreativ uchun (W34). */
export function adCreativePlacementsValid(
  format: (typeof AD_CREATIVE_FORMATS)[number],
  placements: readonly string[],
): boolean {
  const pre = placements.includes('video_preroll');
  return format === 'video' ? pre && placements.length === 1 : !pre;
}
export const adCreativeUpsertSchema = z.object({
  name: z.string().min(2).max(200),
  format: z.enum(AD_CREATIVE_FORMATS),
  placements: z.array(z.enum(AD_PLACEMENTS)).min(1).max(6),
  title: z.string().max(120).nullish(),
  body: z.string().max(500).nullish(),
  clickUrl: z
    .string()
    .url()
    .max(1000)
    .refine((u) => /^https?:\/\//i.test(u), 'http(s) havola')
    .nullish(),
  assetId: z.string().uuid().nullish(),
  durationMs: z.number().int().min(1000).max(120_000).nullish(),
  skippableAfterMs: z.number().int().min(0).max(120_000).nullish(),
  locale: z.enum(LOCALES).nullish(),
  weight: z.number().int().min(1).max(100).default(1),
  status: z.enum(['draft', 'in_review', 'approved', 'rejected', 'archived']).default('draft'),
});
export const adCreativeUploadSchema = z.object({
  filename: z.string().min(1).max(255),
  contentType: z.string().min(3).max(100),
  sizeBytes: z.number().int().positive(),
});

export const adStatsSchema = z.object({
  campaignId: z.string(),
  impressions: z.number().int(),
  clicks: z.number().int(),
  completed: z.number().int(),
  /** O'tkazib yuborilgan video/audio reklamalar (W34). */
  skipped: z.number().int().default(0),
  uniqueUsers: z.number().int(),
  ctr: z.number(),
  /** Yakunlanish ulushi (completed / impressions), video reklama uchun asosiy ko'rsatkich (W34). */
  completionRate: z.number().default(0),
  series: z.array(
    z.object({ date: z.string(), impressions: z.number().int(), clicks: z.number().int() }),
  ),
  byCreative: z.array(
    z.object({
      creativeId: z.string(),
      name: z.string(),
      impressions: z.number().int(),
      clicks: z.number().int(),
      format: z.enum(AD_CREATIVE_FORMATS).optional(),
      completed: z.number().int().default(0),
      skipped: z.number().int().default(0),
    }),
  ),
});
export type AdStats = z.infer<typeof adStatsSchema>;

// ---------------------------------------------------------------- push kampaniyalar

export const PUSH_SEGMENTS = ['all', 'free', 'premium', 'inactive7', 'artists'] as const;
export const pushCampaignRowSchema = z.object({
  id: z.string(),
  title: z.string(),
  body: z.string(),
  segment: z.enum(PUSH_SEGMENTS),
  status: z.enum(['draft', 'scheduled', 'sent']),
  sendAt: z.string(),
  reach: z.number().int(),
  opened: z.number().int(),
});
export type PushCampaignRow = z.infer<typeof pushCampaignRowSchema>;

const localizedText = (max: number) =>
  z
    .object(
      Object.fromEntries(LOCALES.map((l) => [l, z.string().max(max)])) as Record<
        (typeof LOCALES)[number],
        z.ZodString
      >,
    )
    .refine((v) => v['uz-Latn'].trim().length > 0, {
      message: 'uz-Latn majburiy',
      path: ['uz-Latn'],
    });

export const pushAudienceSchema = z.object({
  segment: z.enum(PUSH_SEGMENTS),
  locales: z.array(z.enum(LOCALES)).max(4).default([]),
  platforms: z
    .array(z.enum(['ios', 'android', 'web']))
    .max(3)
    .default([]),
  plans: z.array(z.enum(PLAN_CODES)).max(5).default([]),
  inactiveDays: z.number().int().min(1).max(365).nullish(),
});
export const CAMPAIGN_CHANNELS = ['push', 'telegram'] as const;
export type CampaignChannel = (typeof CAMPAIGN_CHANNELS)[number];
export const pushCampaignUpsertSchema = z.object({
  name: z.string().min(2).max(200),
  title: localizedText(80),
  body: localizedText(500),
  deepLink: z
    .string()
    .max(255)
    .regex(/^(zornavo:\/\/|https:\/\/)[\w\-./?=&%#:]+$/, 'zornavo:// yoki https:// havola')
    .nullish(),
  audience: pushAudienceSchema,
  /** Berilmasa — push. Ilova ichidagi inbox'ga doim tushadi. */
  channels: z.array(z.enum(CAMPAIGN_CHANNELS)).min(1).max(2).optional(),
  scheduledAt: z.string().datetime().nullish(),
});
export type PushCampaignUpsert = z.infer<typeof pushCampaignUpsertSchema>;
export const pushCampaignDetailSchema = z.object({
  id: z.string(),
  name: z.string(),
  title: z.record(z.string(), z.string()),
  body: z.record(z.string(), z.string()),
  deepLink: z.string().nullable(),
  audience: pushAudienceSchema,
  /** Tanlangan kanallar (`in_app` doim yuboriladi — bu yerda koʻrsatilmaydi). */
  channels: z.array(z.string()).optional(),
  status: z.string(),
  scheduledAt: z.string().nullable(),
  sentAt: z.string().nullable(),
  stats: z.object({
    targeted: z.number().int(),
    sent: z.number().int(),
    delivered: z.number().int(),
    opened: z.number().int(),
    failed: z.number().int(),
  }),
});
export type PushCampaignDetail = z.infer<typeof pushCampaignDetailSchema>;
export const pushPreviewSchema = z.object({
  audienceSize: z.number().int(),
  tokens: z.number().int(),
  /** Telegram botni ulagan VA yangiliklarga rozi bo'lgan foydalanuvchilar. */
  telegram: z.number().int(),
  byLocale: z.record(z.string(), z.number().int()),
  byPlatform: z.record(z.string(), z.number().int()),
});

// ---------------------------------------------------------------- tizim

export const serviceHealthSchema = z.object({
  name: z.string(),
  status: z.enum(['healthy', 'degraded', 'down', 'not_configured']),
  latencyMs: z.number(),
  uptime: z.number(),
  detail: z.string().nullable().optional(),
});
export const queueStatSchema = z.object({
  name: z.string(),
  waiting: z.number().int(),
  active: z.number().int(),
  failed: z.number().int(),
  delayed: z.number().int().optional(),
  completed: z.number().int().optional(),
  workers: z.number().int(),
});
export const failedJobSchema = z.object({
  id: z.string(),
  queue: z.string(),
  target: z.string(),
  error: z.string(),
  attempts: z.number().int(),
  failedAt: z.string(),
});
export const smsStatSchema = z.object({
  provider: z.string(),
  deliveryRate: z.number(),
  sent24h: z.number().int(),
  balanceUzs: z.number().nullable(),
  status: z.enum(['healthy', 'degraded', 'down']),
});
export const storageStatSchema = z.object({
  bucket: z.string(),
  bytes: z.number(),
  objects: z.number().int(),
  costUsd: z.number().nullable(),
});

export const featureFlagUpsertSchema = z.object({
  key: z.string().regex(/^[a-z0-9_.-]{2,80}$/),
  description: z.string().max(500).default(''),
  enabled: z.boolean(),
  /** Ochiq `GET /flags` da ko'rinadimi (SEC2-N13). Standart — false. */
  public: z.boolean().default(false),
  rolloutPercent: z.number().int().min(0).max(100),
  targeting: z.object({
    platforms: z.array(z.enum(DEVICE_TYPES)).max(3).default([]),
    locales: z.array(z.enum(LOCALES)).max(4).default([]),
    plans: z.array(z.enum(PLAN_CODES)).max(5).default([]),
    roles: z.array(z.string().max(32)).max(10).default([]),
    userIds: z.array(z.string().uuid()).max(500).default([]),
    minAppVersion: z
      .string()
      .regex(/^\d+\.\d+\.\d+$/)
      .nullish(),
  }),
});
export const featureFlagPatchSchema = partialPatch(featureFlagUpsertSchema).omit({ key: true });

/** Mijozlar uchun: `GET /flags?platform=ios&appVersion=1.2.0` → `{ flags: { key: boolean } }` (ochiq, foydalanuvchi bo'lsa shaxsiy). */
export const flagsEvaluateQuerySchema = z.object({
  platform: z.enum(['ios', 'android', 'web', 'desktop']).optional(),
  appVersion: z
    .string()
    .regex(/^\d+\.\d+\.\d+$/)
    .optional(),
  locale: z.enum(LOCALES).optional(),
  deviceId: z.string().uuid().optional(),
});
export const flagsEvaluateResponseSchema = z.object({ flags: z.record(z.string(), z.boolean()) });

export const appVersionGateSchema = z.object({
  platform: z.enum(['ios', 'android', 'web', 'desktop']),
  minSupported: z.string(),
  latest: z.string().nullable(),
  forceUpdate: z.boolean(),
  updateRequired: z.boolean(),
  updateAvailable: z.boolean(),
  storeUrl: z.string().nullable(),
});
export type AppVersionGate = z.infer<typeof appVersionGateSchema>;
export const appVersionUpsertSchema = z.object({
  platform: z.enum(['ios', 'android', 'web', 'desktop']),
  minSupported: z.string().regex(/^\d+\.\d+\.\d+$/),
  latest: z.string().regex(/^\d+\.\d+\.\d+$/),
  forceUpdate: z.boolean().default(false),
  storeUrl: httpUrlSchema.pipe(z.string().max(500)).nullish(),
  releaseNotes: z.string().max(2000).nullish(),
});

// ---------------------------------------------------------------- analitika

export const analyticsOverviewSchema = z.object({
  realtime: z.number().int(),
  dau: z.array(
    z.object({
      date: z.string(),
      dau: z.number().int(),
      wau: z.number().int(),
      mau: z.number().int(),
    }),
  ),
  cohorts: z.array(
    z.object({ cohort: z.string(), size: z.number().int(), weeks: z.array(z.number()) }),
  ),
  funnel: z.array(z.object({ step: z.string(), value: z.number().int() })),
  topSearches: z.array(z.object({ query: z.string(), count: z.number().int() })),
  zeroSearches: z.array(z.object({ query: z.string(), count: z.number().int() })),
  regions: z.array(z.object({ name: z.string(), users: z.number().int() })),
  platforms: z.array(z.object({ label: z.string(), value: z.number() })),
  generatedAt: z.string(),
});
export type AnalyticsOverview = z.infer<typeof analyticsOverviewSchema>;

export const dashboardSummarySchema = z.object({
  kpis: z.object({
    dau: z.number().int(),
    mau: z.number().int(),
    playsToday: z.number().int(),
    newUsersToday: z.number().int(),
    activeSubscriptions: z.number().int(),
    revenue30dMinor: minorAmountSchema,
  }),
  pending: z.object({
    moderation: z.number().int(),
    approvals: z.number().int(),
    reports: z.number().int(),
    tickets: z.number().int(),
    fraud: z.number().int(),
    failedJobs: z.number().int(),
  }),
  playsSeries: z.array(
    z.object({ date: z.string(), plays: z.number().int(), activeUsers: z.number().int() }),
  ),
  generatedAt: z.string(),
});
export type DashboardSummary = z.infer<typeof dashboardSummarySchema>;

// ---------------------------------------------------------------- xavfsizlik

export const adminAccountRowSchema = z.object({
  id: z.string(),
  displayName: z.string(),
  email: z.string(),
  phone: z.string().nullable(),
  roleIds: z.array(z.string()),
  totp: z.boolean(),
  lastLoginAt: z.string().nullable(),
  status: z.enum(['active', 'inactive']),
});
export const adminRoleUpsertSchema = z.object({
  code: z
    .string()
    .regex(/^[a-z][a-z0-9_]{2,40}$/)
    .optional(),
  name: z.string().min(2).max(60),
  description: z.string().max(200).default(''),
  permissions: z.array(z.enum(ADMIN_PERMISSIONS)).max(ADMIN_PERMISSIONS.length),
});
export const roleGrantSchema = z.object({
  userId: z.string().uuid(),
  roleId: z.string().uuid(),
  reason: z.string().max(500).optional(),
});
export const adminCreateSchema = z
  .object({
    userId: z.string().uuid().optional(),
    phone: z
      .string()
      .regex(/^\+998\d{9}$/)
      .optional(),
    email: z.string().email().optional(),
    roleIds: z.array(z.string().uuid()).min(1).max(10),
    reason: z.string().max(500).optional(),
  })
  .refine((v) => v.userId || v.phone || v.email, { message: 'userId, phone yoki email kerak' });
export const loginEventSchema = z.object({
  id: z.string(),
  admin: z.string(),
  ip: z.string(),
  location: z.string(),
  device: z.string(),
  result: z.enum(['success', 'failed']),
  reason: z.string().nullable(),
  at: z.string(),
});
export const ipAllowlistRowSchema = z.object({
  id: z.string().optional(),
  cidr: z.string(),
  label: z.string(),
});
export const ipAllowlistChangeSchema = z.object({
  op: z.enum(['add', 'remove']),
  cidr: z.string().max(64),
  label: z.string().max(80).default(''),
  reason: z.string().max(500).optional(),
});
export const auditSearchQuerySchema = z.object({
  q: z.string().max(100).optional(),
  action: z.string().max(100).optional(),
  entityType: z.string().max(64).optional(),
  entityId: z.string().max(128).optional(),
  actorUserId: z.string().uuid().optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  before: z.string().datetime().optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});
