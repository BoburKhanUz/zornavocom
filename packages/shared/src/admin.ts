/**
 * Admin panel uchun API kontraktlari: ruxsatlar, moderatsiya, sozlamalar, moliya, reklama, xavfsizlik.
 * UI ruxsatlarga qarab bo'limlarni yashiradi, lekin haqiqiy tekshiruv API'da.
 */
import { z } from 'zod';
import { APP_PROMO_DEFAULT, appPromoSchema } from './contracts/app-promo';
import { httpUrlSchema } from './http-url';
import {
  ADMIN_PERMISSIONS,
  CONTENT_STATUSES,
  LOCALES,
  PAYMENT_PROVIDERS,
  PLAN_CODES,
  SMS_PROVIDERS,
  type AdminPermission,
} from './enums';
import {
  APPROVAL_STATUSES,
  BILLING_PERIODS,
  HOME_SECTION_TYPES,
  ROYALTY_PERIOD_STATUSES,
} from './domain-enums';

// ---------- Ruxsatlar ----------
// ADMIN_PERMISSIONS / AdminPermission — `./enums` da (API guard'lari, seed va UI uchun yagona ro'yxat).

/**
 * Tizim (o'rnatilgan) admin rollari — API seed (`admin_roles.is_system = true`) va admin UI shu ro'yxatdan foydalanadi.
 * `super_admin` DB'da `grants_all = true` (ruxsatlar ro'yxati shart emas, lekin UI uchun hammasi ko'rsatiladi).
 */
export const BUILTIN_ADMIN_ROLES = [
  'super_admin',
  'admin',
  'moderator',
  'catalog_editor',
  'finance',
  'support',
  'marketing',
] as const;
export type BuiltinAdminRole = (typeof BUILTIN_ADMIN_ROLES)[number];

/** Faqat super admin'da bo'ladigan ruxsatlar (admin rollari va xavfsizlikni boshqarish). */
export const SUPER_ADMIN_ONLY_PERMISSIONS: readonly AdminPermission[] = [
  'roles.manage',
  'admins.manage',
  'security.manage',
  'integrations.manage',
];

/** O'rnatilgan rollar uchun standart ruxsatlar. Maxsus rollar admin panelda yaratiladi. */
export const DEFAULT_ROLE_PERMISSIONS: Record<BuiltinAdminRole, readonly AdminPermission[]> = {
  super_admin: ADMIN_PERMISSIONS,
  admin: ADMIN_PERMISSIONS.filter((p) => !SUPER_ADMIN_ONLY_PERMISSIONS.includes(p)),
  moderator: [
    'dashboard.view',
    'moderation.review',
    'moderation.takedown',
    'catalog.read',
    'users.read',
    'support.manage',
    'fraud.review',
    'copyright.manage',
  ],
  catalog_editor: [
    'dashboard.view',
    'catalog.read',
    'catalog.write',
    'catalog.merge',
    'catalog.import',
    'editorial.manage',
    'cms.manage',
  ],
  finance: [
    'dashboard.view',
    'analytics.view',
    'billing.read',
    'billing.refund',
    'plans.manage',
    'royalty.read',
    'royalty.calculate',
    'royalty.approve',
    'payouts.execute',
  ],
  support: ['dashboard.view', 'users.read', 'support.manage', 'privacy.manage', 'billing.read'],
  marketing: [
    'dashboard.view',
    'analytics.view',
    'ads.manage',
    'notifications.send',
    'editorial.manage',
    'cms.manage',
  ],
};

/** Ikki kishilik tasdiq (four-eyes) talab qilinadigan amallar. */
export const FOUR_EYES_ACTIONS = [
  'roles.grant',
  'royalties.approve',
  'payouts.export',
  'payouts.request',
  'settings.update',
  'admins.create',
  'ip_allowlist.update',
  'integrations.update',
  'staff.mfa_reset',
  'takedown.restore',
  'admins.deactivate_super',
  'presale.restore',
] as const;
export type FourEyesAction = (typeof FOUR_EYES_ACTIONS)[number];
/**
 * To'rt ko'z talab qilinadigan `settings` kalitlari: `PUT /admin/settings/:key` darhol qo'llamaydi — `settings.update`
 * tasdiq so'rovi yaratadi (202). Qolgan kalitlar darhol qo'llanadi (200). API va admin panel (mock) shu ro'yxatdan foydalanadi.
 */
