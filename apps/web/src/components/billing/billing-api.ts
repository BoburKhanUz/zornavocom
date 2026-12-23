import {
  cardBindStartResponseSchema,
  cardBindStatusSchema,
  billingMeSchema,
  billingPlansResponseSchema,
  changePlanResponseSchema,
  checkoutResponseSchema,
  inviteMemberResponseSchema,
  invitePreviewSchema,
  paymentListSchema,
  paymentMethodViewSchema,
  paymentViewSchema,
  promoValidateResponseSchema,
  subscriptionViewSchema,
  type BillingMe,
  type CardBindStartResponse,
  type CardBindStatusView,
  type BillingPlansResponse,
  type ChangePlanResponse,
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
import { z, type ZodType } from 'zod';
import { ApiError, ERROR_CODES } from '@/lib/api/errors';
import { authHeaders } from '@/lib/api/http';
import { getRuntimeConfig } from '@/lib/runtime-config';

export interface CheckoutInput {
  planPriceId: string;
  provider: CheckoutProvider;
  promoCode?: string;
  useTrial?: boolean;
}

/** `/billing/*` API klienti (kontrakt: `@zornavo/shared` contracts/billing). */
export interface BillingApi {
  plans(): Promise<BillingPlansResponse>;
  me(): Promise<BillingMe>;
  checkout(input: CheckoutInput, idempotencyKey: string): Promise<CheckoutResponse>;
  validatePromo(code: string, planPriceId: string): Promise<PromoValidateResponse>;
  payment(id: string): Promise<PaymentView>;
  payments(cursor?: string): Promise<PaymentList>;
  cancel(): Promise<SubscriptionView>;
  resume(): Promise<SubscriptionView>;
  change(planPriceId: string, provider: CheckoutProvider): Promise<ChangePlanResponse>;
  cancelPendingChange(): Promise<SubscriptionView>;
  renew(provider: CheckoutProvider): Promise<CheckoutResponse>;
  invite(phone?: string): Promise<InviteMemberResponse>;
  removeMember(id: string): Promise<SubscriptionView>;
  leave(): Promise<void>;
  previewInvite(token: string): Promise<InvitePreview>;
  acceptInvite(token: string): Promise<SubscriptionView>;
  setDefaultCard(id: string): Promise<PaymentMethodView[]>;
  removeCard(id: string): Promise<void>;
  /** Karta qo'shish: provayder (Octo) hosted sahifasiga yo'naltirish — karta raqami bizning sahifada kiritilmaydi. */
  startCardBind(makeDefault: boolean): Promise<CardBindStartResponse>;
  cardBindStatus(bindId: string): Promise<CardBindStatusView>;
}

const currentLocale = () => (typeof document !== 'undefined' ? document.documentElement.lang : '') || 'uz-Latn';

export function createHttpBillingApi(baseUrl: string): BillingApi {
  async function req<T>(path: string, opts: { method?: string; body?: unknown; schema?: ZodType<T>; headers?: Record<string, string> } = {}): Promise<T> {
    const method = opts.method ?? 'GET';
    const send = () =>
      fetch(`${baseUrl}${path}`, {
        method,
        credentials: 'include',
        cache: 'no-store',
        headers: {
          Accept: 'application/json',
          'Accept-Language': currentLocale(),
          ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...opts.headers,
          ...authHeaders(method),
        },
        body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      });
    let res: Response;
    try {
      res = await send();
      if (res.status === 401) {
        // Sessiyani yangilab bir marta qayta urinish (asosiy klient bilan bir xil oqim).
        const r = await fetch(`${baseUrl}/auth/refresh`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', ...authHeaders('POST') }, body: '{}' });
        if (r.ok) res = await send();
      }
    } catch {
      throw new ApiError({ statusCode: 0, code: ERROR_CODES.network, message: 'Network error' });
    }
    if (!res.ok) throw ApiError.from(await res.json().catch(() => null), res.status);
    if (!opts.schema || res.status === 204) return undefined as T;
    const parsed = opts.schema.safeParse(await res.json());
    if (!parsed.success) throw new ApiError({ statusCode: res.status, code: ERROR_CODES.invalidResponse, message: 'Invalid response' });
    return parsed.data;
  }
  const id = encodeURIComponent;
  return {
    plans: () => req('/billing/plans', { schema: billingPlansResponseSchema }),
    me: () => req('/billing/me', { schema: billingMeSchema }),
    checkout: (input, key) => req('/billing/checkout', { method: 'POST', body: { ...input, returnTo: 'web' }, headers: { 'Idempotency-Key': key }, schema: checkoutResponseSchema }),
    validatePromo: (code, planPriceId) => req('/billing/promo/validate', { method: 'POST', body: { code, planPriceId }, schema: promoValidateResponseSchema }),
    payment: (pid) => req(`/billing/payments/${id(pid)}`, { schema: paymentViewSchema }),
    payments: (cursor) => req(`/billing/payments?limit=20${cursor ? `&cursor=${id(cursor)}` : ''}`, { schema: paymentListSchema }),
    cancel: () => req('/billing/subscription/cancel', { method: 'POST', body: {}, schema: subscriptionViewSchema }),
    resume: () => req('/billing/subscription/resume', { method: 'POST', body: {}, schema: subscriptionViewSchema }),
    change: (planPriceId, provider) => req('/billing/subscription/change', { method: 'POST', body: { planPriceId, provider, returnTo: 'web' }, schema: changePlanResponseSchema }),
    cancelPendingChange: () => req('/billing/subscription/pending-change', { method: 'DELETE', schema: subscriptionViewSchema }),
    renew: (provider) => req('/billing/subscription/renew', { method: 'POST', body: { provider, returnTo: 'web' }, schema: checkoutResponseSchema }),
    invite: (phone) => req('/billing/subscription/members', { method: 'POST', body: phone ? { phone } : {}, schema: inviteMemberResponseSchema }),
    removeMember: (mid) => req(`/billing/subscription/members/${id(mid)}`, { method: 'DELETE', schema: subscriptionViewSchema }),
    leave: () => req('/billing/subscription/leave', { method: 'POST', body: {} }),
    previewInvite: (token) => req(`/billing/invites/${id(token)}`, { schema: invitePreviewSchema }),
    acceptInvite: (token) => req('/billing/invites/accept', { method: 'POST', body: { token }, schema: subscriptionViewSchema }),
    setDefaultCard: (cid) => req(`/billing/payment-methods/${id(cid)}/default`, { method: 'POST', body: {}, schema: z.array(paymentMethodViewSchema) }),
    removeCard: (cid) => req(`/billing/payment-methods/${id(cid)}`, { method: 'DELETE' }),
    startCardBind: (makeDefault) => req('/billing/payment-methods/octo/bind', { method: 'POST', body: { makeDefault, returnTo: 'web' }, schema: cardBindStartResponseSchema }),
    cardBindStatus: (bindId) => req(`/billing/payment-methods/octo/bind/${id(bindId)}`, { schema: cardBindStatusSchema }),
  };
}

let instance: BillingApi | null = null;

/** Mock rejimda (faqat dev/demo build) — namuna ma'lumotlar, aks holda haqiqiy API. */
export function billingApi(): BillingApi {
  if (instance) return instance;
  const config = getRuntimeConfig();
  if (process.env.ZORNAVO_MOCKS_COMPILED === 'true' && config.useMocks) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    instance = (require('./billing-mock') as typeof import('./billing-mock')).createMockBillingApi();
  } else {
    instance = createHttpBillingApi(config.apiUrl);
  }
  return instance;
}

/** Faqat ishonchli to'lov sahifalariga yo'naltirish (https yoki dev'da localhost). */
export function isSafeRedirect(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1'));
  } catch {
    return false;
  }
}
