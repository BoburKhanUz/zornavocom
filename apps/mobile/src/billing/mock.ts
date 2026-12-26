import type {
  BillingMe,
  BillingPlan,
  PaymentMethodView,
  PaymentView,
  SubscriptionView,
} from '@zornavo/shared';
import { ApiError } from '@/api/errors';
import { mockPersona, mockPersonaEntitlement } from '@/api/mock/persona';
import type { MobileBillingApi } from './api';

/** Faqat mock rejim (EXPO_PUBLIC_USE_MOCKS=true): xotiradagi namuna ma'lumotlar. */
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const name = (uz: string, ru: string, en: string) => ({ 'uz-Latn': uz, 'uz-Cyrl': uz, ru, en });
const features = {
  adFree: true,
  offline: true,
  maxQuality: 'high' as const,
  unlimitedSkips: true,
  earlyAccess: true,
};
const price = (id: number, period: 'month' | 'year', amount: number) => ({
  id: uuid(id),
  period,
  intervalCount: 1,
  currency: 'UZS',
  amountMinor: amount,
  trialDays: 30,
});
const PLANS: BillingPlan[] = [
  {
    id: uuid(1),
    code: 'individual',
    name: name('Individual', 'Индивидуальный', 'Individual'),
    description: null,
    maxMembers: 1,
    features,
    prices: [price(11, 'month', 2_500_000), price(12, 'year', 25_000_000)],
  },
  {
    id: uuid(2),
    code: 'duo',
    name: name('Duo', 'Duo', 'Duo'),
    description: null,
    maxMembers: 2,
    features,
    prices: [price(21, 'month', 3_500_000), price(22, 'year', 35_000_000)],
  },
  {
    id: uuid(3),
    code: 'family',
    name: name('Oila', 'Семейный', 'Family'),
    description: null,
    maxMembers: 6,
    features,
    prices: [price(31, 'month', 4_500_000), price(32, 'year', 45_000_000)],
  },
];
const iso = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();
const wait = <T>(v: T) => new Promise<T>((r) => setTimeout(() => r(v), 200));

const card = (id: number, over: Partial<PaymentMethodView>): PaymentMethodView => ({
  id: uuid(id),
  provider: 'card',
  brand: 'visa',
  last4: '1234',
  expMonth: 7,
  expYear: 2029,
  isDefault: true,
  status: 'active',
  ...over,
});

/** `family` / `past_due` personasi: obuna ekranining to'la holati (a'zolar, taklif, ikki karta). */
function personaSubscription(): { sub: SubscriptionView; cards: PaymentMethodView[] } | null {
  const persona = mockPersona();
  if (persona !== 'family' && persona !== 'past_due') return null;
  const late = persona === 'past_due';
  const plan = PLANS[late ? 0 : 2]!;
  const cards = [
    card(202, { brand: 'mastercard', last4: '4477' }),
    card(203, { provider: 'payme', brand: null, last4: '8600', isDefault: false }),
  ];
  const member = (
    n: number,
    displayName: string | null,
    over: Partial<SubscriptionView['members'][number]> = {},
  ): SubscriptionView['members'][number] => ({
    id: uuid(300 + n),
    userId: displayName ? uuid(400 + n) : null,
    displayName,
    role: 'member',
    status: 'active',
    invitePhoneMasked: null,
    inviteExpiresAt: null,
    joinedAt: iso(-20),
    ...over,
  });
  return {
    cards,
    sub: {
      id: uuid(100),
      role: 'owner',
      status: late ? 'past_due' : 'active',
      plan: { id: plan.id, code: plan.code, name: plan.name, maxMembers: plan.maxMembers },
      price: plan.prices[0]!,
      provider: 'card',
      currentPeriodStart: iso(late ? -31 : -10),
      currentPeriodEnd: iso(late ? -1 : 20),
      trialEndsAt: null,
      graceUntil: late ? iso(2) : null,
      autoRenew: true,
      cancelAtPeriodEnd: false,
      paymentMethod: cards[0]!,
      members: late
        ? [member(1, 'Dilnoza', { role: 'owner' })]
        : [
            member(1, 'Dilnoza', { role: 'owner' }),
            member(2, 'Abdurahmon Mirzayevich Toʻxtasinov'),
            member(3, null, {
              status: 'invited',
              invitePhoneMasked: '+998 90 *** ** 67',
              inviteExpiresAt: iso(2),
              joinedAt: null,
            }),
          ],
      pendingChange: late
        ? null
        : { planPriceId: PLANS[1]!.prices[0]!.id, planCode: 'duo', effectiveAt: iso(20) },
    },
  };
}