export const FOUR_EYES_SETTING_KEYS = [
  'sms_daily_budget',
  'sms_providers_order',
  'otp_captcha_mode',
  'otp_captcha_ip_threshold',
  'otp_limits',
  'otp_allowed_phone_prefixes',
  'password_max_failed_attempts',
  'free_skip_limit_per_hour',
  'free_shuffle_only',
  'welcome_trial_days',
  'ad_frequency_tracks',
  'video_ad_every_n_views',
  'video_ad_skippable_after_sec',
  'ads_enabled',
  'all_free_mode',
  'guest_access_web',
  'guest_access_mobile',
  'platform_share_bps',
  'platform_share_notice_days',
  'payment_fees_bps',
  'revenue_tax',
  'payout_min_amount_minor',
  'subscription_grace_days',
  'admin_ip_allowlist_enabled',
  'presale_commission_percent',
  'presale_payout_hold_days_apple',
  'presale_payout_hold_days_google',
] as const;
export const isFourEyesSettingKey = (key: string): boolean =>
  (FOUR_EYES_SETTING_KEYS as readonly string[]).includes(key);

export const adminRoleSchema = z.object({
  id: z.string(),
  name: z.string().min(2).max(60),
  description: z.string().max(200),
  builtin: z.boolean(),
  permissions: z.array(z.enum(ADMIN_PERMISSIONS)),
  memberCount: z.number().int(),
});
export type AdminRole = z.infer<typeof adminRoleSchema>;

export const adminMeSchema = z.object({
  id: z.string(),
  displayName: z.string(),
  /** Telefon orqali kirgan xodimda email bo'lmasligi mumkin — bo'sh satr. */
  email: z.union([z.string().email(), z.literal('')]),
  roleIds: z.array(z.string()),
  permissions: z.array(z.enum(ADMIN_PERMISSIONS)),
  totpEnabled: z.boolean(),
});
export type AdminMe = z.infer<typeof adminMeSchema>;

// ---------- Moderatsiya ----------
export const MODERATION_ITEM_TYPES = ['track', 'album', 'video', 'comment', 'profile'] as const;
export type ModerationItemType = (typeof MODERATION_ITEM_TYPES)[number];

export const REJECTION_REASONS = [
  'low_audio_quality',
  'cover_low_resolution',
  'cover_inappropriate',
  'metadata_incorrect',
  'copyright_infringement',
  'duplicate',
  'explicit_not_marked',
  'offensive_content',
  'spam',
  'other',
] as const;
export type RejectionReason = (typeof REJECTION_REASONS)[number];

export const metadataDiffSchema = z.array(
  z.object({ field: z.string(), before: z.string().nullable(), after: z.string().nullable() }),
);

export const moderationItemSchema = z.object({
  id: z.string(),
  type: z.enum(MODERATION_ITEM_TYPES),
  title: z.string(),
  subtitle: z.string(),
  submittedBy: z.string(),
  /** I-10: yuborgan foydalanuvchi (artist nomidan alohida). */
  submittedByUser: z.string().nullable().optional(),
  submittedAt: z.string(),
  /** I-10: reliz turi (single/ep/album/compilation). */
  releaseType: z.enum(['single', 'ep', 'album', 'compilation']).nullable().optional(),
  priority: z.enum(['normal', 'high']),
  coverUrl: z.string().nullable(),
  audioUrl: z.string().nullable(),
  /** Yuklangan klip: `null` — hali tayyor emas; maydon yo'q — yuklangan klip emas. */
  videoUrl: z.string().nullable().optional(),
  durationSec: z.number().nullable(),
  explicit: z.boolean(),
  body: z.string().nullable().describe('izoh yoki bio matni — oddiy matn'),
  diff: metadataDiffSchema,
  checks: z.array(
    z.object({ code: z.string(), status: z.enum(['pass', 'warn', 'fail']), detail: z.string() }),
  ),
  autoApproveEligible: z.boolean(),
});
export type ModerationItem = z.infer<typeof moderationItemSchema>;

