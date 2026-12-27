import { Injectable, Logger } from '@nestjs/common';
import {
  Prisma,
  type BillingProvider,
  type Payment,
  type Plan,
  type PlanPrice,
  type Subscription,
  type SubscriptionStatus,
} from '@prisma/client';
import { BILLING_ERROR_CODES } from '@zornavo/shared';
import { Errors } from '../common/errors/app-exception';
import { SettingsService } from '../settings/settings.service';
import { readPaymentMeta, readSubMeta, toJson } from './core/payment-meta';
import { addDays, addPeriod, splitByTashkentMonths } from './core/periods';
import { effectiveExpiry, LIVE_SUBSCRIPTION_STATUSES } from './entitlement.service';
import { restoreWelcomeTrialPremium } from './welcome-trial.service';

export type Tx = Prisma.TransactionClient;
type SubWithPlan = Subscription & { plan: Plan; planPrice: PlanPrice | null };

/** Natija: keshini tozalash kerak bo'lgan foydalanuvchilar va bildirishnomalar. */
export interface LifecycleResult {
  affectedUserIds: string[];
  subscriptionId: string | null;
  conflict?: boolean;
}

/**
 * Obuna holat mashinasi (faqat tranzaksiya ichida chaqiriladi):
 *
 * ```
 * pending ──to'lov──▶ active ──davr tugadi, to'lov yo'q──▶ past_due ──grace tugadi──▶ expired
 *    │                  ▲  │                                   │
 *    └─trial/promo─▶ trialing        └─cancelAtPeriodEnd + davr tugadi──▶ canceled
 *                       └──────────────renewal to'lovi───────────┘ (past_due → active)
 * ```
 * Bitta foydalanuvchida bitta jonli obuna va bitta faol a'zolik (DB partial unique) — bu yerda oldindan
 * tekshiriladi (foydalanuvchi qatori `FOR UPDATE` bilan qulflanadi), DB esa oxirgi kafolat.
 */
@Injectable()
export class SubscriptionLifecycle {
  private readonly logger = new Logger(SubscriptionLifecycle.name);

  constructor(private readonly settings: SettingsService) {}

  async lockUser(tx: Tx, userId: string): Promise<void> {
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
  }

  async lockPayment(tx: Tx, paymentId: string): Promise<void> {
    await tx.$queryRaw`SELECT id FROM payments WHERE id = ${paymentId}::uuid FOR UPDATE`;
  }

  async lockSubscription(tx: Tx, subscriptionId: string): Promise<void> {
    await tx.$queryRaw`SELECT id FROM subscriptions WHERE id = ${subscriptionId}::uuid FOR UPDATE`;
  }

  /** Foydalanuvchining boshqa jonli Premium'i (o'z obunasi yoki faol a'zolik), `exceptSubscriptionId` dan tashqari. */
  async otherLivePremium(
    tx: Tx,
    userId: string,
    exceptSubscriptionId?: string | null,
  ): Promise<boolean> {
    const own = await tx.subscription.count({
      where: {
        userId,
        status: { in: [...LIVE_SUBSCRIPTION_STATUSES] },
        ...(exceptSubscriptionId ? { id: { not: exceptSubscriptionId } } : {}),
      },
    });
    if (own) return true;
    const member = await tx.subscriptionMember.count({
      where: {
        userId,
        status: 'active',
        ...(exceptSubscriptionId ? { subscriptionId: { not: exceptSubscriptionId } } : {}),
      },
    });
    return member > 0;
  }

  async recordEvent(
    tx: Tx,
    subscriptionId: string,
    from: SubscriptionStatus | null,
    to: SubscriptionStatus,
    reason: string,
    extra: { paymentId?: string | null; actorUserId?: string | null; data?: unknown } = {},
  ): Promise<void> {
    await tx.subscriptionEvent.create({
      data: {
        subscriptionId,
        fromStatus: from,
        toStatus: to,
        reason,
        paymentId: extra.paymentId ?? null,
        actorUserId: extra.actorUserId ?? null,
        data: extra.data === undefined ? undefined : (toJson(extra.data) as Prisma.InputJsonValue),
      },
    });
  }