export function createMockBillingApi(): MobileBillingApi {
  const seed = personaSubscription();
  let sub: SubscriptionView | null = seed?.sub ?? null;
  let cards: PaymentMethodView[] = seed?.cards ?? [];
  const payments: PaymentView[] = [0, 1, 2, 3].map((i) => ({
    id: uuid(500 + i),
    status: 'succeeded',
    provider: i % 2 ? 'click' : 'payme',
    purpose: 'subscription',
    kind: i === 3 ? 'new' : 'renewal',
    amountMinor: 2_500_000,
    refundedMinor: 0,
    currency: 'UZS',
    planCode: 'individual',
    createdAt: iso(-30 * i),
    paidAt: iso(-30 * i),
    failureCode: null,
    receiptUrl: 'https://ofd.soliq.uz/check?t=EP000000000025&r=1',
    redirectUrl: null,
  }));
  const me = (): BillingMe => {
    // Persona (EXPO_PUBLIC_MOCK_PERSONA): `trial` — xush kelibsiz sinov, `premium` — obunasiz ham Premium (sinov uchun).
    const persona = mockPersona();
    const trialEndsAt = !sub && persona === 'trial' ? mockPersonaEntitlement().trialEndsAt : null;
    const premium = Boolean(sub) || persona !== 'free';
    return {
      entitlement: {
        premium,
        source: sub
          ? 'subscription'
          : trialEndsAt
            ? 'trial'
            : persona === 'premium'
              ? 'all_free'
              : 'none',
        planCode: sub?.plan.code ?? null,
        subscriptionId: sub?.id ?? null,
        status: sub?.status ?? null,
        expiresAt: sub?.currentPeriodEnd ?? trialEndsAt,
        maxQuality: premium ? 'high' : 'normal',
        adFree: premium,
        offline: premium,
        unlimitedSkips: premium,
        skipLimitPerHour: premium ? 0 : 6,
        earlyAccess: premium,
        shuffleOnly: !premium,
      },
      subscription: sub,
      paymentMethods: cards,
      trialAvailable: !sub && persona === 'free',
      allFreeMode: false,
    };
  };
  const need = () => sub ?? Promise.reject(new ApiError(404, 'NO_SUBSCRIPTION', 'No subscription'));
  return {
    plans: () =>
      wait({ allFreeMode: false, providers: ['payme', 'click', 'uzum', 'card'], plans: PLANS }),
    me: () => wait(me()),
    async checkout(input) {
      const plan = PLANS.find((p) => p.prices.some((x) => x.id === input.planPriceId));
      if (!plan) throw new ApiError(404, 'PLAN_NOT_FOUND', 'Plan not found');
      sub = {
        id: uuid(100),
        role: 'owner',
        status: 'trialing',
        plan: { id: plan.id, code: plan.code, name: plan.name, maxMembers: plan.maxMembers },
        price: plan.prices.find((p) => p.id === input.planPriceId)!,
        provider: 'manual',
        currentPeriodStart: iso(0),
        currentPeriodEnd: iso(30),
        trialEndsAt: iso(30),
        graceUntil: null,
        autoRenew: false,
        cancelAtPeriodEnd: false,
        paymentMethod: null,
        members: [
          {
            id: uuid(301),
            userId: uuid(401),
            displayName: 'Aziz',
            role: 'owner',
            status: 'active',
            invitePhoneMasked: null,
            inviteExpiresAt: null,
            joinedAt: iso(0),
          },
        ],
        pendingChange: null,
      };
      return wait({
        kind: 'activated' as const,
        subscriptionId: sub.id,
        status: 'trialing' as const,
        reason: 'trial' as const,
      });
    },
    payment: (id) =>
      wait<PaymentView>({
        id,
        status: 'succeeded',
        provider: 'payme',
        purpose: 'subscription',
        kind: 'new',
        amountMinor: 2_500_000,
        refundedMinor: 0,
        currency: 'UZS',
        planCode: 'individual',
        createdAt: iso(0),
        paidAt: iso(0),
        failureCode: null,
        receiptUrl: null,
        redirectUrl: null,
      }),
    payments: (cursor) => {
      if (!sub) return wait({ items: [], nextCursor: null });
      const start = cursor ? Number(cursor) : 0;
      return wait({
        items: payments.slice(start, start + 2),
        nextCursor: start + 2 < payments.length ? String(start + 2) : null,
      });
    },
    validatePromo: (code, planPriceId) => {
      const price =
        PLANS.flatMap((p) => p.prices).find((p) => p.id === planPriceId)?.amountMinor ?? 0;
      return wait(
        code === 'ZORNAVO2027'
          ? {
              valid: true,
              type: 'percent_off' as const,
              discountMinor: price / 2,
              finalAmountMinor: price / 2,
              extraDays: 0,
              reason: null,
            }
          : {
              valid: false,
              type: null,
              discountMinor: 0,
              finalAmountMinor: price,
              extraDays: 0,
              reason: 'not_found',
            },
      );
    },
    change: async (planPriceId) => {
      const s = await need();
      const plan = PLANS.find((p) => p.prices.some((x) => x.id === planPriceId))!;
      const effectiveAt = s.currentPeriodEnd ?? iso(30);
      sub = { ...s, pendingChange: { planPriceId, planCode: plan.code, effectiveAt } };
      return wait({ kind: 'scheduled' as const, effectiveAt });
    },
    cancelPendingChange: async () => {
      const s = await need();
      sub = { ...s, pendingChange: null };
      return wait(sub);
    },
    // Qo'lda uzaytirish: mock'da darhol faollashadi (haqiqiy rejimda to'lov sahifasi).
    renew: async () => {
      const s = await need();
      sub = { ...s, status: 'active', graceUntil: null, currentPeriodEnd: iso(30) };
      return wait({
        kind: 'activated' as const,
        subscriptionId: s.id,
        status: 'active' as const,
        reason: 'free' as const,
      });
    },
    setDefaultCard: async (id) => {
      cards = cards.map((c) => ({ ...c, isDefault: c.id === id }));
      return wait(cards);
    },
    removeCard: async (id) => {
      cards = cards.filter((c) => c.id !== id);
    },
    // Mock: brauzer o'rniga darhol qaytish ekraniga (deep link) — haqiqiy rejimda Octo sahifasi.
    startCardBind: async () =>
      wait({
        bindId: 'mockbind_0123456789abcdefghijklm',
        redirectUrl: 'zornavo://premium/return?bind=mockbind_0123456789abcdefghijklm',
        expiresAt: iso(1 / 24),
      }),
    cardBindStatus: (bindId) => {
      if (cards.length === 0) {
        cards = [card(201, {})];
        if (sub) sub = { ...sub, autoRenew: !sub.cancelAtPeriodEnd, paymentMethod: cards[0]! };
      }
      return wait({ bindId, status: 'succeeded' as const, method: cards[0]!, failureCode: null });
    },
    cancel: async () => {
      const s = await need();
      sub = { ...s, cancelAtPeriodEnd: true, autoRenew: false };
      return wait(sub);
    },
    resume: async () => {
      const s = await need();
      sub = { ...s, cancelAtPeriodEnd: false };
      return wait(sub);
    },
    invite: async () => {
      await need();
      return wait({
        memberId: uuid(304),
        inviteToken: 'mock-invite-token-0123456789abcdef0123',
        inviteUrl:
          'https://zornavo.com/premium/invite?token=mock-invite-token-0123456789abcdef0123',
        expiresAt: iso(3),
      });
    },
    removeMember: async () => wait(await need()),
    leave: async () => {
      sub = null;
    },
    previewInvite: (token) =>
      token.startsWith('mock')
        ? wait({
            planCode: 'family' as const,
            planName: PLANS[2]!.name,
            ownerName: 'Aziz',
            expiresAt: iso(2),
          })
        : Promise.reject(new ApiError(404, 'INVITE_INVALID', 'Invalid')),
    acceptInvite: async () => wait(sub ?? (await need())),
  };
}
