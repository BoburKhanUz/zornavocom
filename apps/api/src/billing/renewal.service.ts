import { Injectable, Logger } from '@nestjs/common';
import type { Prisma, Subscription } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { CheckoutService } from './checkout.service';
import { readPaymentMeta, readSubMeta, toJson } from './core/payment-meta';
import { addDays, addHours } from './core/periods';
import { BillingEntitlementService } from './entitlement.service';
import { PaymentMethodsService } from './payment-methods.service';
import { PaymentsService } from './payments.service';
import { ProviderRegistry } from './providers/provider.registry';
import { isUniqueViolation, SubscriptionLifecycle } from './subscription-lifecycle.service';
import { WelcomeTrialService } from './welcome-trial.service';

export interface SweepResult {
  charged: number;
  chargeFailed: number;
  pastDue: number;
  expired: number;
  canceled: number;
  reminders: number;
  /** Xush kelibsiz sinov eslatmalari va "sinov tugadi" xabarlari. */
  trialReminders: number;
  skippedFreeMode: number;
}

/**
 * Uzaytirish va holat o'tishlari (worker `billing.sweep` / `billing.charge`). Idempotent:
 * bir davr uchun bitta to'lov (`payments_subscription_period_uniq`), holat o'tishlari qulf ostida.
 *
 * `all_free_mode` yoqilgan bo'lsa: hech kimdan pul yechilmaydi va obunalar tugatilmaydi ("muzlatiladi");
 * rejim o'chirilgach keyingi sweep muddati o'tganlarni odatdagidek qayta ishlaydi.
 */
@Injectable()
export class RenewalService {
  private readonly logger = new Logger(RenewalService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly lifecycle: SubscriptionLifecycle,
    private readonly payments: PaymentsService,
    private readonly methods: PaymentMethodsService,
    private readonly providers: ProviderRegistry,
    private readonly checkout: CheckoutService,
    private readonly entitlements: BillingEntitlementService,
    private readonly welcomeTrial: WelcomeTrialService,
  ) {}

