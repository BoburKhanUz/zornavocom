/**
 * Royalti (admin) API kontraktlari: davrlar, hisob run'lari, hisobotlar, hold'lar, balanslar, to'lov eksporti.
 * Pul — minor birlik (tiyin) **satr** ko'rinishida (`"123456"`, BigInt JSON'da yo'qolmasin); ko'rsatishda / 100.
 * Tasdiq oqimi: POST runs → (worker) completed → POST runs/:id/request-approval → boshqa admin
 * POST /admin/approval-requests/:id/approve (royalty.approve) → ledger → POST payouts/request-export →
 * tasdiq (payouts.execute) → GET payout-batches/:id/csv → POST payout-batches/:id/mark-paid.
 */
import { z } from 'zod';
import { REVENUE_SOURCES, ROYALTY_PERIOD_STATUSES, ROYALTY_RUN_STATUSES } from '../domain-enums';

export const minorAmountSchema = z.string().regex(/^-?\d+$/);
export const royaltyMonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'YYYY-MM');

export const royaltyRunSummarySchema = z.object({
  id: z.string(),
  periodId: z.string(),
  runNumber: z.number().int(),
  status: z.enum(ROYALTY_RUN_STATUSES),
  inputsHash: z.string(),
  config: z.object({
    platformShareBps: z.number().int(),
    minPlaySeconds: z.number().int(),
    fraudRulesVersion: z.string(),
    cutoffAt: z.string(),
  }),
  netRevenueMinor: minorAmountSchema,
  platformShareMinor: minorAmountSchema,
  poolMinor: minorAmountSchema,
  totalCountedPlays: z.number(),
  totalHeldPlays: z.number(),
  roundingRemainderMinor: minorAmountSchema,
  statementCount: z.number().int(),
  errorMessage: z.string().nullable(),
  createdById: z.string().nullable(),
  createdAt: z.string(),
  completedAt: z.string().nullable(),
});
export type RoyaltyRunSummary = z.infer<typeof royaltyRunSummarySchema>;

export const royaltyRevenueInputSchema = z.object({
  id: z.string(),
  source: z.enum(REVENUE_SOURCES),
  description: z.string().nullable(),
  grossMinor: minorAmountSchema,
  feesMinor: minorAmountSchema,
  taxesMinor: minorAmountSchema,
  originalCurrency: z.string(),
  originalAmountMinor: minorAmountSchema.nullable(),
  fxRate: z.string(),
  createdAt: z.string(),
});
export type RoyaltyRevenueInputView = z.infer<typeof royaltyRevenueInputSchema>;

export const royaltyPeriodDetailSchema = z.object({
  id: z.string(),
  month: royaltyMonthSchema,
  status: z.enum(ROYALTY_PERIOD_STATUSES),
  approvedRunId: z.string().nullable(),
  approvedById: z.string().nullable(),
  approvedAt: z.string().nullable(),
  closedAt: z.string().nullable(),
  rangeStart: z.string(),
  rangeEnd: z.string(),
  revenueInputs: z.array(royaltyRevenueInputSchema),
  runs: z.array(royaltyRunSummarySchema),
  pendingApprovalId: z.string().nullable(),
});
export type RoyaltyPeriodDetail = z.infer<typeof royaltyPeriodDetailSchema>;

export const royaltyStatementSchema = z.object({
  id: z.string(),
  runId: z.string(),
  holderType: z.enum(['artist', 'label']),
  holderId: z.string(),
  holderName: z.string(),
  countedPlays: z.number(),
  heldPlays: z.number(),
  sharePpm: z.number().int(),
  /** Shu egaga qo'llangan platforma ulushi (bps). */
  platformShareBps: z.number().int(),
  amountMinor: minorAmountSchema,
  heldAmountMinor: minorAmountSchema,
  status: z.enum(['draft', 'final', 'void']),
});
export type RoyaltyStatementView = z.infer<typeof royaltyStatementSchema>;

