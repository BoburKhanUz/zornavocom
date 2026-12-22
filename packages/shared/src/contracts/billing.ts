/**
 * Billing (Premium obuna, to'lovlar) API kelishuvi — API (`apps/api/src/billing`), web (`/premium`,
 * `/account/subscription`) va mobil (`premium/*`) shu sxemalardan foydalanadi.
 *
 * Pul: har doim **tiyin** (1 so'm = 100 tiyin), butun son (`amountMinor`). DB'da BigInt; JSON'da `number`
 * (2^53 dan kichik — eng katta to'lov ham xavfsiz).
 */
import { z } from 'zod';
import { PAYMENT_PROVIDERS, PLAN_CODES, AUDIO_QUALITIES } from '../enums';
import {
  BILLING_PERIODS,
  BILLING_PROVIDERS,
  PAYMENT_STATUSES,
  SUBSCRIPTION_MEMBER_ROLES,
  SUBSCRIPTION_MEMBER_STATUSES,
  SUBSCRIPTION_STATUSES,
} from '../domain-enums';

/** Checkout uchun foydalanuvchi tanlay oladigan provayderlar (`card` — xalqaro Visa/Mastercard, Octo orqali). */
export const CHECKOUT_PROVIDERS = PAYMENT_PROVIDERS;
export type CheckoutProvider = (typeof CHECKOUT_PROVIDERS)[number];

/** Checkout tugagach qaytish manzili turi: server ruxsat etilgan URL'ni o'zi quradi (open redirect yo'q). */
export const CHECKOUT_RETURN_TARGETS = ['web', 'mobile'] as const;
export type CheckoutReturnTarget = (typeof CHECKOUT_RETURN_TARGETS)[number];

/** Mashina o'qiydigan billing xato kodlari (`apiErrorSchema.code`). */
export const BILLING_ERROR_CODES = {
  freeMode: 'BILLING_FREE_MODE',
  providerDisabled: 'BILLING_PROVIDER_DISABLED',
  planNotFound: 'PLAN_NOT_FOUND',
  alreadyPremium: 'ALREADY_PREMIUM',
  noSubscription: 'NO_SUBSCRIPTION',
  notOwner: 'NOT_SUBSCRIPTION_OWNER',
  membersLimit: 'MEMBERS_LIMIT_REACHED',
  inviteInvalid: 'INVITE_INVALID',
  promoInvalid: 'PROMO_INVALID',
  promoExhausted: 'PROMO_EXHAUSTED',
  promoAlreadyUsed: 'PROMO_ALREADY_USED',
  paymentNotRefundable: 'PAYMENT_NOT_REFUNDABLE',
  refundAmountInvalid: 'REFUND_AMOUNT_INVALID',
  refundUnsupported: 'REFUND_UNSUPPORTED',
  samePlan: 'SAME_PLAN',
  idempotencyConflict: 'IDEMPOTENCY_CONFLICT',
  cardTokensDisabled: 'CARD_TOKENS_DISABLED',
  paymentMethodInvalid: 'PAYMENT_METHOD_INVALID',
} as const;

const localized = z.record(z.string(), z.string());
const isoDate = z.string().datetime({ offset: true });
const uuid = z.string().uuid();

// ---------- Tariflar ----------
export const planFeaturesSchema = z
  .object({
    adFree: z.boolean().optional(),
    offline: z.boolean().optional(),
    maxQuality: z.enum(AUDIO_QUALITIES).optional(),
    unlimitedSkips: z.boolean().optional(),
    earlyAccess: z.boolean().optional(),
    videoBackground: z.boolean().optional(),
    premiumBadge: z.boolean().optional(),
  })
  .passthrough();
export type PlanFeatures = z.infer<typeof planFeaturesSchema>;