  async sweep(now = new Date(), limit = 500): Promise<SweepResult> {
    const res: SweepResult = {
      charged: 0,
      chargeFailed: 0,
      pastDue: 0,
      expired: 0,
      canceled: 0,
      reminders: 0,
      trialReminders: 0,
      skippedFreeMode: 0,
    };
    if (await this.settings.get('all_free_mode')) {
      res.skippedFreeMode = 1;
      return res;
    }
    const lead = await this.settings.get('billing_renewal_lead_hours');

    // 1) Saqlangan karta bilan avtomatik yechish (davr tugashidan `lead` soat oldin) va qayta urinishlar.
    const due = await this.prisma.subscription.findMany({
      where: {
        autoRenew: true,
        cancelAtPeriodEnd: false,
        paymentMethodId: { not: null },
        OR: [
          { status: 'active', currentPeriodEnd: { lte: addHours(now, lead) } },
          { status: 'trialing', trialEndsAt: { lte: addHours(now, lead) } },
          { status: 'past_due' },
        ],
      },
      take: limit,
    });
    const retrySchedule = await this.settings.get('billing_renewal_retry_hours');
    for (const sub of due) {
      const meta = readSubMeta(sub.metadata);
      if (meta.nextRetryAt && Date.parse(meta.nextRetryAt) > now.getTime()) continue;
      if ((meta.retryCount ?? 0) > retrySchedule.length) continue; // urinishlar tugadi — qo'lda to'lov kutiladi
      if (sub.status === 'past_due' && !meta.nextRetryAt && (meta.retryCount ?? 0) > 0) continue;
      const r = await this.charge(sub.id, now).catch((err) => {
        this.logger.error({ err, subscriptionId: sub.id }, 'Avtomatik yechish xatosi');
        return 'failed' as const;
      });
      if (r === 'succeeded') res.charged++;
      else if (r === 'failed') res.chargeFailed++;
    }

    // 2) Davr tugadi: bekor qilingan → canceled; to'lanmagan → past_due (imtiyoz).
    const ended = await this.prisma.subscription.findMany({
      where: {
        OR: [
          { status: 'active', currentPeriodEnd: { lte: now } },
          { status: 'trialing', trialEndsAt: { lte: now } },
        ],
      },
      take: limit,
    });
    for (const sub of ended) {
      const users = await this.prisma.$transaction(async (tx) => {
        await this.lifecycle.lockSubscription(tx, sub.id);
        const cur = await tx.subscription.findUniqueOrThrow({ where: { id: sub.id } });
        const end = cur.status === 'trialing' ? cur.trialEndsAt : cur.currentPeriodEnd;
        if ((cur.status !== 'active' && cur.status !== 'trialing') || !end || end > now)
          return null; // parallel uzaytirildi
        if (cur.cancelAtPeriodEnd) {
          res.canceled++;
          return (await this.lifecycle.end(tx, cur, 'canceled', 'canceled_by_user', now))
            .affectedUserIds;
        }
        res.pastDue++;
        const r = await this.lifecycle.setPastDue(tx, cur, now);
        if (cur.paymentMethodId && cur.autoRenew) await this.scheduleRetry(tx, cur, now);
        return r.affectedUserIds;
      });
      if (users) await this.entitlements.invalidate(users);
    }

    // 3) Imtiyoz davri tugadi → expired.
    const graceOver = await this.prisma.subscription.findMany({
      where: { status: 'past_due', graceUntil: { lte: now } },
      take: limit,
    });
    for (const sub of graceOver) {
      const users = await this.prisma.$transaction(async (tx) => {
        await this.lifecycle.lockSubscription(tx, sub.id);
        const cur = await tx.subscription.findUniqueOrThrow({ where: { id: sub.id } });
        if (cur.status !== 'past_due' || !cur.graceUntil || cur.graceUntil > now) return null;
        res.expired++;
        return (await this.lifecycle.end(tx, cur, 'expired', 'grace_expired', now)).affectedUserIds;
      });
      if (users) await this.entitlements.invalidate(users);
    }

    // 4) Karta saqlanmaganlarga eslatma (davr tugashidan N kun oldin, bir marta).
    const days = await this.settings.get('billing_renewal_reminder_days');
    if (days > 0) {
      const soon = await this.prisma.subscription.findMany({
        where: {
          cancelAtPeriodEnd: false,
          OR: [
            { status: 'active', currentPeriodEnd: { gt: now, lte: addDays(now, days) } },
            { status: 'trialing', trialEndsAt: { gt: now, lte: addDays(now, days) } },
          ],
          AND: [{ OR: [{ paymentMethodId: null }, { autoRenew: false }] }],
        },
        take: limit,
      });
      for (const sub of soon) {
        const end = (
          sub.status === 'trialing' ? sub.trialEndsAt : sub.currentPeriodEnd
        )!.toISOString();
        const meta = readSubMeta(sub.metadata);
        if (meta.lastReminderFor === end) continue;
        await this.prisma.$transaction(async (tx) => {
          await tx.subscription.update({
            where: { id: sub.id },
            data: { metadata: toJson({ ...meta, lastReminderFor: end }) as Prisma.InputJsonValue },
          });
          await this.lifecycle.notify(
            tx,
            sub.userId,
            'subscription',
            'notifications.billing.renewal_reminder',
            { until: end },
          );
        });
        res.reminders++;
      }
    }

    // 5) Xush kelibsiz sinov: tugashidan oldin eslatmalar va "sinov tugadi".
    const wt = await this.welcomeTrial.sweep(now, limit);
    res.trialReminders = wt.reminders + wt.ended;
    return res;
  }

  private async scheduleRetry(
    tx: Prisma.TransactionClient,
    sub: Subscription,
    now: Date,
  ): Promise<void> {
    const schedule = await this.settings.get('billing_renewal_retry_hours');
    const meta = readSubMeta(sub.metadata);
    const n = meta.retryCount ?? 0;
    if (n >= schedule.length) {
      delete meta.nextRetryAt;
    } else {
      meta.nextRetryAt = addHours(now, schedule[n]).toISOString();
    }
    await tx.subscription.update({
      where: { id: sub.id },
      data: { metadata: toJson(meta) as Prisma.InputJsonValue },
    });
  }

