import { Injectable, Logger } from '@nestjs/common';
import { PRESALE_ERROR_CODES, type PresaleRestoreOutcome } from '@zornavo/shared';
import { AuditService } from '../audit/audit.service';
import { BillingEntitlementService } from '../billing/entitlement.service';
import { BillingRefundService, type RefundActor } from '../billing/refund.service';
import { AppException, Errors } from '../common/errors/app-exception';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { PresaleLedgerService } from './presale-ledger.service';

export type PresaleRefundOutcome = 'refunded' | 'pending' | 'manual_required' | 'skipped';
export type { PresaleRestoreOutcome };

export interface PresaleRestoreInput {
  /** `app_store_notification` (REFUND_REVERSED) yoki `admin` (to'rt ko'z tasdig'idan keyin). */
  source: 'app_store_notification' | 'admin';
  reason: string;
  /** Hodisa vaqti (Apple `signedDate`; admin — tasdiq vaqti). Oxirgi qo'llangan hodisadan eski bo'lsa — `stale`. */
  eventAt: Date;
  actorUserId?: string | null;
  meta?: Record<string, unknown>;
}

const STORE_PROVIDERS = new Set(['app_store', 'google_play']);

/**
 * Tiklash mumkinmi: do'kon xaridi `refunded` (do'kon pulni qaytargan — bekor qilsa yoki admin tasdiqlasa) yoki istalgan
 * xarid `manual_required` (pul hali qaytmagan). Mahalliy provayderda pul qaytarilgan xarid tiklanmaydi.
 */
export function isRestorable(p: {
  provider: string;
  status: string;
  refundState: string;
  paidAt: Date | null;
}): boolean {
  const storeRefunded =
    STORE_PROVIDERS.has(p.provider) && p.status === 'refunded' && p.refundState === 'refunded';
  const pendingManual =
    p.refundState === 'manual_required' && p.status === 'canceled' && p.paidAt !== null;
  return storeRefunded || pendingManual;
}