export const moderationDecisionSchema = z.object({
  itemIds: z.array(z.string()).min(1),
  decision: z.enum(['approve', 'reject']),
  reason: z.enum(REJECTION_REASONS).optional(),
  note: z.string().max(1000).optional(),
});
export type ModerationDecision = z.infer<typeof moderationDecisionSchema>;

// ---------- Katalog ----------
export const localizedNameSchema = z.object(
  Object.fromEntries(LOCALES.map((l) => [l, z.string().min(1).max(80)])) as Record<
    (typeof LOCALES)[number],
    z.ZodString
  >,
);
export type LocalizedName = z.infer<typeof localizedNameSchema>;

export const genreSchema = z.object({
  id: z.string(),
  slug: z.string(),
  names: localizedNameSchema,
  trackCount: z.number().int(),
  active: z.boolean(),
});
export type Genre = z.infer<typeof genreSchema>;

export const homeBannerSchema = z.object({
  id: z.string(),
  title: localizedNameSchema,
  imageUrl: z.string().nullable(),
  targetUrl: z.string(),
  startsAt: z.string(),
  endsAt: z.string().nullable(),
  locales: z.array(z.enum(LOCALES)),
  active: z.boolean(),
});
export type HomeBanner = z.infer<typeof homeBannerSchema>;

/**
 * Admin bosh sahifa tartibi muharriri uchun bo'lim konfiguratsiyasi (`home_layout_sections` jadvali).
 * Tinglovchiga qaytadigan tayyor bo'lim — `homeSectionSchema` (api-schemas) — bu boshqa narsa.
 */
export const adminHomeSectionConfigSchema = z.object({
  id: z.string(),
  type: z.enum(HOME_SECTION_TYPES),
  title: localizedNameSchema,
  locales: z.array(z.enum(LOCALES)),
  visible: z.boolean(),
  startsAt: z.string().nullable(),
  endsAt: z.string().nullable(),
});
export type AdminHomeSectionConfig = z.infer<typeof adminHomeSectionConfigSchema>;

export const editHistoryEntrySchema = z.object({
  id: z.string(),
  entityType: z.enum(['artist', 'album', 'track']),
  entityId: z.string(),
  entityTitle: z.string(),
  actor: z.string(),
  at: z.string(),
  diff: metadataDiffSchema,
});

// ---------- Tariflar ----------
/** Admin UI tarif narxi uchun taklif qiladigan davrlar (BILLING_PERIODS ichidan). */
export const PLAN_UI_BILLING_PERIODS = [
  'month',
  'year',
] as const satisfies readonly (typeof BILLING_PERIODS)[number][];
export const planSchema = z.object({
  code: z.enum(PLAN_CODES),
  name: localizedNameSchema,
  maxMembers: z.number().int().min(1).max(6),
  trialDays: z.number().int().min(0).max(90),
  /** DB `BillingPeriod` to'liq ro'yxati; admin UI hozircha faqat `PLAN_UI_BILLING_PERIODS` ni taklif qiladi. */
  prices: z.array(
    z.object({ period: z.enum(BILLING_PERIODS), amountUzs: z.number().int().min(0) }),
  ),
  active: z.boolean(),
});
export type Plan = z.infer<typeof planSchema>;

export const promoCodeSchema = z.object({
  code: z.string().regex(/^[A-Z0-9_-]{4,24}$/, 'Faqat katta harf, raqam, _ va -'),
  discountPercent: z.number().int().min(1).max(100),
  plans: z.array(z.enum(PLAN_CODES)),
  maxRedemptions: z.number().int().positive().nullable(),
  redemptions: z.number().int(),
  expiresAt: z.string().nullable(),
  active: z.boolean(),
});
export type PromoCode = z.infer<typeof promoCodeSchema>;

// ---------- To'lovlar va royalti ----------
export const transactionSchema = z.object({
  id: z.string(),
  provider: z.enum(PAYMENT_PROVIDERS),
  providerTxnId: z.string(),
  userName: z.string(),
  plan: z.enum(PLAN_CODES),
  amountUzs: z.number().int(),
  status: z.enum(['succeeded', 'failed', 'pending', 'refunded']),
  createdAt: z.string(),
  errorCode: z.string().nullable(),
});
export type Transaction = z.infer<typeof transactionSchema>;