export const billingPlanPriceSchema = z.object({
  id: uuid,
  period: z.enum(BILLING_PERIODS),
  intervalCount: z.number().int().positive(),
  currency: z.string().length(3),
  amountMinor: z.number().int().nonnegative(),
  trialDays: z.number().int().nonnegative(),
});
export type BillingPlanPrice = z.infer<typeof billingPlanPriceSchema>;

export const billingPlanSchema = z.object({
  id: uuid,
  code: z.enum(PLAN_CODES),
  name: localized,
  description: localized.nullable(),
  maxMembers: z.number().int().positive(),
  features: planFeaturesSchema,
  prices: z.array(billingPlanPriceSchema),
});
export type BillingPlan = z.infer<typeof billingPlanSchema>;

/** `GET /billing/plans` (ochiq). */
export const billingPlansResponseSchema = z.object({
  allFreeMode: z.boolean(),
  providers: z.array(z.enum(CHECKOUT_PROVIDERS)),
  plans: z.array(billingPlanSchema),
});
export type BillingPlansResponse = z.infer<typeof billingPlansResponseSchema>;

// ---------- Huquqlar (entitlement) ----------
export const ENTITLEMENT_SOURCES = ['subscription', 'family', 'all_free', 'none'] as const;
export type EntitlementSource = (typeof ENTITLEMENT_SOURCES)[number];

/**
 * Foydalanuvchining amaldagi huquqlari. API'da yagona manba — `BillingEntitlementService.getEntitlement(userId)`
 * (Redis keshi bilan). Streaming (sifat), skip limiti, reklama va offline shu obyektga qaraydi.
 */
export const entitlementSchema = z.object({
  premium: z.boolean(),
  source: z.enum(ENTITLEMENT_SOURCES),
  planCode: z.enum(PLAN_CODES).nullable(),
  subscriptionId: uuid.nullable(),
  status: z.enum(SUBSCRIPTION_STATUSES).nullable(),
  /** Premium shu vaqtgacha (grace bilan). `all_free` rejimida null. */
  expiresAt: isoDate.nullable(),
  maxQuality: z.enum(AUDIO_QUALITIES),
  adFree: z.boolean(),
  offline: z.boolean(),
  unlimitedSkips: z.boolean(),
  /** Bepul foydalanuvchi uchun soatlik skip limiti (0 — cheksiz). Premium'da 0. */
  skipLimitPerHour: z.number().int().nonnegative(),
  earlyAccess: z.boolean(),
});
export type Entitlement = z.infer<typeof entitlementSchema>;

// ---------- Obuna ----------
export const paymentMethodViewSchema = z.object({
  id: uuid,
  provider: z.enum(BILLING_PROVIDERS),
  brand: z.string().nullable(),
  last4: z.string().nullable(),
  expMonth: z.number().int().nullable(),
  expYear: z.number().int().nullable(),
  isDefault: z.boolean(),
  status: z.enum(['active', 'expired', 'removed']),
});
export type PaymentMethodView = z.infer<typeof paymentMethodViewSchema>;

export const subscriptionMemberViewSchema = z.object({
  id: uuid,
  userId: uuid.nullable(),
  displayName: z.string().nullable(),
  role: z.enum(SUBSCRIPTION_MEMBER_ROLES),
  status: z.enum(SUBSCRIPTION_MEMBER_STATUSES),
  invitePhoneMasked: z.string().nullable(),
  inviteExpiresAt: isoDate.nullable(),
  joinedAt: isoDate.nullable(),
});
export type SubscriptionMemberView = z.infer<typeof subscriptionMemberViewSchema>;