  /**
   * Muvaffaqiyatli to'lovni obunaga qo'llash (idempotent emas — chaqiruvchi to'lovni `succeeded` ga
   * birinchi marta o'tkazganda bir marta chaqiradi).
   */
  async applySucceededPayment(
    tx: Tx,
    payment: Payment,
    now = new Date(),
  ): Promise<LifecycleResult> {
    const meta = readPaymentMeta(payment.metadata);
    if (!payment.subscriptionId || !meta) return { affectedUserIds: [], subscriptionId: null };
    await this.lockSubscription(tx, payment.subscriptionId);
    const sub = await tx.subscription.findUniqueOrThrow({
      where: { id: payment.subscriptionId },
      include: { plan: true, planPrice: true },
    });
    const price = await tx.planPrice.findUniqueOrThrow({
      where: { id: meta.planPriceId },
      include: { plan: true },
    });
    await this.lockUser(tx, sub.userId);

    const isLive = (LIVE_SUBSCRIPTION_STATUSES as readonly string[]).includes(sub.status);
    let start: Date;
    if (meta.kind === 'renewal' && isLive) {
      start = payment.billingPeriodStart ?? sub.currentPeriodEnd ?? sub.trialEndsAt ?? now;
      // Juda kech to'langan bo'lsa (imtiyoz davri ham o'tib ketgan) — yangi davr hozirdan.
      if (start < now && sub.status === 'past_due' && sub.graceUntil && sub.graceUntil < now)
        start = now;
    } else {
      start = now;
    }

    // Yangi obuna (yoki tugagan obunani kech to'lov bilan tiklash): boshqa jonli Premium bo'lmasligi kerak.
    if (!isLive && (await this.otherLivePremium(tx, sub.userId, sub.id))) {
      await tx.payment.update({
        where: { id: payment.id },
        data: { metadata: toJson({ ...(payment.metadata as object), activationConflict: true }) },
      });
      this.logger.warn(
        { paymentId: payment.id },
        "To'lov faollashtirilmadi: foydalanuvchida boshqa faol Premium bor (admin qaytarishi kerak)",
      );
      await this.notify(tx, sub.userId, 'payment', 'notifications.billing.activation_conflict', {
        paymentId: payment.id,
      });
      return { affectedUserIds: [], subscriptionId: sub.id, conflict: true };
    }

    const end = addDays(addPeriod(start, price.period, price.intervalCount), meta.extraDays);
    const subMeta = readSubMeta(sub.metadata);
    if (subMeta.pendingChange && subMeta.pendingChange.planPriceId === price.id)
      delete subMeta.pendingChange;
    delete subMeta.retryCount;
    delete subMeta.nextRetryAt;
    const updated = await tx.subscription.update({
      where: { id: sub.id },
      data: {
        status: 'active',
        planId: price.planId,
        planPriceId: price.id,
        provider: payment.provider,
        currentPeriodStart: start,
        currentPeriodEnd: end,
        graceUntil: null,
        endedAt: null,
        canceledAt: meta.kind === 'new' ? null : sub.canceledAt,
        paymentMethodId: payment.paymentMethodId ?? sub.paymentMethodId,
        autoRenew:
          Boolean(payment.paymentMethodId ?? sub.paymentMethodId) && !sub.cancelAtPeriodEnd,
        promoRedemptionId: sub.promoRedemptionId ?? payment.promoRedemptionId,
        metadata: toJson(subMeta) as Prisma.InputJsonValue,
      },
      include: { plan: true, planPrice: true },
    });
    await this.ensureOwnerMember(tx, updated);
    const removed = await this.trimMembers(tx, updated.id, price.plan.maxMembers, now);
    await this.recordEvent(tx, sub.id, sub.status, 'active', `payment.${meta.kind}`, {
      paymentId: payment.id,
    });
    await this.recognizeRevenue(tx, payment, start, end);
    const users = await this.syncPremiumUntil(tx, updated.id);
    await this.notify(
      tx,
      sub.userId,
      'subscription',
      meta.kind === 'renewal' ? 'notifications.billing.renewed' : 'notifications.billing.activated',
      {
        planCode: price.plan.code,
        until: end.toISOString(),
      },
    );
    return { affectedUserIds: [...users, ...removed], subscriptionId: sub.id };
  }