/** Qaytarish bildirishnomasi kaliti: tiklangan xarid yana qaytarilsa — yangi bildirishnoma (dedupe abadiy). */
export const refundNotificationKey = (p: { id: string; restoredAt: Date | null }) =>
  `presale-refund:${p.id}${p.restoredAt ? `:${p.restoredAt.getTime()}` : ''}`;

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
    private readonly audit: AuditService,
  ) {}

  async refund(
    purchaseId: string,
    reason: string,
    actor: RefundActor,
  ): Promise<PresaleRefundOutcome> {
    const p = await this.prisma.presalePurchase.findUnique({
      where: { id: purchaseId },
      include: { payment: true, presale: { select: { album: { select: { title: true } } } } },
    });
    if (!p) throw Errors.notFound('Xarid topilmadi', PRESALE_ERROR_CODES.notFound);
    if (p.refundState === 'refunded' || p.status === 'refunded') return 'skipped';
    const charged = p.status === 'paid' || (p.status === 'canceled' && p.paidAt);
    if (!charged || !p.payment)
      throw Errors.conflict(PRESALE_ERROR_CODES.notRefundable, "Bu xaridni qaytarib bo'lmaydi");
    if (await this.prisma.refund.count({ where: { paymentId: p.payment.id, status: 'pending' } }))
      return 'pending';
    const remaining = p.payment.amountMinor - p.payment.refundedMinor;
    const isStore = p.provider === 'app_store' || p.provider === 'google_play';
    let outcome: PresaleRefundOutcome = 'manual_required';
    if (!isStore && remaining > 0n) {
      try {
        const r = await this.refunds.refund(p.payment.id, remaining, reason.slice(0, 500), actor);
        outcome =
          r.status === 'succeeded'
            ? 'refunded'
            : r.status === 'pending'
              ? 'pending'
              : 'manual_required';
      } catch (err) {
        const code =
          err instanceof AppException ? (err.getResponse() as { code?: string }).code : undefined;
        this.logger.warn(
          { purchaseId, code, err: (err as Error).message },
          "Avtomatik qaytarish amalga oshmadi — qo'lda",
        );
        outcome = 'manual_required';
      }
    }
    if (outcome === 'manual_required' || outcome === 'pending') {
      // Pul hali qaytmagan bo'lsa ham kirish yopiladi (xarid `refunded` emas — `canceled` + holat), ledger teskari.
      await this.prisma.$transaction(async (tx) => {
        await tx.presalePurchase.update({
          where: { id: p.id },
          data: {
            status: p.status === 'paid' ? 'canceled' : p.status,
            refundState: outcome === 'pending' ? 'requested' : 'manual_required',
            refundReason: reason.slice(0, 500),
          },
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
          dedupeKey: refundNotificationKey(p),
        })
        .catch(() => undefined);
    }
    return outcome;
  }

  /** Admin: do'kon/merchant kabinetidan qaytarilganini belgilash. */
  async markManualRefunded(purchaseId: string): Promise<void> {
    const p = await this.prisma.presalePurchase.findUnique({ where: { id: purchaseId } });
    if (!p || p.refundState !== 'manual_required')
      throw Errors.conflict(
        PRESALE_ERROR_CODES.notRefundable,
        "Bu xarid qo'lda qaytarishni kutmayapti",
      );
    await this.prisma.presalePurchase.update({
      where: { id: p.id },
      data: { status: 'refunded', refundState: 'refunded', refundedAt: new Date() },
    });
  }

  /**
   * Qaytarilgan xaridni tiklash — Apple `REFUND_REVERSED` ham, admin "tiklash" (to'rt ko'z) ham shu yerdan o'tadi.
   * Xarid qatori `FOR UPDATE` bilan qulflanadi (bir vaqtda kelgan qaytarish/tiklash bir-birini buzmaydi):
   * - `eventAt` <= oxirgi qo'llangan do'kon hodisasi (`storeEventAt`) — `stale` (navbatsiz kelgan eski hodisa);
   * - xarid faol (`paid`) — `already_active`, lekin `storeEventAt` yangilanadi: keyin kelgan eski REFUND e'tiborsiz qoladi;
   * - tiklanadi: do'kon xaridi `refunded` (pulni do'kon qaytargan va endi bekor qilgan) yoki istalgan xarid
   *   `manual_required` (pul hali qaytmagan, admin so'rovini bekor qilish). Mahalliy provayderda pul qaytarilgan
   *   (`refunded`) — `not_restorable` (foydalanuvchida pul ham, kirish ham qolardi);
   * - presale bekor qilingan yoki foydalanuvchida shu presale uchun boshqa to'langan xarid bor — `conflict` (admin hal qiladi);
   * Natija: xarid `paid`, to'lov `succeeded`, ledger `refund*` teskari (`recordRefundReversal`), audit, bildirishnoma.
   */
  async restore(purchaseId: string, input: PresaleRestoreInput): Promise<PresaleRestoreOutcome> {
    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM presale_purchases WHERE id = ${purchaseId}::uuid FOR UPDATE`;
      const p = await tx.presalePurchase.findUnique({
        where: { id: purchaseId },
        include: {
          presale: { select: { status: true, album: { select: { title: true } } } },
          payment: true,
        },
      });
      if (!p) return { outcome: 'not_restorable' as const, p: null, cycle: null };
      if (p.storeEventAt && input.eventAt <= p.storeEventAt)
        return { outcome: 'stale' as const, p, cycle: null };
      const bump = { storeEventAt: input.eventAt };
      if (p.status === 'paid' && p.refundState === 'none') {
        await tx.presalePurchase.update({ where: { id: p.id }, data: bump });
        return { outcome: 'already_active' as const, p, cycle: null };
      }
      if (!isRestorable(p)) return { outcome: 'not_restorable' as const, p, cycle: null };
      const other = p.userId
        ? await tx.presalePurchase.count({
            where: { presaleId: p.presaleId, userId: p.userId, status: 'paid', id: { not: p.id } },
          })
        : 0;
      if (other || p.presale.status === 'cancelled') {
        await tx.presalePurchase.update({ where: { id: p.id }, data: bump });
        return { outcome: 'conflict' as const, p, cycle: null };
      }
      await tx.presalePurchase.update({
        where: { id: p.id },
        data: {
          ...bump,
          status: 'paid',
          refundState: 'none',
          refundedAt: null,
          refundReason: null,
          restoredAt: new Date(),
        },
      });
      if (
        p.payment &&
        (p.payment.status === 'refunded' || p.payment.status === 'partially_refunded')
      ) {
        await tx.payment.update({
          where: { id: p.payment.id },
          data: { status: 'succeeded', refundedMinor: 0n },
        });
      }
      const cycle = await this.ledger.recordRefundReversal(tx, p.id);
      return { outcome: 'restored' as const, p, cycle };
    });
    const { outcome, p } = result;
    if (!p) return outcome;
    if (outcome === 'restored' || outcome === 'conflict') {
      await this.audit.log({
        actorUserId: input.actorUserId ?? null,
        action:
          outcome === 'restored' ? 'presale.refund_reversed' : 'presale.refund_reversal_conflict',
        entityType: 'presale_purchase',
        entityId: p.id,
        meta: {
          source: input.source,
          reason: input.reason.slice(0, 500),
          provider: p.provider,
          previousStatus: p.status,
          previousRefundState: p.refundState,
          ledgerCycle: result.cycle,
          ...(input.meta ?? {}),
        },
      });
    }
    if (outcome !== 'restored') {
      if (outcome === 'conflict')
        this.logger.warn(
          { purchaseId: p.id, source: input.source },
          "Qaytarish bekor qilindi, lekin xaridni tiklab bo'lmadi — admin ko'rsin",
        );
      return outcome;
    }
    if (p.userId) {
      await this.entitlements.invalidate([p.userId]).catch(() => undefined);
      await this.notifications
        .notify(p.userId, {
          type: 'payment',
          titleKey: 'notifications.presale.restored',
          params: { title: p.presale.album.title },
          data: { link: `/presale/${p.presaleId}`, purchaseId: p.id },
          dedupeKey: `presale-restored:${p.id}:${result.cycle ?? 0}`,
        })
        .catch(() => undefined);
    }
    this.logger.log({ purchaseId: p.id, source: input.source }, 'Presale xaridi tiklandi');
    return outcome;
  }
}