export const subscriptionViewSchema = z.object({
  id: uuid,
  /** Joriy foydalanuvchining roli: to'lovchi (owner) yoki taklif qilingan a'zo. */
  role: z.enum(SUBSCRIPTION_MEMBER_ROLES),
  status: z.enum(SUBSCRIPTION_STATUSES),
  plan: z.object({ id: uuid, code: z.enum(PLAN_CODES), name: localized, maxMembers: z.number().int() }),
  price: billingPlanPriceSchema.nullable(),
  provider: z.enum(BILLING_PROVIDERS),
  currentPeriodStart: isoDate.nullable(),
  currentPeriodEnd: isoDate.nullable(),
  trialEndsAt: isoDate.nullable(),
  graceUntil: isoDate.nullable(),
  autoRenew: z.boolean(),
  cancelAtPeriodEnd: z.boolean(),
  /** Faqat egasi uchun. */
  paymentMethod: paymentMethodViewSchema.nullable(),
  /** Faqat egasi uchun (a'zolar ro'yxati). */
  members: z.array(subscriptionMemberViewSchema),
  /** Davr oxirida qo'llanadigan pasaytirish (downgrade). */
  pendingChange: z.object({ planPriceId: uuid, planCode: z.enum(PLAN_CODES), effectiveAt: isoDate }).nullable(),
});
export type SubscriptionView = z.infer<typeof subscriptionViewSchema>;

/** `GET /billing/me`. */
export const billingMeSchema = z.object({
  entitlement: entitlementSchema,
  subscription: subscriptionViewSchema.nullable(),
  paymentMethods: z.array(paymentMethodViewSchema),
  /** Sinov muddatidan hali foydalanmaganmi. */
  trialAvailable: z.boolean(),
  allFreeMode: z.boolean(),
});
export type BillingMe = z.infer<typeof billingMeSchema>;

// ---------- Checkout ----------
const promoCodeInput = z
  .string()
  .trim()
  .min(3)
  .max(40)
  .regex(/^[A-Za-z0-9_-]+$/)
  .transform((v) => v.toUpperCase());

/** `POST /billing/checkout` (sarlavha `Idempotency-Key` tavsiya etiladi). */
export const checkoutRequestSchema = z.object({
  planPriceId: uuid,
  provider: z.enum(CHECKOUT_PROVIDERS),
  promoCode: promoCodeInput.optional(),
  returnTo: z.enum(CHECKOUT_RETURN_TARGETS).default('web'),
  /** Sinov muddatini ishlatish (narxda trialDays > 0 va foydalanuvchi hali ishlatmagan bo'lsa). */
  useTrial: z.boolean().default(true),
});
export type CheckoutRequest = z.infer<typeof checkoutRequestSchema>;

export const checkoutResponseSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('redirect'),
    paymentId: uuid,
    provider: z.enum(CHECKOUT_PROVIDERS),
    redirectUrl: z.string().url(),
    amountMinor: z.number().int().nonnegative(),
    currency: z.string().length(3),
    expiresAt: isoDate,
  }),
  z.object({ kind: z.literal('activated'), subscriptionId: uuid, status: z.enum(SUBSCRIPTION_STATUSES), reason: z.enum(['trial', 'promo', 'free']) }),
]);
export type CheckoutResponse = z.infer<typeof checkoutResponseSchema>;

/** `POST /billing/promo/validate`. */
export const promoValidateRequestSchema = z.object({ code: promoCodeInput, planPriceId: uuid });
export const promoValidateResponseSchema = z.object({
  valid: z.boolean(),
  type: z.enum(['percent_off', 'amount_off', 'trial_days', 'free_period']).nullable(),
  discountMinor: z.number().int().nonnegative(),
  finalAmountMinor: z.number().int().nonnegative(),
  extraDays: z.number().int().nonnegative(),
  reason: z.string().nullable(),
});
export type PromoValidateResponse = z.infer<typeof promoValidateResponseSchema>;

