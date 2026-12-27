import { Injectable, Logger } from '@nestjs/common';
import type { Payment, Plan, PlanPrice, Prisma, Subscription } from '@prisma/client';
import {
  BILLING_ERROR_CODES,
  type ChangePlanRequest,
  type ChangePlanResponse,
  type CheckoutProvider,
  type CheckoutRequest,
  type CheckoutResponse,
  type PromoValidateResponse,
} from '@zornavo/shared';
import { Errors } from '../common/errors/app-exception';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { BillingConfig } from './billing.config';
import { minorToNumber, prorate } from './core/money';
import { newOrderRef } from './core/order-ref';
import { readPaymentMeta, readSubMeta, toJson, type PaymentMeta } from './core/payment-meta';
import { addMinutes, addPeriod } from './core/periods';
import { BillingEntitlementService, LIVE_SUBSCRIPTION_STATUSES } from './entitlement.service';
import { PaymentsService } from './payments.service';
import { PromoService, type PromoQuote } from './promo.service';
import { ProviderRegistry } from './providers/provider.registry';
import {
  isUniqueViolation,
  SubscriptionLifecycle,
  type Tx,
} from './subscription-lifecycle.service';

type PriceWithPlan = PlanPrice & { plan: Plan };
const DAY_MS = 86_400_000;

/**
 * Checkout → to'lov → faollashtirish. To'lovli yo'l: `pending` obuna + `pending` to'lov (order_ref) yaratiladi,
 * provayder checkout havolasi qaytariladi; faollashtirish provayder callback'ida (PaymentsService.markSucceeded).
 * To'lovsiz yo'l: sinov muddati, promo bepul davr yoki 100% chegirma — darhol `trialing`/`active`.
 */
@Injectable()
export class CheckoutService {
  private readonly logger = new Logger(CheckoutService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly config: BillingConfig,
    private readonly providers: ProviderRegistry,
    private readonly promos: PromoService,
    private readonly lifecycle: SubscriptionLifecycle,
    private readonly payments: PaymentsService,
    private readonly entitlements: BillingEntitlementService,
  ) {}

  private async assertChargesAllowed(): Promise<void> {
    if (await this.settings.get('all_free_mode'))
      throw Errors.conflict(
        BILLING_ERROR_CODES.freeMode,
        "Hozir hamma uchun bepul — to'lov talab qilinmaydi",
      );
  }

  async loadPrice(planPriceId: string, now = new Date()): Promise<PriceWithPlan> {
    const price = await this.prisma.planPrice.findUnique({
      where: { id: planPriceId },
      include: { plan: true },
    });
    if (
      !price ||
      !price.isActive ||
      !price.plan.isActive ||
      !price.plan.isPublic ||
      (price.validFrom && price.validFrom > now) ||
      (price.validTo && price.validTo <= now)
    )
      throw Errors.notFound('Tarif topilmadi', BILLING_ERROR_CODES.planNotFound);
    return price;
  }