  /** Bitta obunani saqlangan karta bilan uzaytirish. Natija: succeeded | pending | failed | skipped. */
  async charge(
    subscriptionId: string,
    now = new Date(),
  ): Promise<'succeeded' | 'pending' | 'failed' | 'skipped'> {
    if (await this.settings.get('all_free_mode')) return 'skipped';
    const sub = await this.prisma.subscription.findUnique({
      where: { id: subscriptionId },
      include: { plan: true, planPrice: true, paymentMethod: true },
    });
    if (
      !sub ||
      !sub.paymentMethod ||
      sub.paymentMethod.status !== 'active' ||
      !sub.autoRenew ||
      sub.cancelAtPeriodEnd
    )
      return 'skipped';
    if (!['active', 'trialing', 'past_due'].includes(sub.status)) return 'skipped';
    const periodStart = sub.status === 'trialing' ? sub.trialEndsAt : sub.currentPeriodEnd;
    if (!periodStart) return 'skipped';
    const adapter = this.providers.get(sub.paymentMethod.provider);
    if (!adapter?.chargeSaved || !adapter.isConfigured()) return 'skipped';
    const price = await this.checkout.renewalPrice(sub);

    let payment;
    try {
      payment = await this.prisma.$transaction((tx) =>
        this.checkout.createPayment(tx, {
          userId: sub.userId,
          sub,
          provider: sub.paymentMethod!.provider as 'payme' | 'click' | 'card',
          amount: price.amountMinor,
          billingPeriodStart: periodStart,
          paymentMethodId: sub.paymentMethod!.id,
          meta: {
            kind: 'renewal',
            planPriceId: price.id,
            returnTo: 'web',
            extraDays: 0,
            auto: true,
          },
        }),
      );
    } catch (err) {
      if (isUniqueViolation(err)) return 'skipped'; // bu davr uchun to'lov allaqachon bor (takroriy job)
      throw err;
    }

    const result = await adapter.chargeSaved(payment, this.methods.decryptToken(sub.paymentMethod));
    if (result.meta) {
      await this.prisma.payment.update({
        where: { id: payment.id },
        data: {
          metadata: toJson({
            ...(payment.metadata as object),
            ...result.meta,
          }) as Prisma.InputJsonValue,
        },
      });
    }
    if (result.status === 'succeeded') {
      // Click: callback kelmasligi ham mumkin — providerTransactionId bilan o'zimiz yakunlaymiz (idempotent).
      if (result.providerTransactionId)
        await this.payments.markSucceeded(payment.id, {
          providerTransactionId: result.providerTransactionId,
        });
      return 'succeeded';
    }
    if (result.status === 'pending') return 'pending';
    await this.payments.markCanceled(payment.id, 'failed', {
      code: result.failureCode,
      message: result.failureMessage,
    });
    await this.prisma.$transaction(async (tx) => {
      await this.lifecycle.lockSubscription(tx, sub.id);
      const cur = await tx.subscription.findUniqueOrThrow({ where: { id: sub.id } });
      const meta = readSubMeta(cur.metadata);
      meta.retryCount = (meta.retryCount ?? 0) + 1;
      await tx.subscription.update({
        where: { id: sub.id },
        data: { metadata: toJson(meta) as Prisma.InputJsonValue },
      });
      await this.scheduleRetry(tx, { ...cur, metadata: toJson(meta) as Prisma.JsonValue }, now);
      await this.lifecycle.notify(
        tx,
        sub.userId,
        'payment',
        'notifications.billing.payment_failed',
        { code: result.failureCode ?? null },
      );
    });
    return 'failed';
  }

  /** Muddati o'tgan kutilayotgan to'lovlarni bekor qilish (promo bo'shatiladi). */
  async expirePending(now = new Date()): Promise<number> {
    const ttl = await this.settings.get('billing_pending_payment_ttl_minutes');
    const rows = await this.prisma.payment.findMany({
      where: {
        OR: [
          { status: 'pending', createdAt: { lt: new Date(now.getTime() - ttl * 60_000) } },
          // Provayder tranzaksiyasi ochilgan, lekin 24 soatdan beri yakunlanmagan.
          {
            status: 'processing',
            createdAt: { lt: new Date(now.getTime() - Math.max(ttl, 1440) * 60_000) },
          },
        ],
      },
      take: 1000,
    });
    let n = 0;
    for (const p of rows) {
      const meta = readPaymentMeta(p.metadata);
      if (meta?.expiresAt && Date.parse(meta.expiresAt) > now.getTime()) continue;
      if (await this.payments.markCanceled(p.id, 'canceled', { code: 'expired' })) n++;
    }
    return n;
  }
}