/** Royalti davri (`royalty_periods`); holat — DB `RoyaltyPeriodStatus`. UI bosqichi (tasdiq kutilmoqda) approval so'rovidan olinadi. */
export const royaltyPeriodSchema = z.object({
  id: z.string(),
  period: z.string(),
  grossUzs: z.number(),
  platformSharePercent: z.number(),
  poolUzs: z.number(),
  countedStreams: z.number().int(),
  excludedStreams: z.number().int(),
  status: z.enum(ROYALTY_PERIOD_STATUSES),
  preparedBy: z.string().nullable(),
  approvedBy: z.string().nullable(),
});
export type RoyaltyPeriod = z.infer<typeof royaltyPeriodSchema>;

// ---------- Reklama ----------
export const AD_TYPES = ['banner', 'video', 'player_cover', 'audio'] as const;
export const DEVICE_TYPES = ['android', 'ios', 'web'] as const;
export const adCampaignSchema = z.object({
  id: z.string(),
  name: z.string().min(2).max(120),
  advertiser: z.string().min(2).max(120),
  type: z.enum(AD_TYPES),
  status: z.enum(['draft', 'scheduled', 'active', 'paused', 'ended']),
  startsAt: z.string(),
  endsAt: z.string(),
  targeting: z.object({
    languages: z.array(z.enum(LOCALES)),
    cities: z.array(z.string()),
    ageMin: z.number().int().min(13).max(99),
    ageMax: z.number().int().min(13).max(99),
    devices: z.array(z.enum(DEVICE_TYPES)),
  }),
  frequencyEveryNTracks: z.number().int().min(1).max(50),
  dailyCap: z.number().int().positive().nullable(),
  clickUrl: httpUrlSchema,
  stats: z.object({
    impressions: z.number().int(),
    clicks: z.number().int(),
    completed: z.number().int(),
  }),
});
export type AdCampaign = z.infer<typeof adCampaignSchema>;

// ---------- Bildirishnomalar ----------
export const notificationComposeSchema = z.object({
  channel: z.enum(['push', 'email', 'telegram']),
  audience: z.enum(['all', 'segment']),
  segment: z
    .object({
      locales: z.array(z.enum(LOCALES)),
      plans: z.array(z.enum(PLAN_CODES)),
      cities: z.array(z.string()),
      inactiveDays: z.number().int().min(0).optional(),
    })
    .optional(),
  title: z.string().min(1).max(80),
  body: z.string().min(1).max(500),
  deepLink: z.string().max(255).optional(),
  scheduledAt: z.string().nullable(),
});
export type NotificationCompose = z.infer<typeof notificationComposeSchema>;

// ---------- Sozlamalar ----------
/**
 * Bosh sahifa eʼlon banneri. Oʻchiq banner matnlari boʻsh boʻlishi mumkin (forma 4 til maydonini doim yuboradi);
 * yoqilganda kamida uz-Latn matni shart — boshqa tillar boʻsh boʻlsa uz-Latn koʻrsatiladi (`announcementText`).
 */
export const ANNOUNCEMENT_TEXT_REQUIRED = 'ANNOUNCEMENT_TEXT_REQUIRED';
export const announcementSettingsSchema = z
  .object({
    enabled: z.boolean(),
    text: z.object(
      Object.fromEntries(LOCALES.map((l) => [l, z.string().max(80).optional()])) as Record<
        (typeof LOCALES)[number],
        z.ZodOptional<z.ZodString>
      >,
    ),
    tone: z.enum(['info', 'warning']),
  })
  .superRefine((a, ctx) => {
    if (a.enabled && !a.text['uz-Latn']?.trim())
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['text', 'uz-Latn'],
        message: ANNOUNCEMENT_TEXT_REQUIRED,
      });
  });
export type AnnouncementSettings = z.infer<typeof announcementSettingsSchema>;

