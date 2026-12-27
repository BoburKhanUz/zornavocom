import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import type { Payment, PresalePurchase, Prisma } from '@prisma/client';
import type {
  PaymentPurposeHandler,
  PurposeNotPayableReason,
} from '../billing/payment-purpose.registry';
import { PaymentPurposeRegistry } from '../billing/payment-purpose.registry';
import type { PrismaService } from '../prisma/prisma.service';
import { type PresaleHoldChannel, PresaleLedgerService } from './presale-ledger.service';

type Tx = Prisma.TransactionClient;

export interface FulfilResult {
  purchase: PresalePurchase;
  /** Bu chaqiruvda paid bo'ldi (takroriy callback emas). */
  changed: boolean;
  /** Dublikat (foydalanuvchida boshqa to'langan xarid bor) yoki presale bekor — qaytarish navbatiga qo'yildi. */
  refundQueued: boolean;
}

/**
 * Presale to'lovlari (`payments.purpose = presale`) — billing holat mashinasining kengaytmasi:
 * - provayder "to'lash mumkinmi" deb so'raganda: xarid `pending`, presale `live`, premyera hali kelmagan, foydalanuvchida
 *   to'langan xarid yo'q;
 * - pul yechilganda: xarid `paid`, qo'llab-quvvatlovchi raqami (presale qatori qulf ostida ketma-ket), alohida ledger;
 * - bekor/qaytarishda: xarid holati va ledger teskari yozuvi.
 * Do'kon (App Store / Google Play) xaridlari ham `fulfil()` orqali o'tadi (billing to'lovisiz).
 */
@Injectable()
export class PresalePaymentsHandler implements PaymentPurposeHandler, OnModuleInit {
  readonly purpose = 'presale' as const;
  private readonly logger = new Logger(PresalePaymentsHandler.name);

  constructor(
    private readonly registry: PaymentPurposeRegistry,
    private readonly ledger: PresaleLedgerService,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async notPayableReason(
    payment: Payment,
    now: Date,
    db: Tx | PrismaService,
  ): Promise<PurposeNotPayableReason | null> {
    const purchase = await db.presalePurchase.findUnique({
      where: { paymentId: payment.id },
      include: { presale: { select: { status: true, premiereAt: true } } },
    });
    if (!purchase || !payment.userId) return 'not_found';
    if (purchase.status === 'paid') return 'already_paid';
    if (purchase.status !== 'pending') return 'not_pending';
    const expiresAt = (payment.metadata as { expiresAt?: string } | null)?.expiresAt;
    if (expiresAt && Date.parse(expiresAt) < now.getTime()) return 'expired';
    if (purchase.presale.status !== 'live' || purchase.presale.premiereAt <= now) return 'expired';
    const other = await db.presalePurchase.count({
      where: { presaleId: purchase.presaleId, userId: payment.userId, status: 'paid' },
    });
    if (other) return 'already_paid';
    return null;
  }

  async onSucceeded(tx: Tx, payment: Payment): Promise<{ affectedUserIds: string[] }> {
    const purchase = await tx.presalePurchase.findUnique({ where: { paymentId: payment.id } });
    if (!purchase) {
      this.logger.error({ paymentId: payment.id }, "Presale to'lovi uchun xarid topilmadi");
      return { affectedUserIds: [] };
    }
    await this.fulfil(tx, purchase.id, {
      paidAt: payment.paidAt ?? new Date(),
      channel: 'local',
    });
    return { affectedUserIds: purchase.userId ? [purchase.userId] : [] };
  }

  async onCanceled(tx: Tx, payment: Payment): Promise<void> {
    await tx.presalePurchase.updateMany({
      where: { paymentId: payment.id, status: 'pending' },
      data: { status: payment.status === 'failed' ? 'failed' : 'canceled' },
    });
  }

  async onRefunded(
    tx: Tx,
    payment: Payment,
    input: { amountMinor: bigint; full: boolean; reason: string },
  ): Promise<{ affectedUserIds: string[] }> {
    const purchase = await tx.presalePurchase.findUnique({ where: { paymentId: payment.id } });
    if (!purchase) return { affectedUserIds: [] };
    await this.ledger.recordRefund(
      tx,
      purchase.id,
      input.full ? undefined : { num: input.amountMinor, den: payment.amountMinor },
    );
    if (input.full) {
      await tx.presalePurchase.update({
        where: { id: purchase.id },
        data: {
          status: purchase.status === 'paid' ? 'refunded' : purchase.status,
          refundState: 'refunded',
          refundedAt: new Date(),
          refundReason: purchase.refundReason ?? input.reason.slice(0, 500),
        },
      });
    }
    return { affectedUserIds: purchase.userId ? [purchase.userId] : [] };
  }

  /**
   * Xaridni `paid` qilish (idempotent). Presale qatori `FOR UPDATE` bilan qulflanadi — qo'llab-quvvatlovchi raqami
   * ketma-ket va takrorlanmas. Presale bekor qilingan/premyera o'tgan yoki dublikat bo'lsa — pul olingan, shuning
   * uchun xarid ochilmaydi va `refundState = requested` (sweep qaytaradi).
   */
  async fulfil(
    tx: Tx,
    purchaseId: string,
    opts: { paidAt: Date; channel: PresaleHoldChannel; grossMinor?: bigint },
  ): Promise<FulfilResult> {
    const purchase = await tx.presalePurchase.findUniqueOrThrow({ where: { id: purchaseId } });
    if (purchase.status === 'paid' || purchase.status === 'refunded')
      return { purchase, changed: false, refundQueued: false };
    await tx.$queryRaw`SELECT id FROM presales WHERE id = ${purchase.presaleId}::uuid FOR UPDATE`;
    const presale = await tx.presale.findUniqueOrThrow({ where: { id: purchase.presaleId } });
    const duplicate = purchase.userId
      ? await tx.presalePurchase.count({
          where: {
            presaleId: purchase.presaleId,
            userId: purchase.userId,
            status: 'paid',
            id: { not: purchase.id },
          },
        })
      : 0;
    if (duplicate || presale.status === 'cancelled') {
      const updated = await tx.presalePurchase.update({
        where: { id: purchase.id },
        data: {
          status: 'canceled',
          paidAt: opts.paidAt,
          refundState: 'requested',
          refundReason: duplicate ? 'duplicate_purchase' : 'presale_cancelled',
        },
      });
      this.logger.warn(
        { purchaseId, duplicate: Boolean(duplicate) },
        'Presale xaridi ochilmadi — qaytarishga',
      );
      return { purchase: updated, changed: true, refundQueued: true };
    }
    const seq = presale.supporterSeq + 1;
    await tx.presale.update({ where: { id: presale.id }, data: { supporterSeq: seq } });
    const updated = await tx.presalePurchase.update({
      where: { id: purchase.id },
      data: { status: 'paid', paidAt: opts.paidAt, supporterNumber: seq },
    });
    await this.ledger.recordSale(tx, updated, presale, {
      paidAt: opts.paidAt,
      channel: opts.channel,
      grossMinor: opts.grossMinor,
    });
    return { purchase: updated, changed: true, refundQueued: false };
  }
}
