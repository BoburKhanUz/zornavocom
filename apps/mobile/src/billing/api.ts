import {
  billingMeSchema,
  billingPlansResponseSchema,
  checkoutResponseSchema,
  inviteMemberResponseSchema,
  invitePreviewSchema,
  paymentListSchema,
  paymentMethodViewSchema,
  paymentViewSchema,
  promoValidateResponseSchema,
  subscriptionViewSchema,
  type BillingMe,
  type BillingPlansResponse,
  type CheckoutProvider,
  type CheckoutResponse,
  type InviteMemberResponse,
  type InvitePreview,
  type PaymentList,
  type PaymentMethodView,
  type PaymentView,
  type PromoValidateResponse,
  type SubscriptionView,
} from '@zornavo/shared';
import { z } from 'zod';
import { client } from '@/api';
import { env } from '@/lib/env';

/** Mobil `/billing/*` klienti (kontrakt `@zornavo/shared` contracts/billing). `returnTo: 'mobile'`. */
export interface MobileBillingApi {
  plans(): Promise<BillingPlansResponse>;
  me(): Promise<BillingMe>;
  checkout(input: { planPriceId: string; provider: CheckoutProvider; promoCode?: string; useTrial: boolean }, idempotencyKey: string): Promise<CheckoutResponse>;
  payment(id: string): Promise<PaymentView>;
  payments(): Promise<PaymentList>;
  cancel(): Promise<SubscriptionView>;
  resume(): Promise<SubscriptionView>;
  invite(phone?: string): Promise<InviteMemberResponse>;
  removeMember(id: string): Promise<SubscriptionView>;
  leave(): Promise<void>;
  previewInvite(token: string): Promise<InvitePreview>;
  acceptInvite(token: string): Promise<SubscriptionView>;
  /** Promo kodni tekshirish (checkout'dan oldin narxni ko'rsatish uchun). */
  validatePromo(code: string, planPriceId: string): Promise<PromoValidateResponse>;
  /** Muddati o'tgan / avto-yangilanmaydigan obunani qo'lda uzaytirish (to'lov sahifasi). */
  renew(provider: CheckoutProvider): Promise<CheckoutResponse>;
  /** Kutilayotgan tarif o'zgarishini bekor qilish. */
  cancelPendingChange(): Promise<SubscriptionView>;
  setDefaultCard(id: string): Promise<PaymentMethodView[]>;
  removeCard(id: string): Promise<void>;
}

const enc = encodeURIComponent;

export function createHttpBillingApi(): MobileBillingApi {
  return {
    plans: () => client.get('/billing/plans', { auth: 'optional', schema: billingPlansResponseSchema }),
    me: () => client.get('/billing/me', { auth: 'required', schema: billingMeSchema }),
    checkout: (input, key) =>
      client.post('/billing/checkout', { ...input, returnTo: 'mobile' }, { auth: 'required', schema: checkoutResponseSchema, headers: { 'Idempotency-Key': key } }),
    payment: (id) => client.get(`/billing/payments/${enc(id)}`, { auth: 'required', schema: paymentViewSchema }),
    payments: () => client.get('/billing/payments?limit=20', { auth: 'required', schema: paymentListSchema }),
    cancel: () => client.post('/billing/subscription/cancel', {}, { auth: 'required', schema: subscriptionViewSchema }),
    resume: () => client.post('/billing/subscription/resume', {}, { auth: 'required', schema: subscriptionViewSchema }),
    invite: (phone) => client.post('/billing/subscription/members', phone ? { phone } : {}, { auth: 'required', schema: inviteMemberResponseSchema }),
    removeMember: (id) => client.del(`/billing/subscription/members/${enc(id)}`, { auth: 'required', schema: subscriptionViewSchema }),
    leave: async () => {
      await client.post('/billing/subscription/leave', {}, { auth: 'required' });
    },
    previewInvite: (token) => client.get(`/billing/invites/${enc(token)}`, { auth: 'required', schema: invitePreviewSchema }),
    acceptInvite: (token) => client.post('/billing/invites/accept', { token }, { auth: 'required', schema: subscriptionViewSchema }),
    validatePromo: (code, planPriceId) => client.post('/billing/promo/validate', { code, planPriceId }, { auth: 'required', schema: promoValidateResponseSchema }),
    renew: (provider) => client.post('/billing/subscription/renew', { provider, returnTo: 'mobile' }, { auth: 'required', schema: checkoutResponseSchema }),
    cancelPendingChange: () => client.del('/billing/subscription/pending-change', { auth: 'required', schema: subscriptionViewSchema }),
    setDefaultCard: (id) => client.post(`/billing/payment-methods/${enc(id)}/default`, {}, { auth: 'required', schema: z.array(paymentMethodViewSchema) }),
    removeCard: async (id) => {
      await client.del(`/billing/payment-methods/${enc(id)}`, { auth: 'required' });
    },
  };
}

let instance: MobileBillingApi | null = null;
export function billingApi(): MobileBillingApi {
  if (!instance) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    instance = env.useMocks ? (require('./mock') as typeof import('./mock')).createMockBillingApi() : createHttpBillingApi();
  }
  return instance;
}

/** Faqat https to'lov sahifalari (dev'da localhost). */
export function isSafeRedirect(url: string): boolean {
  return /^https:\/\//i.test(url) || (env.useMocks && /^http:\/\/(localhost|127\.0\.0\.1)/.test(url));
}

/** Havola yoki xom tokendan taklif tokenini ajratish. */
export function extractInviteToken(input: string): string | null {
  const s = input.trim();
  const m = /[?&]token=([A-Za-z0-9_-]{32,64})/.exec(s) ?? /^([A-Za-z0-9_-]{32,64})$/.exec(s);
  return m?.[1] ?? null;
}

export function newIdempotencyKey(): string {
  let s = '';
  for (let i = 0; i < 32; i++) s += Math.floor(Math.random() * 16).toString(16);
  return `m-${Date.now().toString(36)}-${s}`;
}