  private async assertStudent(userId: string, plan: Plan): Promise<void> {
    if (!plan.requiresStudentVerification) return;
    const ok = await this.prisma.studentVerification.count({
      where: {
        userId,
        status: 'approved',
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
    });
    if (!ok)
      throw Errors.forbidden('Talaba tarifi uchun tasdiq kerak', 'STUDENT_VERIFICATION_REQUIRED');
  }

  async trialAvailable(userId: string): Promise<boolean> {
    if (!(await this.settings.get('billing_trial_once_per_user'))) return true;
    // Xush kelibsiz sinovdan foydalangan — tarif sinovi qayta berilmaydi (bir foydalanuvchiga bitta sinov).
    const u = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { welcomeTrialStartedAt: true },
    });
    if (u?.welcomeTrialStartedAt) return false;
    return (
      (await this.prisma.subscription.count({ where: { userId, trialEndsAt: { not: null } } })) ===
      0
    );
  }

  private periodDays(price: PlanPrice, from = new Date()): number {
    return Math.round(
      (addPeriod(from, price.period, price.intervalCount).getTime() - from.getTime()) / DAY_MS,
    );
  }

  async validatePromo(
    userId: string,
    code: string,
    planPriceId: string,
  ): Promise<PromoValidateResponse> {
    const price = await this.loadPrice(planPriceId);
    try {
      const q = await this.promos.quote(code, price, userId);
      return {
        valid: true,
        type: q.promo.type,
        discountMinor: minorToNumber(q.discountMinor),
        finalAmountMinor: minorToNumber(q.finalAmountMinor),
        extraDays: q.extraDays,
        reason: null,
      };
    } catch (err) {
      const details = (err as { details?: { reason?: string } }).details;
      const code2 = (err as { code?: string }).code;
      return {
        valid: false,
        type: null,
        discountMinor: 0,
        finalAmountMinor: minorToNumber(price.amountMinor),
        extraDays: 0,
        reason: details?.reason ?? code2 ?? 'invalid',
      };
    }
  }

  async checkout(userId: string, req: CheckoutRequest, locale: string): Promise<CheckoutResponse> {
    await this.assertChargesAllowed();
    const price = await this.loadPrice(req.planPriceId);
    await this.assertStudent(userId, price.plan);
    if (await this.lifecycle.otherLivePremium(this.prisma as unknown as Tx, userId))
      throw Errors.conflict(
        BILLING_ERROR_CODES.alreadyPremium,
        'Sizda allaqachon faol Premium bor',
      );

    const quote = req.promoCode ? await this.promos.quote(req.promoCode, price, userId) : null;
    const trial =
      !quote && req.useTrial && price.trialDays > 0 && (await this.trialAvailable(userId));

    if (trial || quote?.noPayment) {
      const reason: 'trial' | 'promo' = trial ? 'trial' : 'promo';
      const days = trial ? price.trialDays : quote!.extraDays || this.periodDays(price);
      const result = await this.prisma.$transaction(async (tx) => {
        const redemptionId = quote ? await this.promos.reserve(tx, quote, userId) : null;
        const r = await this.lifecycle.startWithoutPayment(tx, {
          userId,
          price,
          reason,
          days,
          promoRedemptionId: redemptionId,
        });
        if (redemptionId)
          await this.promos.link(tx, redemptionId, { subscriptionId: r.subscription.id });
        return r;
      });
      await this.entitlements.invalidate(result.affectedUserIds);
      return {
        kind: 'activated',
        subscriptionId: result.subscription.id,
        status: result.subscription.status,
        reason,
      };
    }

    const adapter = await this.providers.requireEnabled(req.provider);
    const amount = quote ? quote.finalAmountMinor : price.amountMinor;
    const payment = await this.prisma.$transaction(async (tx) => {
      const sub = await tx.subscription.create({
        data: {
          userId,
          planId: price.planId,
          planPriceId: price.id,
          status: 'pending',
          provider: req.provider,
          autoRenew: false,
        },
      });
      await this.lifecycle.recordEvent(tx, sub.id, null, 'pending', 'checkout');
      return this.createPayment(tx, {
        userId,
        sub,
        provider: req.provider,
        amount,
        meta: { kind: 'new', planPriceId: price.id, returnTo: req.returnTo, extraDays: 0 },
        quote,
      });
    });
    return this.redirect(payment, adapter.provider, userId, locale, price);
  }

  /** Qo'lda uzaytirish (saqlangan karta yo'q, sinov tugayapti yoki imtiyoz davrida). */
  async renew(
    userId: string,
    req: { provider: CheckoutProvider; returnTo: 'web' | 'mobile' },
    locale: string,
  ): Promise<CheckoutResponse> {
    await this.assertChargesAllowed();
    const sub = await this.ownedLive(userId);
    const reminderDays = await this.settings.get('billing_renewal_reminder_days');
    const periodStart =
      sub.status === 'trialing' ? (sub.trialEndsAt ?? sub.currentPeriodEnd) : sub.currentPeriodEnd;
    if (!periodStart) throw Errors.conflict('RENEWAL_NOT_DUE', 'Uzaytirish hali kerak emas');
    const dueWindowMs = Math.max(reminderDays, 7) * DAY_MS;
    if (sub.status === 'active' && periodStart.getTime() - Date.now() > dueWindowMs)
      throw Errors.conflict('RENEWAL_NOT_DUE', 'Uzaytirish hali kerak emas');
    const price = await this.renewalPrice(sub);
    const adapter = await this.providers.requireEnabled(req.provider);

    const existing = await this.prisma.payment.findFirst({
      where: {
        subscriptionId: sub.id,
        billingPeriodStart: periodStart,
        status: { in: ['pending', 'processing', 'succeeded'] },
      },
    });
    if (existing?.status === 'succeeded')
      throw Errors.conflict('RENEWAL_ALREADY_PAID', "Bu davr allaqachon to'langan");
    if (existing) {
      const meta = readPaymentMeta(existing.metadata);
      if (
        existing.provider === req.provider &&
        meta?.redirectUrl &&
        meta.expiresAt &&
        Date.parse(meta.expiresAt) > Date.now()
      ) {
        return {
          kind: 'redirect',
          paymentId: existing.id,
          provider: req.provider,
          redirectUrl: meta.redirectUrl,
          amountMinor: minorToNumber(existing.amountMinor),
          currency: existing.currency,
          expiresAt: meta.expiresAt,
        };
      }
      if (existing.status === 'processing')
        throw Errors.conflict('PAYMENT_IN_PROGRESS', "Oldingi to'lov hali yakunlanmagan");
      await this.payments.markCanceled(existing.id, 'canceled', { code: 'superseded' });
    }
    let payment: Payment;
    try {
      payment = await this.prisma.$transaction((tx) =>
        this.createPayment(tx, {
          userId,
          sub,
          provider: req.provider,
          amount: price.amountMinor,
          billingPeriodStart: periodStart,
          meta: { kind: 'renewal', planPriceId: price.id, returnTo: req.returnTo, extraDays: 0 },
        }),
      );
    } catch (err) {
      if (isUniqueViolation(err))
        throw Errors.conflict('PAYMENT_IN_PROGRESS', "Bu davr uchun to'lov allaqachon yaratilgan");
      throw err;
    }
    return this.redirect(payment, adapter.provider, userId, locale, price);
  }

  /**
   * Tarifni almashtirish (proratsiya qoidasi — apps/api/src/billing/README.md):
   * - **Upgrade** (kunlik narx oshadi yoki a'zolar soni ko'payadi) — darhol: to'lov = yangi narx − ishlatilmagan kredit
   *   (`floor(oxirgi to'lov × qolgan vaqt / davr uzunligi)`), yangi davr hozirdan boshlanadi. To'lov 0 bo'lsa darhol qo'llanadi.
   * - **Downgrade** — joriy davr oxirida (`pendingChange`), pul qaytarilmaydi; ortiqcha a'zolar o'tishda chiqariladi.
   * - Sinov (trialing) davrida — darhol, to'lovsiz (sinov muddati o'zgarmaydi).
   */
  async changePlan(
    userId: string,
    req: ChangePlanRequest,
    locale: string,
  ): Promise<ChangePlanResponse> {
    const sub = await this.ownedLive(userId);
    const next = await this.loadPrice(req.planPriceId);
    await this.assertStudent(userId, next.plan);
    if (sub.planPriceId === next.id)
      throw Errors.conflict(BILLING_ERROR_CODES.samePlan, 'Siz allaqachon shu tarifdasiz');
    const now = new Date();

    if (sub.status === 'trialing') {
      const users = await this.prisma.$transaction(async (tx) => {
        await this.lifecycle.lockSubscription(tx, sub.id);
        await tx.subscription.update({
          where: { id: sub.id },
          data: { planId: next.planId, planPriceId: next.id },
        });
        const removed = await this.lifecycle.trimMembers(tx, sub.id, next.plan.maxMembers);
        await this.lifecycle.recordEvent(tx, sub.id, sub.status, sub.status, 'plan_change.trial', {
          actorUserId: userId,
          data: { to: next.id },
        });
        return [...(await this.lifecycle.syncPremiumUntil(tx, sub.id)), ...removed];
      });
      await this.entitlements.invalidate(users);
      return { kind: 'applied' };
    }

    const cur =
      sub.planPrice ??
      (await this.prisma.planPrice.findUniqueOrThrow({ where: { id: sub.planPriceId! } }));
    const curPlan = sub.plan;
    const rate = (p: PlanPrice) =>
      Number(p.amountMinor) / (addPeriod(now, p.period, p.intervalCount).getTime() - now.getTime());
    const upgrade = rate(next) > rate(cur) || next.plan.maxMembers > curPlan.maxMembers;

    if (!upgrade) {
      const effectiveAt = (sub.currentPeriodEnd ?? now).toISOString();
      const meta = readSubMeta(sub.metadata);
      meta.pendingChange = { planPriceId: next.id, effectiveAt };
      await this.prisma.$transaction(async (tx) => {
        await tx.subscription.update({
          where: { id: sub.id },
          data: { metadata: toJson(meta) as Prisma.InputJsonValue },
        });
        await this.lifecycle.recordEvent(
          tx,
          sub.id,
          sub.status,
          sub.status,
          'plan_change.scheduled',
          { actorUserId: userId, data: { to: next.id, effectiveAt } },
        );
      });
      return { kind: 'scheduled', effectiveAt };
    }

    await this.assertChargesAllowed();
    const last = await this.prisma.payment.findFirst({
      where: { subscriptionId: sub.id, status: { in: ['succeeded', 'partially_refunded'] } },
      orderBy: { paidAt: 'desc' },
    });
    const start = sub.currentPeriodStart ?? now;
    const end = sub.currentPeriodEnd ?? now;
    const credit = last
      ? prorate(
          last.amountMinor - last.refundedMinor,
          BigInt(Math.max(0, end.getTime() - now.getTime())),
          BigInt(Math.max(1, end.getTime() - start.getTime())),
        )
      : 0n;
    const charge = next.amountMinor > credit ? next.amountMinor - credit : 0n;

    if (charge === 0n) {
      const users = await this.prisma.$transaction(async (tx) => {
        await this.lifecycle.lockSubscription(tx, sub.id);
        await tx.subscription.update({
          where: { id: sub.id },
          data: {
            planId: next.planId,
            planPriceId: next.id,
            currentPeriodStart: now,
            currentPeriodEnd: addPeriod(now, next.period, next.intervalCount),
            status: 'active',
            graceUntil: null,
          },
        });
        await this.lifecycle.recordEvent(
          tx,
          sub.id,
          sub.status,
          'active',
          'plan_change.credit_covered',
          { actorUserId: userId, data: { to: next.id, credit: credit.toString() } },
        );
        return this.lifecycle.syncPremiumUntil(tx, sub.id);
      });
      await this.entitlements.invalidate(users);
      return { kind: 'applied' };
    }

    const adapter = await this.providers.requireEnabled(req.provider);
    const payment = await this.prisma.$transaction((tx) =>
      this.createPayment(tx, {
        userId,
        sub,
        provider: req.provider,
        amount: charge,
        meta: {
          kind: 'change',
          planPriceId: next.id,
          returnTo: req.returnTo,
          extraDays: 0,
          fromPlanPriceId: cur.id,
          creditMinor: credit.toString(),
        },
      }),
    );
    return this.redirect(payment, adapter.provider, userId, locale, next);
  }

  /** Egasining jonli obunasi. */
  async ownedLive(
    userId: string,
  ): Promise<Subscription & { plan: Plan; planPrice: PlanPrice | null }> {
    const sub = await this.prisma.subscription.findFirst({
      where: { userId, status: { in: [...LIVE_SUBSCRIPTION_STATUSES] } },
      include: { plan: true, planPrice: true },
    });
    if (!sub) {
      const member = await this.prisma.subscriptionMember.count({
        where: { userId, status: 'active', role: 'member' },
      });
      if (member)
        throw Errors.forbidden('Faqat obuna egasi boshqara oladi', BILLING_ERROR_CODES.notOwner);
      throw Errors.notFound("Faol obuna yo'q", BILLING_ERROR_CODES.noSubscription);
    }
    return sub;
  }

  /** Uzaytirish narxi: rejalashtirilgan downgrade yoki joriy narx (nofaol bo'lsa — shu tarifning shu davrdagi faol narxi). */
  async renewalPrice(
    sub: Subscription & { plan: Plan; planPrice: PlanPrice | null },
  ): Promise<PriceWithPlan> {
    const meta = readSubMeta(sub.metadata);
    const id = meta.pendingChange?.planPriceId ?? sub.planPriceId;
    let price = id
      ? await this.prisma.planPrice.findUnique({ where: { id }, include: { plan: true } })
      : null;
    if (!price || !price.isActive) {
      price = await this.prisma.planPrice.findFirst({
        where: { planId: sub.planId, isActive: true, period: sub.planPrice?.period ?? 'month' },
        include: { plan: true },
        orderBy: { createdAt: 'desc' },
      });
    }
    if (!price) throw Errors.notFound('Tarif narxi topilmadi', BILLING_ERROR_CODES.planNotFound);
    return price;
  }

  async createPayment(
    tx: Tx,
    input: {
      userId: string;
      sub: Subscription;
      provider: CheckoutProvider;
      amount: bigint;
      billingPeriodStart?: Date | null;
      meta: PaymentMeta;
      quote?: PromoQuote | null;
      paymentMethodId?: string | null;
    },
  ): Promise<Payment> {
    const ttl = await this.settings.get('billing_pending_payment_ttl_minutes');
    const expiresAt = addMinutes(new Date(), ttl).toISOString();
    // Tranzaksiya ichida unikal buzilish butun tx'ni bekor qiladi — shuning uchun oldindan tekshirib, band bo'lsa yangisi.
    let orderRef = newOrderRef();
    for (
      let i = 0;
      i < 5 && (await tx.payment.findUnique({ where: { orderRef }, select: { id: true } }));
      i++
    )
      orderRef = newOrderRef();
    let payment = await tx.payment.create({
      data: {
        userId: input.userId,
        subscriptionId: input.sub.id,
        purpose: 'subscription',
        provider: input.provider,
        status: 'pending',
        amountMinor: input.amount,
        currency: 'UZS',
        billingPeriodStart: input.billingPeriodStart ?? null,
        orderRef,
        paymentMethodId: input.paymentMethodId ?? null,
        metadata: toJson({ ...input.meta, expiresAt }) as Prisma.InputJsonValue,
      },
    });
    if (input.quote) {
      const redemptionId = await this.promos.reserve(tx, input.quote, input.userId, {
        subscriptionId: input.sub.id,
        paymentId: payment.id,
      });
      payment = await tx.payment.update({
        where: { id: payment.id },
        data: { promoRedemptionId: redemptionId },
      });
    }
    return payment;
  }

  private async redirect(
    payment: Payment,
    provider: CheckoutProvider,
    userId: string,
    locale: string,
    price: PriceWithPlan,
  ): Promise<Extract<CheckoutResponse, { kind: 'redirect' }>> {
    const meta = readPaymentMeta(payment.metadata)!;
    const adapter = this.providers.get(provider)!;
    let redirectUrl: string;
    try {
      const name =
        (price.plan.nameI18n as Record<string, string>)[locale] ??
        (price.plan.nameI18n as Record<string, string>)['uz-Latn'] ??
        price.plan.code;
      redirectUrl = await adapter.createRedirect({
        payment,
        returnUrl: this.config.returnUrl(meta.returnTo, payment.id),
        description: `ZoʻrNavo Premium — ${name}`,
        locale,
        userId,
      });
    } catch (err) {
      await this.payments.markCanceled(payment.id, 'failed', {
        code: 'provider_unavailable',
        message: (err as Error).message,
      });
      throw err;
    }
    await this.prisma.payment.update({
      where: { id: payment.id },
      data: {
        metadata: toJson({ ...(payment.metadata as object), redirectUrl }) as Prisma.InputJsonValue,
      },
    });
    return {
      kind: 'redirect' as const,
      paymentId: payment.id,
      provider,
      redirectUrl,
      amountMinor: minorToNumber(payment.amountMinor),
      currency: payment.currency,
      expiresAt: meta.expiresAt!,
    };
  }
}