/** Banner matni berilgan tilda; boʻsh boʻlsa — uz-Latn (asosiy til). */
export function announcementText(
  a: Pick<AnnouncementSettings, 'text'>,
  locale: (typeof LOCALES)[number],
): string {
  return a.text[locale]?.trim() || a.text['uz-Latn']?.trim() || '';
}

export const platformSettingsSchema = z.object({
  allFree: z.boolean().describe('"hamma bepul" rejimi'),
  skipLimitPerHour: z.number().int().min(0).max(100).describe('0 = cheksiz'),
  /** Bepul tarif: to'plamlarda faqat aralash ijro (`free_shuffle_only`). */
  freeShuffleOnly: z.boolean().default(true),
  /** Xush kelibsiz Premium sinovi, kun (`welcome_trial_days`, 0 — o'chiq). */
  welcomeTrialDays: z.number().int().min(0).max(365).default(30),
  adFrequencyEveryNTracks: z.number().int().min(1).max(50),
  /** Video pre-roll: har N-HLS klip ko'rishida (0 — o'chiq); `video_ad_every_n_views` (W34). */
  videoAdEveryNViews: z.number().int().min(0).max(100).default(3),
  /** Video reklamani necha soniyadan keyin o'tkazish mumkin; `video_ad_skippable_after_sec` (W34). */
  videoAdSkippableAfterSec: z.number().int().min(0).max(60).default(5),
  minPlaySeconds: z.number().int().min(5).max(120),
  smsProvidersOrder: z.array(z.enum(SMS_PROVIDERS)).min(1),
  supportedLocales: z.array(z.enum(LOCALES)).min(1),
  defaultLocale: z.enum(LOCALES),
  platformSharePercent: z.number().min(0).max(100),
  /** To'lov tizimi komissiyasi, % (`payment_fees_bps`); 0 — kiritilmagan. */
  paymentFeePercents: z.object({
    click: z.number().min(0).max(50),
    payme: z.number().min(0).max(50),
    uzum: z.number().min(0).max(50),
    card: z.number().min(0).max(50),
    app_store: z.number().min(0).max(50),
    google_play: z.number().min(0).max(50),
  }),
  /** Tushum solig'i (`revenue_tax`). */
  revenueTaxMode: z.enum(['none', 'vat_included', 'turnover']),
  revenueTaxPercent: z.number().min(0).max(50),
  minPayoutUzs: z.number().int().min(0),
  maintenanceMode: z.boolean(),
  maintenanceMessage: z.string().max(300),
  /** Mehmonlar web saytdan foydalana oladimi (`guest_access_web`). `false` — faqat akkaunt bilan. */
  guestAccessWeb: z.boolean().default(true),
  /** Mehmonlar mobil ilovadan foydalana oladimi (`guest_access_mobile`). `false` — faqat akkaunt bilan. */
  guestAccessMobile: z.boolean().default(true),
  /** Admin panelda muhim amal oldidan parol/2FA kodini qayta so'rash (`admin_step_up_enabled`). */
  adminStepUp: z.boolean().default(false),
  /** Kirish kodi avval Telegram botga (`otp_telegram_first`). */
  otpTelegramFirst: z.boolean().default(true),
  /** San'atkorga haftalik hisobot (`artist_weekly_report_enabled`). */
  artistWeeklyReport: z.boolean().default(true),
  /** Saytdagi "Ilovani yuklab oling" taklifi (`app_promo`). */
  appPromo: appPromoSchema.default(APP_PROMO_DEFAULT),
  minAppVersion: z.object({ ios: z.string(), android: z.string() }),
  forceUpdate: z.boolean(),
  announcement: announcementSettingsSchema,
});
export type PlatformSettings = z.infer<typeof platformSettingsSchema>;

// ---------- Funksiya bayroqlari ----------
export const featureFlagSchema = z.object({
  key: z.string().regex(/^[a-z0-9_.-]+$/),
  description: z.string(),
  enabled: z.boolean(),
  /** Ochiq `GET /flags` da ko'rinadimi (SEC2-N13). */
  public: z.boolean().optional(),
  rolloutPercent: z.number().int().min(0).max(100),
  targeting: z.object({
    platforms: z.array(z.enum(DEVICE_TYPES)),
    locales: z.array(z.enum(LOCALES)),
    plans: z.array(z.enum(PLAN_CODES)),
  }),
  updatedAt: z.string(),
});
export type FeatureFlag = z.infer<typeof featureFlagSchema>;