export const royaltyStatementLineSchema = z.object({
  trackId: z.string(),
  trackTitle: z.string(),
  splitId: z.string().nullable(),
  shareBps: z.number().int(),
  countedPlays: z.number(),
  heldPlays: z.number(),
  premiumPlays: z.number(),
  amountMinor: minorAmountSchema,
  heldAmountMinor: minorAmountSchema,
});
export const royaltyStatementDetailSchema = royaltyStatementSchema.extend({
  lines: z.array(royaltyStatementLineSchema),
});
export type RoyaltyStatementDetail = z.infer<typeof royaltyStatementDetailSchema>;

export const royaltyTrackTotalSchema = z.object({
  trackId: z.string(),
  trackTitle: z.string(),
  countedPlays: z.number(),
  heldPlays: z.number(),
  excludedPlays: z.number(),
  premiumPlays: z.number(),
  amountMinor: minorAmountSchema,
});
export type RoyaltyTrackTotalView = z.infer<typeof royaltyTrackTotalSchema>;

export const royaltyRunDetailSchema = royaltyRunSummarySchema.extend({
  month: royaltyMonthSchema,
  statements: z.array(royaltyStatementSchema),
  tracks: z.array(royaltyTrackTotalSchema),
  nextCursor: z.string().nullable(),
});
export type RoyaltyRunDetail = z.infer<typeof royaltyRunDetailSchema>;

// ---------- Alohida platforma ulushi (artist/leybl kelishuvi) ----------
const holderRef = { holderType: z.enum(['artist', 'label']), holderId: z.string().uuid() };
export const platformShareQuerySchema = z.object(holderRef);
export const platformShareSetSchema = z.object({
  ...holderRef,
  /** null — standartga qaytish. */
  shareBps: z.number().int().min(0).max(10_000).nullable(),
  /** Qaysi oydan kuchga kiradi. */
  month: royaltyMonthSchema,
  note: z.string().trim().max(255).optional(),
});
export type PlatformShareSet = z.infer<typeof platformShareSetSchema>;
export const platformShareViewSchema = z.object({
  standardBps: z.number().int(),
  currentBps: z.number().int(),
  custom: z.boolean(),
  currentMonth: royaltyMonthSchema,
  nextMonth: royaltyMonthSchema,
  /** Oshirish eng erta shu oydan (oldindan xabar muddati hisobga olingan). */
  earliestRaiseMonth: royaltyMonthSchema,
  noticeDays: z.number().int(),
  /** Standart ulushning rejalashtirilgan o'zgarishlari. */
  standardUpcoming: z.array(z.object({ month: royaltyMonthSchema, shareBps: z.number().int() })),
  history: z.array(
    z.object({
      id: z.string(),
      month: royaltyMonthSchema,
      shareBps: z.number().int().nullable(),
      note: z.string().nullable(),
      createdAt: z.string(),
    }),
  ),
});
export type PlatformShareView = z.infer<typeof platformShareViewSchema>;
export const platformShareCurrentSchema = z.object({
  standardBps: z.number().int(),
  holders: z.array(z.object({ ...holderRef, shareBps: z.number().int() })),
});
export type PlatformShareCurrent = z.infer<typeof platformShareCurrentSchema>;

/** Kabinet: egasining hozirgi va oldindan e'lon qilingan ulushi. */
export const studioPlatformShareSchema = z.object({
  currentBps: z.number().int(),
  upcoming: z.array(z.object({ month: royaltyMonthSchema, shareBps: z.number().int() })),
});
export type StudioPlatformShare = z.infer<typeof studioPlatformShareSchema>;

/** Komissiyasi sozlanadigan to'lov tizimlari (`card` — Octo). */
export const PAYMENT_FEE_PROVIDERS = [
  'click',
  'payme',
  'uzum',
  'card',
  'app_store',
  'google_play',
] as const;
export type PaymentFeeProvider = (typeof PAYMENT_FEE_PROVIDERS)[number];
/** Tushumdan ushlanadigan soliq: QQS narx ichida yoki aylanma solig'i. */
export const REVENUE_TAX_MODES = ['none', 'vat_included', 'turnover'] as const;
export type RevenueTaxMode = (typeof REVENUE_TAX_MODES)[number];

