import type { BillingMe, BillingPlan, PaymentView, SubscriptionView } from '@zornavo/shared';
import { ApiError } from '@/lib/api/errors';
import { mockPersona, mockPersonaEntitlement } from '@/lib/api/mock/persona';
import type { BillingApi } from './billing-api';

/**
 * Faqat dev/demo build (mock rejim): API'siz namuna ma'lumotlar. Holat `localStorage` da.
 * `localStorage['zv-billing-mock']`: `{ freeMode?: boolean, sub?: 'none'|'individual'|'family' }`.
 */
const KEY = 'zv-billing-mock';
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const name = (uz: string, ru: string, en: string) => ({ 'uz-Latn': uz, 'uz-Cyrl': uz, ru, en });
const features = {
  adFree: true,
  offline: true,
  maxQuality: 'high' as const,
  unlimitedSkips: true,
  earlyAccess: true,
};
const price = (id: number, period: 'month' | 'year', amount: number, trialDays: number) => ({
  id: uuid(id),
  period,
  intervalCount: 1,
  currency: 'UZS',
  amountMinor: amount,
  trialDays,
});

const PLANS: BillingPlan[] = [
  {
    id: uuid(1),
    code: 'individual',
    name: name('Individual', 'Индивидуальный', 'Individual'),
    description: null,
    maxMembers: 1,
    features,
    prices: [price(11, 'month', 2_500_000, 30), price(12, 'year', 25_000_000, 30)],
  },
  {
    id: uuid(2),
    code: 'duo',
    name: name('Duo', 'Duo', 'Duo'),
    description: null,
    maxMembers: 2,
    features,
    prices: [price(21, 'month', 3_500_000, 30), price(22, 'year', 35_000_000, 30)],
  },
  {
    id: uuid(3),
    code: 'family',
    name: name('Oila', 'Семейный', 'Family'),
    description: null,
    maxMembers: 6,
    features,
    prices: [price(31, 'month', 4_500_000, 30), price(32, 'year', 45_000_000, 30)],
  },
];

interface MockState {
  freeMode?: boolean;
  sub?: 'none' | 'individual' | 'family';
}
const read = (): MockState => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as MockState;
  } catch {
    return {};
  }
};
const write = (s: MockState) => localStorage.setItem(KEY, JSON.stringify({ ...read(), ...s }));
const delay = <T>(v: T) => new Promise<T>((r) => setTimeout(() => r(v), 150));
const iso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

function subscription(code: 'individual' | 'family'): SubscriptionView {
  const plan = PLANS.find((p) => p.code === code)!;
  return {
    id: uuid(100),
    role: 'owner',
    status: 'active',
    plan: { id: plan.id, code: plan.code, name: plan.name, maxMembers: plan.maxMembers },
    price: plan.prices[0]!,
    provider: 'payme',
    currentPeriodStart: iso(-12),
    currentPeriodEnd: iso(18),
    trialEndsAt: null,
    graceUntil: null,
    autoRenew: true,
    cancelAtPeriodEnd: false,
    paymentMethod: {
      id: uuid(200),
      provider: 'payme',
      brand: 'uzcard',
      last4: '4417',
      expMonth: 9,
      expYear: 2029,
      isDefault: true,
      status: 'active',
    },
    members:
      code === 'family'
        ? [
            {
              id: uuid(301),
              userId: uuid(401),
              displayName: 'Aziz',
              role: 'owner',
              status: 'active',
              invitePhoneMasked: null,
              inviteExpiresAt: null,
              joinedAt: iso(-40),
            },
            {
              id: uuid(302),
              userId: uuid(402),
              displayName: 'Madina',
              role: 'member',
              status: 'active',
              invitePhoneMasked: null,
              inviteExpiresAt: null,
              joinedAt: iso(-30),
            },
            {
              id: uuid(303),
              userId: null,
              displayName: null,
              role: 'member',
              status: 'invited',
              invitePhoneMasked: '+998 90 *** ** 12',
              inviteExpiresAt: iso(2),
              joinedAt: null,
            },
          ]
        : [],
    pendingChange: null,
  };
}

function payments(code: 'individual' | 'family'): PaymentView[] {
  const amount = code === 'family' ? 4_500_000 : 2_500_000;
  return [0, 1, 2].map((i) => ({
    id: uuid(500 + i),
    status: 'succeeded' as const,
    provider: i === 2 ? ('click' as const) : ('payme' as const),
    purpose: 'subscription' as const,
    kind: i === 2 ? ('new' as const) : ('renewal' as const),
    amountMinor: amount,
    refundedMinor: 0,
    currency: 'UZS',
    planCode: code,
    createdAt: iso(-12 - 30 * i),
    paidAt: iso(-12 - 30 * i),
    failureCode: null,
    receiptUrl: 'https://ofd.soliq.uz/check?t=EP000000000025&r=1',
    redirectUrl: null,
  }));
}

