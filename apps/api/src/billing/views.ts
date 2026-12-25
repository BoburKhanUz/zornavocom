import type {
  FiscalReceipt,
  Payment,
  PaymentMethod,
  Plan,
  PlanPrice,
  Subscription,
  SubscriptionMember,
} from '@prisma/client';
import type {
  PaymentMethodView,
  PaymentView,
  PlanCode,
  SubscriptionMemberView,
  SubscriptionView,
} from '@zornavo/shared';
import { minorToNumber } from './core/money';
import { readPaymentMeta, readSubMeta } from './core/payment-meta';

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

export function maskPhone(p: string | null | undefined): string | null {
  if (!p) return null;
  return p.length > 6 ? `${p.slice(0, 6)}***${p.slice(-2)}` : '***';
}

export function priceView(p: PlanPrice) {
  return {
    id: p.id,
    period: p.period,
    intervalCount: p.intervalCount,
    currency: p.currency,
    amountMinor: minorToNumber(p.amountMinor),
    trialDays: p.trialDays,
  };
}

export function paymentMethodView(m: PaymentMethod): PaymentMethodView {
  return {
    id: m.id,
    provider: m.provider,
    brand: m.brand ?? null,
    last4: m.last4 ?? null,
    expMonth: m.expMonth ?? null,
    expYear: m.expYear ?? null,
    isDefault: m.isDefault,
    status: m.status,
  };
}

export function memberView(
  m: SubscriptionMember & { user: { displayName: string } | null },
): SubscriptionMemberView {
  return {
    id: m.id,
    userId: m.userId,
    displayName: m.user?.displayName ?? null,
    role: m.role,
    status: m.status,
    invitePhoneMasked: maskPhone(m.invitePhone),
    inviteExpiresAt: iso(m.inviteExpiresAt),
    joinedAt: iso(m.joinedAt),
  };
}

export function subscriptionView(
  s: Subscription & {
    plan: Plan;
    planPrice: PlanPrice | null;
    paymentMethod?: PaymentMethod | null;
  },
  role: 'owner' | 'member',
  members: (SubscriptionMember & { user: { displayName: string } | null })[],
  pendingPlanCode: PlanCode | null,
): SubscriptionView {
  const meta = readSubMeta(s.metadata);
  return {
    id: s.id,
    role,
    status: s.status,
    plan: {
      id: s.plan.id,
      code: s.plan.code as PlanCode,
      name: s.plan.nameI18n as Record<string, string>,
      maxMembers: s.plan.maxMembers,
    },
    price: s.planPrice ? priceView(s.planPrice) : null,
    provider: s.provider,
    currentPeriodStart: iso(s.currentPeriodStart),
    currentPeriodEnd: iso(s.currentPeriodEnd),
    trialEndsAt: iso(s.trialEndsAt),
    graceUntil: iso(s.graceUntil),
    autoRenew: s.autoRenew,
    cancelAtPeriodEnd: s.cancelAtPeriodEnd,
    paymentMethod:
      role === 'owner' && s.paymentMethod && s.paymentMethod.status === 'active'
        ? paymentMethodView(s.paymentMethod)
        : null,
    members:
      role === 'owner'
        ? members.filter((m) => m.status === 'active' || m.status === 'invited').map(memberView)
        : [],
    pendingChange:
      meta.pendingChange && pendingPlanCode
        ? {
            planPriceId: meta.pendingChange.planPriceId,
            planCode: pendingPlanCode,
            effectiveAt: meta.pendingChange.effectiveAt,
          }
        : null,
  };
}

export function paymentView(
  p: Payment & {
    subscription?: { plan: { code: string } } | null;
    fiscalReceipts?: FiscalReceipt[];
  },
): PaymentView {
  const meta = readPaymentMeta(p.metadata);
  const receipt = p.fiscalReceipts?.find((r) => r.type === 'sale' && r.status === 'issued');
  const pending =
    p.status === 'pending' && meta?.expiresAt && Date.parse(meta.expiresAt) > Date.now();
  return {
    id: p.id,
    status: p.status,
    provider: p.provider,
    purpose: p.purpose,
    kind: meta?.kind ?? null,
    amountMinor: minorToNumber(p.amountMinor),
    refundedMinor: minorToNumber(p.refundedMinor),
    currency: p.currency,
    planCode: (p.subscription?.plan.code as PlanCode | undefined) ?? null,
    createdAt: p.createdAt.toISOString(),
    paidAt: iso(p.paidAt),
    failureCode: p.failureCode,
    receiptUrl: receipt?.qrCodeUrl ?? null,
    redirectUrl: pending ? (meta?.redirectUrl ?? null) : null,
  };
}
