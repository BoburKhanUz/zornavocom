import { Injectable, Logger } from '@nestjs/common';
import { createHash, randomInt, timingSafeEqual } from 'node:crypto';
import { PrismaService } from '../../../prisma/prisma.service';
import { BillingConfig } from '../../billing.config';
import { sumToTiyin } from '../../core/money';
import { ORDER_REF_RE } from '../../core/order-ref';
import { PaymentsService } from '../../payments.service';

/** Click SHOP API xato kodlari (https://docs.click.uz/click-api-error). */
export const CLICK_ERRORS = {
  SUCCESS: 0,
  SIGN_FAILED: -1,
  INVALID_AMOUNT: -2,
  ACTION_NOT_FOUND: -3,
  ALREADY_PAID: -4,
  ORDER_NOT_FOUND: -5,
  TRANSACTION_NOT_FOUND: -6,
  UPDATE_FAILED: -7,
  BAD_REQUEST: -8,
  CANCELLED: -9,
} as const;
const NOTES: Record<number, string> = {
  0: 'Success',
  [-1]: 'SIGN CHECK FAILED!',
  [-2]: 'Incorrect parameter amount',
  [-3]: 'Action not found',
  [-4]: 'Already paid',
  [-5]: 'User does not exist',
  [-6]: 'Transaction does not exist',
  [-7]: 'Failed to update user',
  [-8]: 'Error in request from click',
  [-9]: 'Transaction cancelled',
};

export type ClickParams = Record<string, string>;
const REQUIRED = [
  'click_trans_id',
  'service_id',
  'click_paydoc_id',
  'merchant_trans_id',
  'amount',
  'action',
  'error',
  'sign_time',
  'sign_string',
] as const;

/**
 * Click SHOP API (https://docs.click.uz/click-api-request): Click bizni ikki marta chaqiradi —
 * `prepare` (action=0) va `complete` (action=1), `application/x-www-form-urlencoded`. Har so'rov
 * `sign_string = md5(click_trans_id + service_id + SECRET_KEY + merchant_trans_id [+ merchant_prepare_id] + amount + action + sign_time)`
 * bilan imzolanadi. Summalar so'mda (kasr bilan) — ichkarida tiyinga aylantiriladi.
 * Holat `payment_provider_transactions`: state 0 prepare, 1 complete, -1 bekor; `merchantPrepareId` saqlanadi.
 */
@Injectable()
export class ClickShopService {
  private readonly logger = new Logger(ClickShopService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: BillingConfig,
    private readonly payments: PaymentsService,
  ) {}

  /** Imzoni tekshirish (doimiy vaqtda). */
  verifySign(p: ClickParams, action: 0 | 1): boolean {
    // Sir sozlanmagan bo'lsa imzoni hamma hisoblay oladi — rad etamiz (fail-closed).
    if (!this.config.env.CLICK_SECRET_KEY) return false;
    const parts = [
      p.click_trans_id,
      p.service_id,
      this.config.env.CLICK_SECRET_KEY,
      p.merchant_trans_id,
      ...(action === 1 ? [p.merchant_prepare_id ?? ''] : []),
      p.amount,
      p.action,
      p.sign_time,
    ];
    const expected = Buffer.from(createHash('md5').update(parts.join('')).digest('hex'));
    const got = Buffer.from(String(p.sign_string ?? '').toLowerCase());
    return got.length === expected.length && timingSafeEqual(got, expected);
  }

  private reply(p: ClickParams, error: number, extra: Record<string, unknown> = {}) {
    return {
      click_trans_id: Number(p.click_trans_id) || p.click_trans_id || null,
      merchant_trans_id: p.merchant_trans_id ?? null,
      ...extra,
      error,
      error_note: NOTES[error] ?? 'Error',
    };
  }

  /** Umumiy tekshiruvlar: majburiy maydonlar, service_id, imzo, action. */
  private precheck(p: ClickParams, action: 0 | 1): number | null {
    for (const k of REQUIRED)
      if (p[k] === undefined || p[k] === '') return CLICK_ERRORS.BAD_REQUEST;
    if (action === 1 && !p.merchant_prepare_id) return CLICK_ERRORS.BAD_REQUEST;
    if (!/^\d{1,20}$/.test(p.click_trans_id)) return CLICK_ERRORS.BAD_REQUEST;
    if (!this.verifySign(p, action)) return CLICK_ERRORS.SIGN_FAILED;
    if (p.service_id !== this.config.env.CLICK_SERVICE_ID) return CLICK_ERRORS.BAD_REQUEST;
    if (p.action !== String(action)) return CLICK_ERRORS.ACTION_NOT_FOUND;
    return null;
  }

