import { Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { BILLING_ERROR_CODES, type RefundView } from '@zornavo/shared';
import { AuditService } from '../audit/audit.service';
import { AppException, Errors } from '../common/errors/app-exception';
import { PrismaService } from '../prisma/prisma.service';
import { minorToNumber } from './core/money';
import { toJson } from './core/payment-meta';
import { BillingEntitlementService } from './entitlement.service';
import { PaymentsService } from './payments.service';
import { ProviderRegistry } from './providers/provider.registry';

export interface RefundActor {
  /** `null` — tizim (masalan, bekor qilingan presale uchun avtomatik qaytarish). */
  userId: string | null;
  ip?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
}

/**
 * Admin boshlaydigan qaytarishlar. Interfeys: `BillingRefundService.refund(paymentId, amountMinor, reason, actor)`.
 * - Provayder API'si bo'lsa (Click reversal, Octo refund) — darhol, natija `succeeded`;
 * - Payme (Subscribe API cheki) — `receipts.cancel`, yakuniy tasdiq `CancelTransaction` callback'ida (`pending` → `succeeded`);
 * - API'si yo'q (Payme checkout, Uzum) — 400 `REFUND_UNSUPPORTED`: merchant kabinetidan qaytariladi, provayder
 *   callback'i (`CancelTransaction` / `reverse`) uni avtomatik qayd etadi.
 * To'liq qaytarishda joriy davrni qoplagan to'lov bo'lsa obuna darhol tugaydi. Har bir urinish audit jurnalida.
 */
@Injectable()
export class BillingRefundService {
  private readonly logger = new Logger(BillingRefundService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly providers: ProviderRegistry,
    private readonly payments: PaymentsService,
    private readonly entitlements: BillingEntitlementService,
    private readonly audit: AuditService,
  ) {}

  async refund(
    paymentId: string,
    amountMinor: bigint,
    reason: string,
    actor: RefundActor,
  ): Promise<RefundView> {
    // Qoldiqni tekshirish va `pending` qaytarishni yaratish — to'lov qatori qulfi ostida (parallel ikki so'rov
    // ikkalasi ham "qoldiq yetarli" deb provayderga ortiqcha qaytarish yubormasin).
    const { payment, pending, adapter } = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM payments WHERE id = ${paymentId}::uuid FOR UPDATE`;
      const payment = await tx.payment.findUnique({ where: { id: paymentId } });
      if (!payment) throw Errors.notFound("To'lov topilmadi");
      if (payment.status !== 'succeeded' && payment.status !== 'partially_refunded')
        throw Errors.conflict(
          BILLING_ERROR_CODES.paymentNotRefundable,
          "Bu to'lovni qaytarib bo'lmaydi",
        );
      const pendingSum =
        (
          await tx.refund.aggregate({
            where: { paymentId, status: 'pending' },
            _sum: { amountMinor: true },
          })
        )._sum.amountMinor ?? 0n;
      const remaining = payment.amountMinor - payment.refundedMinor - pendingSum;
      if (amountMinor <= 0n || amountMinor > remaining)
        throw Errors.badRequest(
          BILLING_ERROR_CODES.refundAmountInvalid,
          "Qaytarish summasi noto'g'ri",
          { remainingMinor: minorToNumber(remaining > 0n ? remaining : 0n) },
        );
      const adapter = this.providers.get(payment.provider);
      if (!adapter?.refund)
        throw Errors.badRequest(
          BILLING_ERROR_CODES.refundUnsupported,
          "Bu provayder uchun API orqali qaytarish yo'q — merchant kabinetidan qaytaring",
        );
      const pending = await tx.refund.create({
        data: {
          paymentId,
          provider: payment.provider,
          amountMinor,
          currency: payment.currency,
          status: 'pending',
          reason,
          requestedById: actor.userId,
        },
      });
      return {
        payment,
        pending,
        adapter: adapter as typeof adapter & { refund: NonNullable<typeof adapter.refund> },
      };
    });
    const auditBase = {
      actorUserId: actor.userId,
      entityType: 'payment',
      entityId: paymentId,
      ip: actor.ip,
      userAgent: actor.userAgent,
      requestId: actor.requestId,
    };
    let result;
    try {
      result = await adapter.refund(payment, amountMinor, reason);
    } catch (err) {
      await this.prisma.refund.update({
        where: { id: pending.id },
        data: {
          status: 'failed',
          processedAt: new Date(),
          rawPayload: toJson({ error: (err as Error).message }) as Prisma.InputJsonValue,
        },
      });
      await this.audit.log({
        ...auditBase,
        action: 'billing.refund.failed',
        meta: { refundId: pending.id, amountMinor: amountMinor.toString(), reason },
      });
      if (err instanceof AppException) throw err;
      throw Errors.serviceUnavailable('PROVIDER_UNAVAILABLE', "To'lov tizimi javob bermadi");
    }
    let users: string[] = [];
    if (result.status === 'succeeded') {
      const r = await this.prisma.$transaction((tx) =>
        this.payments.applyRefund(tx, paymentId, {
          amountMinor,
          provider: payment.provider,
          providerRefundId: result.providerRefundId,
          reason,
          requestedById: actor.userId,
          raw: result.raw,
          refundId: pending.id,
        }),
      );
      users = r.affectedUserIds;
    } else {
      await this.prisma.refund.update({
        where: { id: pending.id },
        data: {
          providerRefundId: result.providerRefundId,
          rawPayload: toJson(result.raw ?? {}) as Prisma.InputJsonValue,
        },
      });
    }
    await this.entitlements.invalidate(users);
    await this.audit.log({
      ...auditBase,
      action: 'billing.refund',
      meta: {
        refundId: pending.id,
        amountMinor: amountMinor.toString(),
        status: result.status,
        reason,
      },
    });
    const row = await this.prisma.refund.findUniqueOrThrow({ where: { id: pending.id } });
    return {
      id: row.id,
      paymentId: row.paymentId,
      provider: row.provider,
      amountMinor: minorToNumber(row.amountMinor),
      status: row.status,
      reason: row.reason,
      createdAt: row.createdAt.toISOString(),
      processedAt: row.processedAt?.toISOString() ?? null,
    };
  }
}
