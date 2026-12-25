import { Injectable, Logger } from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { PrismaService } from '../../../prisma/prisma.service';
import { BillingConfig } from '../../billing.config';
import { sumToTiyin } from '../../core/money';
import { ORDER_REF_RE } from '../../core/order-ref';
import { BillingEntitlementService } from '../../entitlement.service';
import { PaymentsService } from '../../payments.service';
import { OctoClient } from './octo.client';

const callbackSchema = z
  .object({
    octo_payment_UUID: z.string().min(8).max(64),
    shop_transaction_id: z.string().max(64),
    status: z.string().min(1).max(32),
    signature: z.string().max(128).optional(),
    hash_key: z.string().max(128).optional(),
    total_sum: z.union([z.number(), z.string()]).optional(),
    refunded_sum: z.union([z.number(), z.string()]).optional(),
  })
  .passthrough();

/** Octo holati → ppt.state: 0 yaratilgan, 1 kutmoqda, 2 muvaffaqiyatli, -1 bekor, -2 qaytarilgan. */
const STATE: Record<string, number> = {
  created: 0,
  wait_user_action: 1,
  waiting_for_capture: 1,
  succeeded: 2,
  canceled: -1,
  cancelled: -1,
  refunded: -2,
};

/**
 * Octo `notify_url` callback'i. Ikki qavatli tekshiruv: (1) imzo `sha1(unique_key + uuid + status)`
 * (OCTO_UNIQUE_KEY berilgan bo'lsa majburiy), (2) holat server-server `prepare_payment` (status so'rovi) bilan
 * qayta tasdiqlanadi — callback tanasiga ishonilmaydi. Summa ham tekshiriladi.
 */
@Injectable()
export class OctoWebhookService {
  private readonly logger = new Logger(OctoWebhookService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: BillingConfig,
    private readonly client: OctoClient,
    private readonly payments: PaymentsService,
    private readonly entitlements: BillingEntitlementService,
  ) {}

  signatureValid(body: unknown): boolean {
    const p = callbackSchema.safeParse(body);
    if (!p.success) return false;
    if (!this.config.env.OCTO_UNIQUE_KEY) return true; // faqat server-server tekshiruvga tayanadi
    if (!p.data.signature) return false;
    const exp = Buffer.from(this.client.signature(p.data.octo_payment_UUID, p.data.status));
    const got = Buffer.from(p.data.signature.toUpperCase());
    return exp.length === got.length && timingSafeEqual(exp, got);
  }

  /** `null` — summa (va berilgan bo'lsa valyuta) to'lovga mos; aks holda xato kodi. */
  private amountMismatch(
    payment: { amountMinor: bigint; currency: string },
    totalSum: number | string | undefined,
    currency: string | undefined,
  ): 'amount_unverified' | 'amount_mismatch' | 'currency_mismatch' | null {
    if (totalSum === undefined || totalSum === null || totalSum === '') return 'amount_unverified';
    const total = sumToTiyin(totalSum);
    if (total === null) return 'amount_unverified';
    if (total !== payment.amountMinor) return 'amount_mismatch';
    if (currency && currency.toUpperCase() !== payment.currency.toUpperCase())
      return 'currency_mismatch';
    return null;
  }