export function createMockBillingApi(): BillingApi {
  const me = (): BillingMe => {
    const s = read();
    const persona = mockPersona();
    const code =
      persona === 'premium'
        ? 'individual'
        : persona
          ? null
          : s.sub && s.sub !== 'none'
            ? s.sub
            : null;
    const sub = code ? subscription(code) : null;
    const trialEndsAt = persona === 'trial' ? mockPersonaEntitlement(false).trialEndsAt : null;
    const premiumLike = Boolean(sub || s.freeMode || trialEndsAt);
    return {
      entitlement: {
        premium: premiumLike,
        source: sub ? 'subscription' : s.freeMode ? 'all_free' : trialEndsAt ? 'trial' : 'none',
        planCode: sub?.plan.code ?? null,
        subscriptionId: sub?.id ?? null,
        status: sub?.status ?? null,
        expiresAt: sub?.currentPeriodEnd ?? trialEndsAt,
        maxQuality: premiumLike ? 'high' : 'normal',
        adFree: premiumLike,
        offline: premiumLike,
        unlimitedSkips: premiumLike,
        skipLimitPerHour: premiumLike ? 0 : 6,
        earlyAccess: premiumLike,
        shuffleOnly: !premiumLike,
      },
      subscription: sub,
      paymentMethods: sub?.paymentMethod ? [sub.paymentMethod] : [],
      // API bilan bir xil: tarif sinovi "bir marta" — xush kelibsiz sinovdan yoki sinovli obunadan keyin yo'q.
      // Sinovsiz to'lagan Premium obunachida ham true bo'lishi mumkin — UI uni Premium bo'yicha yashiradi.
      trialAvailable: persona !== 'trial' && !sub?.trialEndsAt,
      allFreeMode: Boolean(s.freeMode),
    };
  };
  const requireSub = () => {
    const sub = me().subscription;
    if (!sub)
      throw new ApiError({ statusCode: 404, code: 'NO_SUBSCRIPTION', message: 'No subscription' });
    return sub;
  };
  return {
    plans: () =>
      delay({
        allFreeMode: Boolean(read().freeMode),
        providers: ['payme', 'click', 'uzum', 'card'],
        plans: PLANS,
      }),
    me: () => delay(me()),
    async checkout(input) {
      if (read().freeMode)
        throw new ApiError({ statusCode: 409, code: 'BILLING_FREE_MODE', message: 'Free mode' });
      const plan = PLANS.find((p) => p.prices.some((x) => x.id === input.planPriceId));
      if (!plan)
        throw new ApiError({ statusCode: 404, code: 'PLAN_NOT_FOUND', message: 'Plan not found' });
      write({ sub: plan.code === 'family' ? 'family' : 'individual' });
      return delay({
        kind: 'activated' as const,
        subscriptionId: uuid(100),
        status: 'trialing' as const,
        reason: 'trial' as const,
      });
    },
    validatePromo: (code) =>
      delay(
        code === 'ZORNAVO2027'
          ? {
              valid: true,
              type: 'percent_off' as const,
              discountMinor: 1_250_000,
              finalAmountMinor: 1_250_000,
              extraDays: 0,
              reason: null,
            }
          : {
              valid: false,
              type: null,
              discountMinor: 0,
              finalAmountMinor: 0,
              extraDays: 0,
              reason: 'not_found',
            },
      ),
    payment: (id) => {
      const p = payments('individual')[0]!;
      return delay({ ...p, id });
    },
    payments: () => {
      const s = read();
      return delay({ items: s.sub && s.sub !== 'none' ? payments(s.sub) : [], nextCursor: null });
    },
    cancel: async () => delay({ ...requireSub(), cancelAtPeriodEnd: true, autoRenew: false }),
    resume: async () => delay(requireSub()),
    change: async () => delay({ kind: 'scheduled' as const, effectiveAt: iso(18) }),
    cancelPendingChange: async () => delay(requireSub()),
    renew: async () => {
      throw new ApiError({ statusCode: 409, code: 'NO_SUBSCRIPTION', message: 'Mock' });
    },
    invite: async () =>
      delay({
        memberId: uuid(304),
        inviteToken: 'mock-invite-token-0123456789abcdef0123',
        inviteUrl: `${location.origin}/premium/invite?token=mock-invite-token-0123456789abcdef0123`,
        expiresAt: iso(3),
      }),
    removeMember: async () => delay(requireSub()),
    leave: async () => {
      write({ sub: 'none' });
    },
    previewInvite: (token) =>
      token.startsWith('mock')
        ? delay({
            planCode: 'family' as const,
            planName: PLANS[2]!.name,
            ownerName: 'Aziz',
            expiresAt: iso(2),
          })
        : Promise.reject(
            new ApiError({ statusCode: 404, code: 'INVITE_INVALID', message: 'Invalid' }),
          ),
    acceptInvite: async () => {
      write({ sub: 'family' });
      return delay({
        ...subscription('family'),
        role: 'member' as const,
        members: [],
        paymentMethod: null,
      });
    },
    setDefaultCard: async () => delay(me().paymentMethods),
    removeCard: async () => undefined,
    // Mock: hosted sahifa o'rniga darhol qaytish sahifasiga (haqiqiy rejimda — Octo sahifasi).
    startCardBind: async () => {
      const bindId = 'mockbind_0123456789abcdefghijklm';
      return delay({
        bindId,
        redirectUrl: `${location.origin}/premium/return?bind=${bindId}`,
        expiresAt: iso(1 / 24),
      });
    },
    cardBindStatus: (bindId) =>
      delay({
        bindId,
        status: 'succeeded' as const,
        method: {
          id: uuid(201),
          provider: 'card' as const,
          brand: 'visa',
          last4: '1234',
          expMonth: 7,
          expYear: 2029,
          isDefault: true,
          status: 'active' as const,
        },
        failureCode: null,
      }),
  };
}