  /** To'lovsiz boshlash: sinov muddati (trialing) yoki promo bepul davr (active). */
  async startWithoutPayment(
    tx: Tx,
    input: {
      userId: string;
      price: PlanPrice & { plan: Plan };
      reason: 'trial' | 'promo' | 'free';
      days: number;
      promoRedemptionId?: string | null;
    },
    now = new Date(),
  ): Promise<{ subscription: Subscription } & LifecycleResult> {
    await this.lockUser(tx, input.userId);
    if (await this.otherLivePremium(tx, input.userId))
      throw Errors.conflict(
        BILLING_ERROR_CODES.alreadyPremium,
        'Sizda allaqachon faol Premium bor',
      );
    const end = addDays(now, input.days);
    const provider: BillingProvider = input.reason === 'trial' ? 'manual' : 'promo';
    const sub = await tx.subscription.create({
      data: {
        userId: input.userId,
        planId: input.price.planId,
        planPriceId: input.price.id,
        status: input.reason === 'trial' ? 'trialing' : 'active',
        provider,
        currentPeriodStart: now,
        currentPeriodEnd: end,
        trialEndsAt: input.reason === 'trial' ? end : null,
        autoRenew: false,
        promoRedemptionId: input.promoRedemptionId ?? null,
      },
      include: { plan: true, planPrice: true },
    });
    await this.ensureOwnerMember(tx, sub);
    await this.recordEvent(tx, sub.id, null, sub.status, `start.${input.reason}`);
    const users = await this.syncPremiumUntil(tx, sub.id);
    await this.notify(
      tx,
      input.userId,
      'subscription',
      input.reason === 'trial'
        ? 'notifications.billing.trial_started'
        : 'notifications.billing.activated',
      {
        planCode: input.price.plan.code,
        until: end.toISOString(),
      },
    );
    return { subscription: sub, affectedUserIds: users, subscriptionId: sub.id };
  }

  async setPastDue(tx: Tx, sub: Subscription, now = new Date()): Promise<LifecycleResult> {
    const graceDays = await this.settings.get('subscription_grace_days');
    const base =
      sub.status === 'trialing'
        ? (sub.trialEndsAt ?? sub.currentPeriodEnd ?? now)
        : (sub.currentPeriodEnd ?? now);
    const graceUntil = addDays(base, graceDays);
    await tx.subscription.update({
      where: { id: sub.id },
      data: { status: 'past_due', graceUntil },
    });
    await this.recordEvent(tx, sub.id, sub.status, 'past_due', 'period_ended_unpaid', {
      data: { graceUntil },
    });
    const users = await this.syncPremiumUntil(tx, sub.id);
    await this.notify(tx, sub.userId, 'payment', 'notifications.billing.past_due', {
      graceUntil: graceUntil.toISOString(),
    });
    return { affectedUserIds: users, subscriptionId: sub.id };
  }

  /** Obunani yakunlash: `expired` (to'lanmadi) yoki `canceled` (bekor qilingan/qaytarilgan). A'zolar chiqariladi. */
  async end(
    tx: Tx,
    sub: Subscription,
    to: 'expired' | 'canceled',
    reason: string,
    now = new Date(),
    actorUserId?: string | null,
  ): Promise<LifecycleResult> {
    const members = await tx.subscriptionMember.findMany({
      where: { subscriptionId: sub.id, status: { in: ['active', 'invited'] } },
    });
    await tx.subscription.update({
      where: { id: sub.id },
      data: {
        status: to,
        endedAt: now,
        autoRenew: false,
        ...(to === 'canceled'
          ? { canceledAt: sub.canceledAt ?? now, cancelReason: sub.cancelReason ?? reason }
          : {}),
      },
    });
    await tx.subscriptionMember.updateMany({
      where: { subscriptionId: sub.id, status: { in: ['active', 'invited'] } },
      data: { status: 'removed', removedAt: now, inviteTokenHash: null },
    });
    const userIds = members.map((m) => m.userId).filter((x): x is string => Boolean(x));
    if (userIds.length)
      await tx.user.updateMany({ where: { id: { in: userIds } }, data: { premiumUntil: null } });
    await restoreWelcomeTrialPremium(tx, userIds);
    await this.recordEvent(tx, sub.id, sub.status, to, reason, { actorUserId });
    await this.notify(
      tx,
      sub.userId,
      'subscription',
      to === 'expired' ? 'notifications.billing.expired' : 'notifications.billing.ended',
      { reason },
    );
    return { affectedUserIds: [...userIds, sub.userId], subscriptionId: sub.id };
  }