// ---------- To'lovlar ----------
export const paymentViewSchema = z.object({
  id: uuid,
  status: z.enum(PAYMENT_STATUSES),
  provider: z.enum(BILLING_PROVIDERS),
  purpose: z.enum(['subscription', 'ad_campaign', 'other']),
  kind: z.enum(['new', 'renewal', 'change']).nullable(),
  amountMinor: z.number().int().nonnegative(),
  refundedMinor: z.number().int().nonnegative(),
  currency: z.string().length(3),
  planCode: z.enum(PLAN_CODES).nullable(),
  createdAt: isoDate,
  paidAt: isoDate.nullable(),
  failureCode: z.string().nullable(),
  /** Fiskal chek QR havolasi (soliq.uz), bo'lsa. */
  receiptUrl: z.string().nullable(),
  /** Hali kutilayotgan to'lovni davom ettirish uchun. */
  redirectUrl: z.string().nullable(),
});
export type PaymentView = z.infer<typeof paymentViewSchema>;

export const paymentListQuerySchema = z.object({
  cursor: uuid.optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export const paymentListSchema = z.object({ items: z.array(paymentViewSchema), nextCursor: z.string().nullable() });
export type PaymentList = z.infer<typeof paymentListSchema>;

// ---------- Obunani boshqarish ----------
export const cancelSubscriptionRequestSchema = z.object({ reason: z.string().trim().max(255).optional() });
export const changePlanRequestSchema = z.object({
  planPriceId: uuid,
  provider: z.enum(CHECKOUT_PROVIDERS),
  returnTo: z.enum(CHECKOUT_RETURN_TARGETS).default('web'),
});
export type ChangePlanRequest = z.infer<typeof changePlanRequestSchema>;
/** `POST /billing/subscription/change` javobi: darhol (upgrade — to'lov) yoki davr oxirida (downgrade). */
export const changePlanResponseSchema = z.discriminatedUnion('kind', [
  checkoutResponseSchema.options[0],
  z.object({ kind: z.literal('scheduled'), effectiveAt: isoDate }),
  z.object({ kind: z.literal('applied') }),
]);
export type ChangePlanResponse = z.infer<typeof changePlanResponseSchema>;

/** Qo'lda uzaytirish (saqlangan karta bo'lmasa): `POST /billing/subscription/renew`. */
export const renewRequestSchema = z.object({
  provider: z.enum(CHECKOUT_PROVIDERS),
  returnTo: z.enum(CHECKOUT_RETURN_TARGETS).default('web'),
});

export const PHONE_RE = /^\+998\d{9}$/;
export const inviteMemberRequestSchema = z.object({ phone: z.string().regex(PHONE_RE).optional() });
export const inviteMemberResponseSchema = z.object({
  memberId: uuid,
  /** Faqat bir marta ko'rsatiladi; DB'da xeshi saqlanadi. */
  inviteToken: z.string(),
  inviteUrl: z.string().url(),
  expiresAt: isoDate,
});
export type InviteMemberResponse = z.infer<typeof inviteMemberResponseSchema>;
export const inviteTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{32,64}$/);
export const acceptInviteRequestSchema = z.object({ token: inviteTokenSchema });
export const invitePreviewSchema = z.object({
  planCode: z.enum(PLAN_CODES),
  planName: localized,
  ownerName: z.string().nullable(),
  expiresAt: isoDate,
});
export type InvitePreview = z.infer<typeof invitePreviewSchema>;

// ---------- Saqlangan kartalar ----------
/** Payme: karta klientda Payme Subscribe API (`cards.create` → `cards.verify`) orqali tokenlashtiriladi; API faqat tokenni oladi. */
export const addPaymentMethodRequestSchema = z.object({
  provider: z.literal('payme'),
  token: z.string().min(16).max(2048),
  makeDefault: z.boolean().default(true),
});
/** Click card token (Merchant API) — karta raqami API orqali faqat tranzit o'tadi (saqlanmaydi, logga yozilmaydi). */
export const clickCardRequestSchema = z.object({
  cardNumber: z.string().regex(/^\d{16,19}$/),
  expireDate: z.string().regex(/^(0[1-9]|1[0-2])\d{2}$/, 'MMYY'),
});
export const clickCardRequestResponseSchema = z.object({ cardToken: z.string(), phoneMasked: z.string().nullable() });
export const clickCardVerifyRequestSchema = z.object({
  cardToken: z.string().min(8).max(255),
  smsCode: z.string().regex(/^\d{4,8}$/),
  makeDefault: z.boolean().default(true),
});

// ---------- Admin ----------
export const adminRefundRequestSchema = z.object({
  amountMinor: z.number().int().positive(),
  reason: z.string().trim().min(3).max(500),
});
export type AdminRefundRequest = z.infer<typeof adminRefundRequestSchema>;
export const refundViewSchema = z.object({
  id: uuid,
  paymentId: uuid,
  provider: z.enum(BILLING_PROVIDERS),
  amountMinor: z.number().int().positive(),
  status: z.enum(['pending', 'succeeded', 'failed', 'canceled']),
  reason: z.string().nullable(),
  createdAt: isoDate,
  processedAt: isoDate.nullable(),
});
export type RefundView = z.infer<typeof refundViewSchema>;
export const adminPaymentListQuerySchema = z.object({
  status: z.enum(PAYMENT_STATUSES).optional(),
  provider: z.enum(BILLING_PROVIDERS).optional(),
  userId: uuid.optional(),
  cursor: uuid.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export const adminPaymentViewSchema = paymentViewSchema.extend({
  userId: uuid.nullable(),
  orderRef: z.string(),
  providerTransactionId: z.string().nullable(),
});
export const adminPaymentListSchema = z.object({ items: z.array(adminPaymentViewSchema), nextCursor: z.string().nullable() });

// ---------- Worker navbati (`billing`) ----------
/**
 * BullMQ navbati `billing`. Worker job'ni olib API'ning `BillingJobsService.run(name, data)` ini chaqiradi
 * (yoki API ichidagi rejalashtiruvchi `BILLING_SCHEDULER_ENABLED=true` bo'lsa o'zi ishlatadi).
 * Barcha job'lar idempotent: takroriy ishga tushirish ikki marta pul yechmaydi
 * (`payments (subscription_id, billing_period_start)` partial unique).
 */
export const BILLING_QUEUE = 'billing' as const;
export const BILLING_JOBS = {
  /** Muddati yaqinlashgan/o'tgan obunalarni topib, har biriga `charge` yoki holat o'tishini bajaradi. Har 5-15 daqiqada. */
  sweep: 'billing.sweep',
  /** Bitta obunani saqlangan karta bilan uzaytirish. */
  charge: 'billing.charge',
  /** Kutilayotgan (pending) to'lovlarni muddati o'tganda bekor qilish va promo-kodni bo'shatish. Har soatda. */
  expirePending: 'billing.expire_pending',
  /** Xom payload'larni saqlash muddatidan keyin tozalash. Kuniga bir marta. */
  retention: 'billing.retention',
  /** Fiskal cheklarni (Click OFD) qayta yuborish. Har soatda. */
  fiscalRetry: 'billing.fiscal_retry',
} as const;
export type BillingJobName = (typeof BILLING_JOBS)[keyof typeof BILLING_JOBS];
export const billingJobPayloadSchemas = {
  [BILLING_JOBS.sweep]: z.object({ now: isoDate.optional(), limit: z.number().int().min(1).max(5000).default(500) }),
  [BILLING_JOBS.charge]: z.object({ subscriptionId: uuid }),
  [BILLING_JOBS.expirePending]: z.object({ now: isoDate.optional() }),
  [BILLING_JOBS.retention]: z.object({ now: isoDate.optional() }),
  [BILLING_JOBS.fiscalRetry]: z.object({ limit: z.number().int().min(1).max(1000).default(100) }),
} as const;
export const billingJobResultSchema = z.object({ processed: z.number().int(), details: z.record(z.string(), z.number()).optional() });
export type BillingJobResult = z.infer<typeof billingJobResultSchema>;