  async handle(
    body: unknown,
  ): Promise<{
    status: number;
    body: Record<string, unknown>;
    paymentId?: string;
    error?: string;
  }> {
    const p = callbackSchema.safeParse(body);
    if (!p.success || !ORDER_REF_RE.test(p.data.shop_transaction_id))
      return { status: 400, body: { error: 'bad_request' }, error: 'bad_request' };
    const payment = await this.prisma.payment.findUnique({
      where: { orderRef: p.data.shop_transaction_id },
    });
    if (!payment || payment.provider !== 'card')
      return { status: 404, body: { error: 'not_found' }, error: 'not_found' };

    // Server-server tasdiq: haqiqiy holat Octo'dan.
    const verify = await this.client.checkStatus(payment.orderRef);
    const data = verify.data ?? {
      octo_payment_UUID: verify.octo_payment_UUID ?? '',
      status: verify.status ?? '',
      total_sum: verify.total_sum,
      currency: verify.currency,
    };
    if (verify.error !== 0 || data.octo_payment_UUID !== p.data.octo_payment_UUID) {
      return {
        status: 409,
        body: { error: 'status_mismatch' },
        paymentId: payment.id,
        error: 'status_mismatch',
      };
    }
    const status = data.status;
    // SEC2-N02: muvaffaqiyatli holatda summa va valyuta server-server javobi bo'yicha majburiy tekshiriladi.
    // `total_sum` javobda bo'lmasa — fail-closed (409, Octo callback'ni qayta yuboradi); callback tanasidagi
    // summaga ishonilmaydi.
    if (status === 'succeeded') {
      const mismatch = this.amountMismatch(
        payment,
        data.total_sum ?? verify.total_sum,
        data.currency ?? verify.currency,
      );
      if (mismatch) {
        this.logger.error(
          { paymentId: payment.id, reason: mismatch },
          'Octo summasi/valyutasi tasdiqlanmadi',
        );
        return { status: 409, body: { error: mismatch }, paymentId: payment.id, error: mismatch };
      }
    }
    const state = STATE[status] ?? 1;
    let after: { users: string[] } | null = null;
    let refundUsers: string[] = [];
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM payments WHERE id = ${payment.id}::uuid FOR UPDATE`;
      const existing = await tx.paymentProviderTransaction.findUnique({
        where: {
          provider_providerTransactionId: {
            provider: 'card',
            providerTransactionId: data.octo_payment_UUID,
          },
        },
      });
      const now = new Date();
      const t =
        existing ??
        (await tx.paymentProviderTransaction.create({
          data: {
            paymentId: payment.id,
            provider: 'card',
            providerTransactionId: data.octo_payment_UUID,
            state: 0,
            createTime: now,
            amountMinor: payment.amountMinor,
          },
        }));
      if (t.state === state) return;
      if (state === 2 && t.state !== -1 && t.state !== -2) {
        await tx.paymentProviderTransaction.update({
          where: { id: t.id },
          data: { state: 2, performTime: now },
        });
        const r = await this.payments.markSucceeded(
          payment.id,
          {
            providerTransactionId: data.octo_payment_UUID,
            paidAt: now,
            raw: { status, uuid: data.octo_payment_UUID },
          },
          tx,
        );
        if (r.changed) after = { users: r.affectedUserIds };
      } else if (state === -1 && t.state < 2) {
        await tx.paymentProviderTransaction.update({
          where: { id: t.id },
          data: { state: -1, cancelTime: now },
        });
        await this.payments.markCanceled(payment.id, 'canceled', { code: 'octo_canceled' }, tx);
      } else if (state === -2 && t.state === 2) {
        await tx.paymentProviderTransaction.update({
          where: { id: t.id },
          data: { state: -2, cancelTime: now },
        });
        const fresh = await tx.payment.findUniqueOrThrow({ where: { id: payment.id } });
        const remaining = fresh.amountMinor - fresh.refundedMinor;
        if (remaining <= 0n) return; // admin refund allaqachon qayd etilgan
        const r = await this.payments.applyRefund(tx, payment.id, {
          amountMinor: remaining,
          provider: 'card',
          providerRefundId: `octo:${data.octo_payment_UUID}`,
          reason: 'octo_refunded',
        });
        refundUsers = r.affectedUserIds;
      } else if (state === 1 && t.state === 0) {
        await tx.paymentProviderTransaction.update({ where: { id: t.id }, data: { state: 1 } });
        await tx.payment.updateMany({
          where: { id: payment.id, status: 'pending' },
          data: { status: 'processing' },
        });
      }
    });
    if (after) await this.payments.afterSucceeded(payment.id, (after as { users: string[] }).users);
    await this.entitlements.invalidate(refundUsers);
    // Ikki bosqichli rejimda Octo `accept_status` kutadi; biz auto_capture ishlatamiz — baribir tasdiqlaymiz.
    return {
      status: 200,
      body: status === 'waiting_for_capture' ? { accept_status: 'capture' } : { ok: true },
      paymentId: payment.id,
    };
  }
}