// ---------- So'rovlar ----------
export const createRoyaltyPeriodSchema = z.object({ month: royaltyMonthSchema });
export const createRoyaltyRunSchema = z.object({
  /** true — API jarayonida darhol (kichik hajm, dev); standart — `royalty` navbatiga (worker). */
  inline: z.boolean().optional().default(false),
});
export const royaltyRevenueInputCreateSchema = z.object({
  source: z.enum(REVENUE_SOURCES),
  description: z.string().min(2).max(255),
  grossMinor: z.string().regex(/^\d{1,18}$/),
  feesMinor: z
    .string()
    .regex(/^\d{1,18}$/)
    .default('0'),
  taxesMinor: z
    .string()
    .regex(/^\d{1,18}$/)
    .default('0'),
  originalCurrency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .default('UZS'),
  originalAmountMinor: z
    .string()
    .regex(/^\d{1,18}$/)
    .nullish(),
  fxRate: z
    .string()
    .regex(/^\d{1,10}(\.\d{1,8})?$/)
    .default('1'),
});
export type RoyaltyRevenueInputCreate = z.infer<typeof royaltyRevenueInputCreateSchema>;
export const approvalReasonSchema = z
  .object({ reason: z.string().max(500).optional() })
  .default({});

export const royaltyHoldSchema = z.object({
  id: z.string(),
  trackId: z.string(),
  trackTitle: z.string(),
  validFrom: z.string(),
  validTo: z.string().nullable(),
  reason: z.string(),
  claimId: z.string().nullable(),
  resolution: z.enum(['released', 'forfeited']).nullable(),
  resolvedAt: z.string().nullable(),
  heldMinor: minorAmountSchema,
  createdAt: z.string(),
});
export type RoyaltyHoldView = z.infer<typeof royaltyHoldSchema>;
export const royaltyHoldCreateSchema = z.object({
  trackId: z.string().uuid(),
  validFrom: z.string().datetime(),
  validTo: z.string().datetime().nullish(),
  reason: z.string().min(3).max(255),
  claimId: z.string().uuid().nullish(),
});
export const royaltyHoldResolveSchema = z.object({ resolution: z.enum(['released', 'forfeited']) });

export const holderBalanceSchema = z.object({
  holderType: z.enum(['artist', 'label']),
  holderId: z.string(),
  holderName: z.string(),
  availableMinor: minorAmountSchema,
  heldMinor: minorAmountSchema,
  inFlightMinor: minorAmountSchema,
});
export type HolderBalanceView = z.infer<typeof holderBalanceSchema>;

export const payoutBatchSchema = z.object({
  approvalId: z.string(),
  status: z.string(),
  requestedBy: z.string(),
  requestedAt: z.string(),
  payouts: z.array(
    z.object({
      id: z.string(),
      holderType: z.enum(['artist', 'label']),
      holderName: z.string(),
      accountMask: z.string(),
      amountMinor: minorAmountSchema,
      status: z.enum(['processing', 'paid', 'failed', 'reversed']),
      paidAt: z.string().nullable(),
      externalRef: z.string().nullable(),
    }),
  ),
  skipped: z.array(z.object({ holderType: z.string(), holderId: z.string(), reason: z.string() })),
});
export type PayoutBatchView = z.infer<typeof payoutBatchSchema>;
export const payoutMarkPaidSchema = z.object({
  payoutIds: z.array(z.string().uuid()).max(5000).optional(),
  externalRef: z.string().max(255).optional(),
});
export const payoutMarkFailedSchema = z.object({
  payoutIds: z.array(z.string().uuid()).min(1).max(5000),
  reason: z.string().min(3).max(1000),
});
