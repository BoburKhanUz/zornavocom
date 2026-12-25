import { Injectable, Logger } from '@nestjs/common';
import type { Payment, PaymentStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { readPaymentMeta, toJson } from './core/payment-meta';
import { BillingEntitlementService, LIVE_SUBSCRIPTION_STATUSES } from './entitlement.service';
import { FiscalService } from './fiscal.service';
import { PaymentPurposeRegistry } from './payment-purpose.registry';
import { PromoService } from './promo.service';
import { SubscriptionLifecycle, type Tx } from './subscription-lifecycle.service';

export type NotPayableReason =
  | 'not_found'
  | 'not_pending'
  | 'expired'
  | 'already_premium'
  | 'subscription_gone'
  | 'already_paid';

/**
 * To'lov holatlari (provayderdan qat'i nazar yagona joy). Barcha o'tishlar tranzaksiyada, to'lov qatori
 * `FOR UPDATE` bilan qulflanadi — parallel/takroriy callback ikki marta faollashtirmaydi.
 */
@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly lifecycle: SubscriptionLifecycle,
    private readonly promo: PromoService,
    private readonly fiscal: FiscalService,
    private readonly entitlements: BillingEntitlementService,
    private readonly purposes: PaymentPurposeRegistry,
  ) {}

  findByOrderRef(orderRef: string) {
    return this.prisma.payment.findUnique({ where: { orderRef } });
  }

  /** To'lovni qabul qilish mumkinmi (Payme CheckPerform, Click prepare, Uzum check/create). */
  async notPayableReason(
    payment: Payment | null,
    now = new Date(),
    db: Tx | PrismaService = this.prisma,
  ): Promise<NotPayableReason | null> {
    if (!payment) return 'not_found';
    if (payment.status === 'succeeded') return 'already_paid';
    if (payment.status !== 'pending' && payment.status !== 'processing') return 'not_pending';
    // Obunadan boshqa maqsad (presale ...) — o'z handler'i tekshiradi.
    if (payment.purpose !== 'subscription') {
      const handler = this.purposes.get(payment.purpose);
      return handler ? handler.notPayableReason(payment, now, db as Tx) : 'not_found';
    }
    const meta = readPaymentMeta(payment.metadata);
    if (!meta || !payment.subscriptionId || !payment.userId) return 'not_found';
    if (meta.expiresAt && Date.parse(meta.expiresAt) < now.getTime()) return 'expired';
    const sub = await db.subscription.findUnique({ where: { id: payment.subscriptionId } });
    if (!sub) return 'subscription_gone';
    if (meta.kind === 'new') {
      if (await this.lifecycle.otherLivePremium(db as Tx, payment.userId, sub.id))
        return 'already_premium';
    } else if (!(LIVE_SUBSCRIPTION_STATUSES as readonly string[]).includes(sub.status)) {
      return 'subscription_gone';
    }
    return null;
  }

  /**
   * Pul yechildi → `succeeded` + obunani faollashtirish/uzaytirish + fiskal chek. Takroriy chaqiruv — no-op.
   * `db` berilsa (provayder protokoli o'z tranzaksiyasida) shu tranzaksiyada bajariladi.
   */
  async markSucceeded(
    paymentId: string,
    info: { providerTransactionId?: string | null; raw?: unknown; paidAt?: Date } = {},
    db?: Tx,
  ): Promise<{ changed: boolean; conflict: boolean; affectedUserIds: string[] }> {
    const run = async (tx: Tx) => {
      await this.lifecycle.lockPayment(tx, paymentId);
      const p = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
      if (p.status === 'succeeded' || p.status === 'refunded' || p.status === 'partially_refunded')
        return { changed: false, conflict: false, affectedUserIds: [] };
      const updated = await tx.payment.update({
        where: { id: p.id },
        data: {
          status: 'succeeded',
          paidAt: info.paidAt ?? new Date(),
          providerTransactionId: p.providerTransactionId ?? info.providerTransactionId ?? null,
          failureCode: null,
          failureMessage: null,
          ...(info.raw !== undefined
            ? { rawPayload: toJson(info.raw) as Prisma.InputJsonValue }
            : {}),
        },
      });
      const handler = this.purposes.get(updated.purpose);
      const res: { affectedUserIds: string[]; conflict?: boolean } = handler
        ? await handler.onSucceeded(tx, updated)
        : await this.lifecycle.applySucceededPayment(tx, updated);
      await this.fiscal.createSaleReceipt(tx, updated);
      return {
        changed: true,
        conflict: Boolean(res.conflict),
        affectedUserIds: res.affectedUserIds,
      };
    };
    const result = db ? await run(db) : await this.prisma.$transaction(run);
    if (result.changed && !db) await this.afterSucceeded(paymentId, result.affectedUserIds);
    return result;
  }

  /** Commit'dan keyingi ishlar (kesh, Click OFD). Tashqi tranzaksiya ishlatilganda chaqiruvchi o'zi chaqiradi. */
  async afterSucceeded(paymentId: string, affectedUserIds: string[]): Promise<void> {
    await this.entitlements.invalidate(affectedUserIds);
    void this.fiscal
      .submitClickSale(paymentId)
      .catch((err) => this.logger.warn({ err, paymentId }, 'Fiskal chek yuborilmadi'));
  }

  /** Kutilayotgan to'lovni bekor qilish (provayder rad etdi / muddati o'tdi). Promo band qilish bo'shatiladi. */
  async markCanceled(
    paymentId: string,
    status: Extract<PaymentStatus, 'canceled' | 'failed'>,
    failure?: { code?: string; message?: string },
    db?: Tx,
  ): Promise<boolean> {
    const run = async (tx: Tx) => {
      await this.lifecycle.lockPayment(tx, paymentId);
      const p = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
      if (p.status !== 'pending' && p.status !== 'processing') return false;
      await tx.payment.update({
        where: { id: p.id },
        data: {
          status,
          canceledAt: new Date(),
          failureCode: failure?.code?.slice(0, 64) ?? null,
          failureMessage: failure?.message ?? null,
        },
      });
      if (p.promoRedemptionId) await this.promo.release(tx, p.promoRedemptionId);
      await this.purposes.get(p.purpose)?.onCanceled(tx, p);
      if (p.subscriptionId) {
        // Hech qachon faollashmagan (pending) obuna — yopiladi.
        const sub = await tx.subscription.findUnique({ where: { id: p.subscriptionId } });
        const otherPending = await tx.payment.count({
          where: {
            subscriptionId: p.subscriptionId,
            status: { in: ['pending', 'processing'] },
            id: { not: p.id },
          },
        });
        if (sub?.status === 'pending' && !otherPending) {
          await tx.subscription.update({
            where: { id: sub.id },
            data: {
              status: 'canceled',
              canceledAt: new Date(),
              cancelReason: 'payment_not_completed',
              endedAt: new Date(),
            },
          });
          await this.lifecycle.recordEvent(
            tx,
            sub.id,
            'pending',
            'canceled',
            'payment_not_completed',
            { paymentId: p.id },
          );
        }
      }
      return true;
    };
    return db ? run(db) : this.prisma.$transaction(run);
  }

  /**
   * Muvaffaqiyatli to'lovni qaytarish natijasini qo'llash (provayder tomonidan bekor — Payme `CancelTransaction`
   * state 2 → -2, Uzum `reverse`, yoki admin refund muvaffaqiyatli). To'liq qaytarilsa va to'lov joriy davrni
   * qoplagan bo'lsa — obuna darhol tugaydi (`canceled`, sabab `refund`).
   */
  async applyRefund(
    tx: Tx,
    paymentId: string,
    input: {
      amountMinor: bigint;
      provider: Payment['provider'];
      providerRefundId: string | null;
      reason: string;
      requestedById?: string | null;
      raw?: unknown;
      refundId?: string;
    },
  ): Promise<{ affectedUserIds: string[]; refundId: string }> {
    await this.lifecycle.lockPayment(tx, paymentId);
    const p = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
    let refund;
    if (input.refundId) {
      refund = await tx.refund.update({
        where: { id: input.refundId },
        data: {
          status: 'succeeded',
          processedAt: new Date(),
          providerRefundId: input.providerRefundId,
          rawPayload:
            input.raw === undefined ? undefined : (toJson(input.raw) as Prisma.InputJsonValue),
        },
      });
    } else {
      if (input.providerRefundId) {
        const dup = await tx.refund.findUnique({
          where: {
            provider_providerRefundId: {
              provider: input.provider,
              providerRefundId: input.providerRefundId,
            },
          },
        });
        if (dup) return { affectedUserIds: [], refundId: dup.id };
      }
      // Admin boshlagan (provayder tasdig'ini kutayotgan) qaytarish bo'lsa — o'shani yakunlaymiz.
      const waiting = await tx.refund.findFirst({
        where: { paymentId, status: 'pending', amountMinor: input.amountMinor },
        orderBy: { createdAt: 'asc' },
      });
      if (waiting) return this.applyRefund(tx, paymentId, { ...input, refundId: waiting.id });
      refund = await tx.refund.create({
        data: {
          paymentId,
          provider: input.provider,
          amountMinor: input.amountMinor,
          currency: p.currency,
          status: 'succeeded',
          reason: input.reason,
          providerRefundId: input.providerRefundId,
          requestedById: input.requestedById ?? null,
          processedAt: new Date(),
          rawPayload:
            input.raw === undefined ? undefined : (toJson(input.raw) as Prisma.InputJsonValue),
        },
      });
    }
    const refunded =
      p.refundedMinor + input.amountMinor > p.amountMinor
        ? p.amountMinor
        : p.refundedMinor + input.amountMinor;
    const full = refunded >= p.amountMinor;
    await tx.payment.update({
      where: { id: p.id },
      data: { refundedMinor: refunded, status: full ? 'refunded' : 'partially_refunded' },
    });
    await this.fiscal.createRefundReceipt(tx, refund);

    let affected: string[] = [];
    const purposeHandler = this.purposes.get(p.purpose);
    if (purposeHandler)
      affected = (
        await purposeHandler.onRefunded(tx, p, {
          amountMinor: input.amountMinor,
          full,
          reason: input.reason,
        })
      ).affectedUserIds;
    if (full && p.subscriptionId) {
      const sub = await tx.subscription.findUnique({ where: { id: p.subscriptionId } });
      const latest = await tx.payment.findFirst({
        where: { subscriptionId: p.subscriptionId, status: { in: ['succeeded', 'refunded'] } },
        orderBy: { paidAt: 'desc' },
      });
      if (
        sub &&
        latest?.id === p.id &&
        (LIVE_SUBSCRIPTION_STATUSES as readonly string[]).includes(sub.status)
      ) {
        const r = await this.lifecycle.end(
          tx,
          sub,
          'canceled',
          'refund',
          new Date(),
          input.requestedById,
        );
        affected = r.affectedUserIds;
      }
    }
    return { affectedUserIds: affected, refundId: refund.id };
  }
}
