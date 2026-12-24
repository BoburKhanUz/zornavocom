import { Injectable, Logger } from '@nestjs/common';
import { PRESALE_ERROR_CODES } from '@zornavo/shared';
import { BillingEntitlementService } from '../billing/entitlement.service';
import { BillingRefundService, type RefundActor } from '../billing/refund.service';
import { AppException, Errors } from '../common/errors/app-exception';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { PresaleLedgerService } from './presale-ledger.service';

export type PresaleRefundOutcome = 'refunded' | 'pending' | 'manual_required' | 'skipped';

/**
 * Presale xaridini qaytarish:
 * - mahalliy provayder (API qaytarishini qo'llasa) — `BillingRefundService` orqali (fiskal qaytarish cheki,
 *   `PresalePaymentsHandler.onRefunded` → xarid `refunded`, ledger teskari yozuvi);
 * - do'kon (App Store / Google Play) yoki API'siz provayder — `refund_state = manual_required` (admin do'kon /
 *   merchant kabinetidan qaytaradi va "qaytarildi" deb belgilaydi; kirish darhol yopiladi).
 */
@Injectable()
export class PresaleRefundService {
  private readonly logger = new Logger(PresaleRefundService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly refunds: BillingRefundService,
    private readonly ledger: PresaleLedgerService,
    private readonly entitlements: BillingEntitlementService,
    private readonly notifications: NotificationsService,
  ) {}

  async refund(purchaseId: string, reason: string, actor: RefundActor): Promise<PresaleRefundOutcome> {
    const p = await this.prisma.presalePurchase.findUnique({ where: { id: purchaseId }, include: { payment: true, presale: { select: { album: { select: { title: true } } } } } });
    if (!p) throw Errors.notFound('Xarid topilmadi', PRESALE_ERROR_CODES.notFound);
    if (p.refundState === 'refunded' || p.status === 'refunded') return 'skipped';
    const charged = p.status === 'paid' || (p.status === 'canceled' && p.paidAt);
    if (!charged || !p.payment) throw Errors.conflict(PRESALE_ERROR_CODES.notRefundable, 'Bu xaridni qaytarib bo\'lmaydi');
    if (await this.prisma.refund.count({ where: { paymentId: p.payment.id, status: 'pending' } })) return 'pending';
    const remaining = p.payment.amountMinor - p.payment.refundedMinor;
    const isStore = p.provider === 'app_store' || p.provider === 'google_play';
    let outcome: PresaleRefundOutcome = 'manual_required';
    if (!isStore && remaining > 0n) {
      try {
        const r = await this.refunds.refund(p.payment.id, remaining, reason.slice(0, 500), actor);
        outcome = r.status === 'succeeded' ? 'refunded' : r.status === 'pending' ? 'pending' : 'manual_required';
      } catch (err) {
        const code = err instanceof AppException ? (err.getResponse() as { code?: string }).code : undefined;
        this.logger.warn({ purchaseId, code, err: (err as Error).message }, 'Avtomatik qaytarish amalga oshmadi — qo\'lda');
        outcome = 'manual_required';
      }
    }
    if (outcome === 'manual_required' || outcome === 'pending') {
      // Pul hali qaytmagan bo'lsa ham kirish yopiladi (xarid `refunded` emas — `canceled` + holat), ledger teskari.
      await this.prisma.$transaction(async (tx) => {
        await tx.presalePurchase.update({
          where: { id: p.id },
          data: { status: p.status === 'paid' ? 'canceled' : p.status, refundState: outcome === 'pending' ? 'requested' : 'manual_required', refundReason: reason.slice(0, 500) },
        });
        if (outcome === 'manual_required') await this.ledger.recordRefund(tx, p.id);
      });
    }
    if (p.userId) {
      await this.entitlements.invalidate([p.userId]).catch(() => undefined);
      await this.notifications
        .notify(p.userId, {
          type: 'payment',
          titleKey: 'notifications.presale.refund',
          params: { title: p.presale.album.title },
          data: { link: '/premium/history', purchaseId: p.id },
          dedupeKey: `presale-refund:${p.id}`,
        })
        .catch(() => undefined);
    }
    return outcome;
  }

  /** Admin: do'kon/merchant kabinetidan qaytarilganini belgilash. */
  async markManualRefunded(purchaseId: string): Promise<void> {
    const p = await this.prisma.presalePurchase.findUnique({ where: { id: purchaseId } });
    if (!p || p.refundState !== 'manual_required') throw Errors.conflict(PRESALE_ERROR_CODES.notRefundable, 'Bu xarid qo\'lda qaytarishni kutmayapti');
    await this.prisma.presalePurchase.update({ where: { id: p.id }, data: { status: 'refunded', refundState: 'refunded', refundedAt: new Date() } });
  }
}