// ---------- Qo'llab-quvvatlash, maxfiylik, firibgarlik, mualliflik ----------
export const supportTicketSchema = z.object({
  id: z.string(),
  subject: z.string(),
  category: z.enum(['feedback', 'complaint', 'payment', 'account', 'content', 'bug']),
  status: z.enum(['open', 'pending', 'resolved', 'closed']),
  priority: z.enum(['low', 'normal', 'high']),
  userName: z.string(),
  assignee: z.string().nullable(),
  createdAt: z.string(),
  messages: z.array(
    z.object({
      from: z.enum(['user', 'agent']),
      author: z.string(),
      body: z.string(),
      at: z.string(),
    }),
  ),
});
export type SupportTicket = z.infer<typeof supportTicketSchema>;

export const privacyRequestSchema = z.object({
  id: z.string(),
  type: z.enum(['export', 'delete']),
  userName: z.string(),
  requestedAt: z.string(),
  dueAt: z.string(),
  status: z.enum(['new', 'in_progress', 'completed', 'rejected']),
});

export const fraudFlagSchema = z.object({
  id: z.string(),
  pattern: z.enum(['device_farm', 'ip_cluster', 'looping', 'short_plays', 'new_accounts_burst']),
  trackTitle: z.string(),
  artistName: z.string(),
  suspiciousStreams: z.number().int(),
  devices: z.number().int(),
  ips: z.number().int(),
  score: z.number().min(0).max(100),
  detectedAt: z.string(),
  status: z.enum(['open', 'excluded', 'dismissed']),
});
export type FraudFlag = z.infer<typeof fraudFlagSchema>;

export const takedownRequestSchema = z.object({
  id: z.string(),
  claimant: z.string(),
  contentTitle: z.string(),
  contentOwner: z.string(),
  basis: z.string(),
  receivedAt: z.string(),
  status: z.enum(['received', 'content_hidden', 'disputed', 'upheld', 'rejected']),
});

// ---------- Xavfsizlik ----------
export const auditLogEntrySchema = z.object({
  id: z.string(),
  at: z.string(),
  actor: z.string(),
  action: z.string(),
  target: z.string(),
  ip: z.string(),
  details: z.string(),
});
export type AuditLogEntry = z.infer<typeof auditLogEntrySchema>;

export const approvalRequestSchema = z.object({
  id: z.string(),
  /** API kelajakda yangi amallar qo'shishi mumkin, shuning uchun erkin satr. */
  action: z.union([z.enum(FOUR_EYES_ACTIONS), z.string()]),
  summary: z.string(),
  entityType: z.string().nullable().optional(),
  entityId: z.string().nullable().optional(),
  payload: z.unknown().optional(),
  requestedBy: z.string(),
  requestedAt: z.string(),
  requestReason: z.string().nullable().optional(),
  status: z.enum(APPROVAL_STATUSES),
  decidedBy: z.string().nullable(),
  decidedAt: z.string().nullable().optional(),
  decisionNote: z.string().nullable().optional(),
  executedAt: z.string().nullable().optional(),
  /** I-2: yagona super admin o'zi tasdiqlagan (bootstrap). */
  bootstrap: z.boolean().optional(),
});
export type ApprovalRequest = z.infer<typeof approvalRequestSchema>;

export const ipAllowlistEntrySchema = z.object({
  cidr: z
    .string()
    .regex(/^(\d{1,3}\.){3}\d{1,3}(\/\d{1,2})?$/, 'IPv4 yoki CIDR, masalan 213.230.64.0/24'),
  label: z.string().max(80),
});

export const contentStatusListSchema = z.array(z.enum(CONTENT_STATUSES));

export type EditHistoryEntry = z.infer<typeof editHistoryEntrySchema>;
export type PrivacyRequest = z.infer<typeof privacyRequestSchema>;
export type TakedownRequest = z.infer<typeof takedownRequestSchema>;