  async prepare(p: ClickParams) {
    const pre = this.precheck(p, 0);
    if (pre !== null) return this.reply(p, pre);
    if (!ORDER_REF_RE.test(p.merchant_trans_id)) return this.reply(p, CLICK_ERRORS.ORDER_NOT_FOUND);
    const amount = sumToTiyin(p.amount);
    return this.prisma.$transaction(async (tx) => {
      const payment = await tx.payment.findUnique({ where: { orderRef: p.merchant_trans_id } });
      if (!payment || payment.provider !== 'click')
        return this.reply(p, CLICK_ERRORS.ORDER_NOT_FOUND);
      await tx.$queryRaw`SELECT id FROM payments WHERE id = ${payment.id}::uuid FOR UPDATE`;
      if (amount === null || amount !== payment.amountMinor)
        return this.reply(p, CLICK_ERRORS.INVALID_AMOUNT);
      const existing = await tx.paymentProviderTransaction.findUnique({
        where: {
          provider_providerTransactionId: {
            provider: 'click',
            providerTransactionId: p.click_trans_id,
          },
        },
      });
      if (existing) {
        if (existing.paymentId !== payment.id)
          return this.reply(p, CLICK_ERRORS.TRANSACTION_NOT_FOUND);
        if (existing.state === 1) return this.reply(p, CLICK_ERRORS.ALREADY_PAID);
        if (existing.state < 0) return this.reply(p, CLICK_ERRORS.CANCELLED);
        return this.reply(p, CLICK_ERRORS.SUCCESS, {
          merchant_prepare_id: Number(existing.merchantPrepareId),
        });
      }
      const fresh = await tx.payment.findUniqueOrThrow({ where: { id: payment.id } });
      const reason = await this.payments.notPayableReason(fresh, new Date(), tx);
      if (reason === 'already_paid' || reason === 'already_premium')
        return this.reply(p, CLICK_ERRORS.ALREADY_PAID);
      if (reason === 'not_found') return this.reply(p, CLICK_ERRORS.ORDER_NOT_FOUND);
      if (reason) return this.reply(p, CLICK_ERRORS.CANCELLED);
      const prepareId = BigInt(Date.now()) * 1000n + BigInt(randomInt(0, 1000));
      await tx.paymentProviderTransaction.create({
        data: {
          paymentId: payment.id,
          provider: 'click',
          providerTransactionId: p.click_trans_id,
          state: 0,
          createTime: new Date(),
          merchantPrepareId: prepareId,
          amountMinor: amount,
        },
      });
      await tx.payment.update({ where: { id: payment.id }, data: { status: 'processing' } });
      return this.reply(p, CLICK_ERRORS.SUCCESS, { merchant_prepare_id: Number(prepareId) });
    });
  }

  async complete(p: ClickParams) {
    const pre = this.precheck(p, 1);
    if (pre !== null) return this.reply(p, pre);
    const amount = sumToTiyin(p.amount);
    let after: { paymentId: string; users: string[] } | null = null;
    const out = await this.prisma.$transaction(async (tx) => {
      const t = await tx.paymentProviderTransaction.findUnique({
        where: {
          provider_providerTransactionId: {
            provider: 'click',
            providerTransactionId: p.click_trans_id,
          },
        },
      });
      if (!t || String(t.merchantPrepareId) !== p.merchant_prepare_id)
        return this.reply(p, CLICK_ERRORS.TRANSACTION_NOT_FOUND);
      await tx.$queryRaw`SELECT id FROM payments WHERE id = ${t.paymentId}::uuid FOR UPDATE`;
      const payment = await tx.payment.findUniqueOrThrow({ where: { id: t.paymentId } });
      if (payment.orderRef !== p.merchant_trans_id)
        return this.reply(p, CLICK_ERRORS.TRANSACTION_NOT_FOUND);
      const cur = await tx.paymentProviderTransaction.findUniqueOrThrow({ where: { id: t.id } });
      if (cur.state === 1)
        return this.reply(p, CLICK_ERRORS.ALREADY_PAID, {
          merchant_confirm_id: Number(cur.merchantPrepareId),
        });
      if (cur.state < 0) return this.reply(p, CLICK_ERRORS.CANCELLED);
      if (amount === null || amount !== payment.amountMinor)
        return this.reply(p, CLICK_ERRORS.INVALID_AMOUNT);
      const clickError = Number(p.error);
      if (clickError < 0) {
        // Click to'lovni amalga oshira olmadi (masalan, mablag' yetarli emas) — tranzaksiya bekor.
        await tx.paymentProviderTransaction.update({
          where: { id: cur.id },
          data: { state: -1, reason: clickError, cancelTime: new Date() },
        });
        await this.payments.markCanceled(
          payment.id,
          'failed',
          { code: `click_${clickError}`, message: p.error_note?.slice(0, 500) },
          tx,
        );
        return this.reply(p, CLICK_ERRORS.CANCELLED);
      }
      const reason = await this.payments.notPayableReason(payment, new Date(), tx);
      if (reason) {
        // complete'da rad etsak Click pulni qaytaradi.
        await tx.paymentProviderTransaction.update({
          where: { id: cur.id },
          data: { state: -1, reason: CLICK_ERRORS.CANCELLED, cancelTime: new Date() },
        });
        await this.payments.markCanceled(
          payment.id,
          'canceled',
          { code: `click_rejected_${reason}` },
          tx,
        );
        return this.reply(
          p,
          reason === 'already_premium' ? CLICK_ERRORS.ALREADY_PAID : CLICK_ERRORS.CANCELLED,
        );
      }
      const now = new Date();
      await tx.paymentProviderTransaction.update({
        where: { id: cur.id },
        data: { state: 1, performTime: now },
      });
      const r = await this.payments.markSucceeded(
        payment.id,
        {
          providerTransactionId: p.click_trans_id,
          paidAt: now,
          raw: {
            action: 'complete',
            click_trans_id: p.click_trans_id,
            click_paydoc_id: p.click_paydoc_id,
          },
        },
        tx,
      );
      if (r.changed) after = { paymentId: payment.id, users: r.affectedUserIds };
      return this.reply(p, CLICK_ERRORS.SUCCESS, {
        merchant_confirm_id: Number(cur.merchantPrepareId),
      });
    });
    if (after)
      await this.payments.afterSucceeded(
        (after as { paymentId: string }).paymentId,
        (after as { users: string[] }).users,
      );
    return out;
  }
}