  async ensureOwnerMember(tx: Tx, sub: Subscription): Promise<void> {
    await tx.subscriptionMember.upsert({
      where: { subscriptionId_userId: { subscriptionId: sub.id, userId: sub.userId } },
      create: {
        subscriptionId: sub.id,
        userId: sub.userId,
        role: 'owner',
        status: 'active',
        joinedAt: new Date(),
      },
      update: { role: 'owner', status: 'active', removedAt: null },
    });
  }

  /** Tarif kichrayganda ortiqcha a'zolarni (eng oxirgi qo'shilganlarni) chiqaradi. Egasi doim qoladi. */
  async trimMembers(
    tx: Tx,
    subscriptionId: string,
    maxMembers: number,
    now = new Date(),
  ): Promise<string[]> {
    const active = await tx.subscriptionMember.findMany({
      where: { subscriptionId, status: { in: ['active', 'invited'] }, role: 'member' },
      orderBy: [{ joinedAt: 'asc' }, { invitedAt: 'asc' }],
    });
    const keep = Math.max(0, maxMembers - 1);
    const drop = active.slice(keep);
    if (!drop.length) return [];
    await tx.subscriptionMember.updateMany({
      where: { id: { in: drop.map((d) => d.id) } },
      data: { status: 'removed', removedAt: now, inviteTokenHash: null },
    });
    const ids = drop.map((d) => d.userId).filter((x): x is string => Boolean(x));
    if (ids.length)
      await tx.user.updateMany({ where: { id: { in: ids } }, data: { premiumUntil: null } });
    await restoreWelcomeTrialPremium(tx, ids);
    return ids;
  }

  /** `users.premium_until` ni faol a'zolar uchun yangilaydi (media EntitlementService bilan moslik). */
  async syncPremiumUntil(tx: Tx, subscriptionId: string): Promise<string[]> {
    const sub = await tx.subscription.findUniqueOrThrow({ where: { id: subscriptionId } });
    const members = await tx.subscriptionMember.findMany({
      where: { subscriptionId, status: 'active' },
      select: { userId: true },
    });
    const ids = members.map((m) => m.userId).filter((x): x is string => Boolean(x));
    const live = (LIVE_SUBSCRIPTION_STATUSES as readonly string[]).includes(sub.status);
    const until = live
      ? effectiveExpiry(sub, await this.settings.get('subscription_grace_days'))
      : null;
    if (ids.length)
      await tx.user.updateMany({ where: { id: { in: ids } }, data: { premiumUntil: until } });
    await restoreWelcomeTrialPremium(tx, ids);
    return ids;
  }

  /** Daromadni Toshkent oylari bo'yicha tan olish (yillik tarif — 12 bo'lak). Qoldiq oxirgi bo'lakka. */
  async recognizeRevenue(tx: Tx, payment: Payment, start: Date, end: Date): Promise<void> {
    if (payment.amountMinor <= 0n || payment.currency !== 'UZS') return;
    const parts = splitByTashkentMonths(start, end);
    const total = parts.reduce((s, p) => s + p.ms, 0);
    if (!total) return;
    let allocated = 0n;
    const rows = parts.map((p, i) => {
      const gross =
        i === parts.length - 1
          ? payment.amountMinor - allocated
          : (payment.amountMinor * BigInt(p.ms)) / BigInt(total);
      allocated += gross;
      return {
        paymentId: payment.id,
        periodMonth: p.month,
        source: 'subscriptions' as const,
        grossMinor: gross,
        originalAmountMinor: gross,
      };
    });
    // Bir oyga ikki bo'lak tushmaydi (splitByTashkentMonths oylarni birlashtiradi); takroriy chaqiruv — skip.
    await tx.revenueRecognition.createMany({ data: rows, skipDuplicates: true });
  }

  /** Tranzaksiya ichida ilova bildirishnomasi (push/email yetkazish — worker). */
  async notify(
    tx: Tx,
    userId: string,
    type: 'subscription' | 'payment',
    titleKey: string,
    params: Record<string, unknown>,
  ): Promise<void> {
    await tx.notification.create({
      data: {
        userId,
        type,
        titleKey,
        params: toJson(params) as Prisma.InputJsonValue,
        data: { link: '/account/subscription' },
      },
    });
  }
}

export function isUniqueViolation(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
}

export type { SubWithPlan };
