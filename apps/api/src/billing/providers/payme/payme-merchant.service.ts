import { Injectable, Logger } from '@nestjs/common';
import type { Payment, PaymentProviderTransaction } from '@prisma/client';
import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { PrismaService } from '../../../prisma/prisma.service';
import { BillingConfig } from '../../billing.config';
import { ORDER_REF_RE } from '../../core/order-ref';
import { BillingEntitlementService } from '../../entitlement.service';
import { FiscalService, type PaymeFiscalData } from '../../fiscal.service';
import { PaymentsService, type NotPayableReason } from '../../payments.service';
import type { Tx } from '../../subscription-lifecycle.service';
import { PAYME_CANCEL_REASON, PAYME_ERRORS, PAYME_TX_TIMEOUT_MS, PaymeError } from './payme.errors';

type RpcResult = { result: unknown } | { error: PaymeError };
const ok = (result: unknown): RpcResult => ({ result });
const fail = (code: number, data?: string): RpcResult => ({ error: new PaymeError(code, data) });

const rpcSchema = z.object({
  method: z.string().min(1).max(64),
  params: z.record(z.string(), z.unknown()).default({}),
  id: z.union([z.number(), z.string()]).nullable().optional(),
});
const amountSchema = z.number().int().positive();
const txIdSchema = z.string().min(1).max(255);
const timeSchema = z.number().int().nonnegative();

const ms = (d: Date | null | undefined) => (d ? d.getTime() : 0);

/**
 * Payme Merchant API (JSON-RPC 2.0, https://developer.help.paycom.uz/metody-merchant-api): Payme bizning endpointni
 * chaqiradi. Avtorizatsiya: `Authorization: Basic base64("Paycom:<KEY>")` (sandbox'da test kaliti). HTTP javob
 * doim 200, xatolar `error.code` bilan. Holat `payment_provider_transactions` da: state 1 (yaratilgan), 2 (bajarilgan),
 * -1 (yaratilgandan keyin bekor), -2 (bajarilgandan keyin bekor = qaytarish); vaqtlar millisekundda.
 */
@Injectable()
export class PaymeMerchantService {
  private readonly logger = new Logger(PaymeMerchantService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: BillingConfig,
    private readonly payments: PaymentsService,
    private readonly fiscal: FiscalService,
    private readonly entitlements: BillingEntitlementService,
  ) {}

  /** Basic auth tekshiruvi (doimiy vaqtda). */
  authorized(header: string | undefined): boolean {
    const key = this.config.paymeKey;
    if (!header || !key || !header.startsWith('Basic ')) return false;
    let decoded: string;
    try {
      decoded = Buffer.from(header.slice(6).trim(), 'base64').toString('utf8');
    } catch {
      return false;
    }
    const idx = decoded.indexOf(':');
    if (idx < 0) return false;
    const login = decoded.slice(0, idx);
    const pass = Buffer.from(decoded.slice(idx + 1));
    const expected = Buffer.from(key);
    return login === 'Paycom' && pass.length === expected.length && timingSafeEqual(pass, expected);
  }

  /** Butun JSON-RPC so'rovini qayta ishlash. `parsed` — null bo'lsa JSON xato. */
  async handle(
    parsed: unknown,
    authorized: boolean,
  ): Promise<{ id: unknown; result?: unknown; error?: ReturnType<PaymeError['toJSON']> }> {
    const req = rpcSchema.safeParse(parsed);
    const id =
      parsed && typeof parsed === 'object' && 'id' in parsed
        ? (parsed as { id: unknown }).id
        : null;
    if (!authorized)
      return { id, error: new PaymeError(PAYME_ERRORS.INSUFFICIENT_PRIVILEGE).toJSON() };
    if (parsed === null) return { id: null, error: new PaymeError(PAYME_ERRORS.PARSE).toJSON() };
    if (!req.success) return { id, error: new PaymeError(PAYME_ERRORS.INVALID_REQUEST).toJSON() };
    let out: RpcResult;
    try {
      out = await this.dispatch(req.data.method, req.data.params);
    } catch (err) {
      this.logger.error({ err, method: req.data.method }, "Payme so'rovi xatosi");
      out = fail(PAYME_ERRORS.SYSTEM);
    }
    return 'error' in out ? { id, error: out.error.toJSON() } : { id, result: out.result };
  }

  private dispatch(method: string, params: Record<string, unknown>): Promise<RpcResult> {
    switch (method) {
      case 'CheckPerformTransaction':
        return this.checkPerform(params);
      case 'CreateTransaction':
        return this.create(params);
      case 'PerformTransaction':
        return this.perform(params);
      case 'CancelTransaction':
        return this.cancel(params);
      case 'CheckTransaction':
        return this.check(params);
      case 'GetStatement':
        return this.statement(params);
      case 'SetFiscalData':
        return this.setFiscalData(params);
      default:
        // ChangePassword: kalit faqat env'da — API orqali almashtirilmaydi (kabinetda yangi kalit → env → deploy).
        return Promise.resolve(fail(PAYME_ERRORS.METHOD_NOT_FOUND, method));
    }
  }

  private get field(): string {
    return this.config.env.PAYME_ACCOUNT_FIELD;
  }

  private reasonToError(reason: NotPayableReason): RpcResult {
    return reason === 'not_found'
      ? fail(PAYME_ERRORS.ORDER_NOT_FOUND, this.field)
      : fail(PAYME_ERRORS.ORDER_NOT_PAYABLE, this.field);
  }

  /** account + amount tekshiruvi (CheckPerform va Create uchun umumiy). */
  private async validateOrder(
    params: Record<string, unknown>,
    db: Tx | PrismaService,
  ): Promise<
    { error: RpcResult } | { paymentId: string; amount: bigint; purpose: Payment['purpose'] }
  > {
    const amount = amountSchema.safeParse(params.amount);
    if (!amount.success) return { error: fail(PAYME_ERRORS.INVALID_AMOUNT) };
    const account = params.account as Record<string, unknown> | undefined;
    const orderRef =
      account && typeof account[this.field] === 'string'
        ? (account[this.field] as string)
        : typeof account?.[this.field] === 'number'
          ? String(account[this.field])
          : null;
    if (!orderRef || !ORDER_REF_RE.test(orderRef))
      return { error: fail(PAYME_ERRORS.ORDER_NOT_FOUND, this.field) };
    const payment = await db.payment.findUnique({ where: { orderRef } });
    if (!payment || payment.provider !== 'payme')
      return { error: fail(PAYME_ERRORS.ORDER_NOT_FOUND, this.field) };
    if (BigInt(amount.data) !== payment.amountMinor)
      return { error: fail(PAYME_ERRORS.INVALID_AMOUNT) };
    const reason = await this.payments.notPayableReason(payment, new Date(), db);
    if (reason) return { error: this.reasonToError(reason) };
    return { paymentId: payment.id, amount: payment.amountMinor, purpose: payment.purpose };
  }

  private async checkPerform(params: Record<string, unknown>): Promise<RpcResult> {
    const v = await this.validateOrder(params, this.prisma);
    if ('error' in v) return v.error;
    const detail = await this.fiscal.paymeDetail(v.amount, v.purpose);
    return ok({ allow: true, ...(detail ? { detail } : {}) });
  }

  private async findTx(id: string, db: Tx | PrismaService) {
    return db.paymentProviderTransaction.findUnique({
      where: { provider_providerTransactionId: { provider: 'payme', providerTransactionId: id } },
    });
  }

  private async lockTx(tx: Tx, id: string): Promise<PaymentProviderTransaction | null> {
    const t = await this.findTx(id, tx);
    if (!t) return null;
    await tx.$queryRaw`SELECT id FROM payments WHERE id = ${t.paymentId}::uuid FOR UPDATE`;
    return tx.paymentProviderTransaction.findUniqueOrThrow({ where: { id: t.id } });
  }

  private expired(t: PaymentProviderTransaction, now: number): boolean {
    return t.createTime !== null && now - t.createTime.getTime() > PAYME_TX_TIMEOUT_MS;
  }

  /** Muddati o'tgan state=1 tranzaksiyani bekor qilish (sabab 4) — commit qilinadi, keyin -31008. */
  private async cancelTimedOut(tx: Tx, t: PaymentProviderTransaction): Promise<void> {
    await tx.paymentProviderTransaction.update({
      where: { id: t.id },
      data: { state: -1, reason: PAYME_CANCEL_REASON.TIMEOUT, cancelTime: new Date() },
    });
    await this.payments.markCanceled(t.paymentId, 'canceled', { code: 'payme_timeout' }, tx);
  }

  private async create(params: Record<string, unknown>): Promise<RpcResult> {
    const id = txIdSchema.safeParse(params.id);
    const time = timeSchema.safeParse(params.time);
    if (!id.success || !time.success) return fail(PAYME_ERRORS.INVALID_REQUEST);
    const now = Date.now();
    return this.prisma.$transaction(async (tx) => {
      const existing = await this.lockTx(tx, id.data);
      if (existing) {
        if (existing.state !== 1) return fail(PAYME_ERRORS.CANT_PERFORM);
        if (this.expired(existing, now)) {
          await this.cancelTimedOut(tx, existing);
          return fail(PAYME_ERRORS.CANT_PERFORM);
        }
        return ok({
          create_time: ms(existing.createTime),
          transaction: existing.id,
          state: existing.state,
        });
      }
      if (now - time.data > PAYME_TX_TIMEOUT_MS) return fail(PAYME_ERRORS.CANT_PERFORM);
      const v = await this.validateOrder(params, tx);
      if ('error' in v) return v.error;
      await tx.$queryRaw`SELECT id FROM payments WHERE id = ${v.paymentId}::uuid FOR UPDATE`;
      // Bir buyurtma — bitta faol (state=1) Payme tranzaksiyasi.
      const busy = await tx.paymentProviderTransaction.findFirst({
        where: { paymentId: v.paymentId, provider: 'payme', state: 1 },
      });
      if (busy) return fail(PAYME_ERRORS.ORDER_BUSY, this.field);
      const created = await tx.paymentProviderTransaction.create({
        data: {
          paymentId: v.paymentId,
          provider: 'payme',
          providerTransactionId: id.data,
          state: 1,
          providerTime: BigInt(time.data),
          createTime: new Date(now),
          amountMinor: v.amount,
        },
      });
      await tx.payment.update({ where: { id: v.paymentId }, data: { status: 'processing' } });
      return ok({ create_time: ms(created.createTime), transaction: created.id, state: 1 });
    });
  }

  private async perform(params: Record<string, unknown>): Promise<RpcResult> {
    const id = txIdSchema.safeParse(params.id);
    if (!id.success) return fail(PAYME_ERRORS.INVALID_REQUEST);
    const now = Date.now();
    let after: { paymentId: string; users: string[] } | null = null;
    const res = await this.prisma.$transaction(async (tx) => {
      const t = await this.lockTx(tx, id.data);
      if (!t) return fail(PAYME_ERRORS.TRANSACTION_NOT_FOUND);
      if (t.state === 2)
        return ok({ transaction: t.id, perform_time: ms(t.performTime), state: 2 });
      if (t.state !== 1) return fail(PAYME_ERRORS.CANT_PERFORM);
      if (this.expired(t, now)) {
        await this.cancelTimedOut(tx, t);
        return fail(PAYME_ERRORS.CANT_PERFORM);
      }
      const performTime = new Date(now);
      await tx.paymentProviderTransaction.update({
        where: { id: t.id },
        data: { state: 2, performTime },
      });
      const r = await this.payments.markSucceeded(
        t.paymentId,
        {
          providerTransactionId: id.data,
          paidAt: performTime,
          raw: { method: 'PerformTransaction', id: id.data },
        },
        tx,
      );
      if (r.changed) after = { paymentId: t.paymentId, users: r.affectedUserIds };
      return ok({ transaction: t.id, perform_time: performTime.getTime(), state: 2 });
    });
    if (after)
      await this.payments.afterSucceeded(
        (after as { paymentId: string }).paymentId,
        (after as { users: string[] }).users,
      );
    return res;
  }

  private async cancel(params: Record<string, unknown>): Promise<RpcResult> {
    const id = txIdSchema.safeParse(params.id);
    const reason = z.number().int().safeParse(params.reason);
    if (!id.success) return fail(PAYME_ERRORS.INVALID_REQUEST);
    let users: string[] = [];
    const res = await this.prisma.$transaction(async (tx) => {
      const t = await this.lockTx(tx, id.data);
      if (!t) return fail(PAYME_ERRORS.TRANSACTION_NOT_FOUND);
      if (t.state === -1 || t.state === -2)
        return ok({ transaction: t.id, cancel_time: ms(t.cancelTime), state: t.state });
      const cancelTime = new Date();
      const r = reason.success ? reason.data : null;
      if (t.state === 1) {
        await tx.paymentProviderTransaction.update({
          where: { id: t.id },
          data: { state: -1, reason: r, cancelTime },
        });
        await this.payments.markCanceled(
          t.paymentId,
          'canceled',
          { code: `payme_cancel_${r ?? 'x'}` },
          tx,
        );
        return ok({ transaction: t.id, cancel_time: cancelTime.getTime(), state: -1 });
      }
      // state 2 → -2: pul foydalanuvchiga qaytariladi; obuna darhol tugaydi (raqamli xizmat — qaytarish mumkin).
      await tx.paymentProviderTransaction.update({
        where: { id: t.id },
        data: { state: -2, reason: r, cancelTime },
      });
      const out = await this.payments.applyRefund(tx, t.paymentId, {
        amountMinor: t.amountMinor,
        provider: 'payme',
        providerRefundId: t.providerTransactionId,
        reason: `payme_cancel_${r ?? 'x'}`,
      });
      users = out.affectedUserIds;
      return ok({ transaction: t.id, cancel_time: cancelTime.getTime(), state: -2 });
    });
    await this.entitlements.invalidate(users);
    return res;
  }

  private async check(params: Record<string, unknown>): Promise<RpcResult> {
    const id = txIdSchema.safeParse(params.id);
    if (!id.success) return fail(PAYME_ERRORS.INVALID_REQUEST);
    const t = await this.findTx(id.data, this.prisma);
    if (!t) return fail(PAYME_ERRORS.TRANSACTION_NOT_FOUND);
    return ok({
      create_time: ms(t.createTime),
      perform_time: ms(t.performTime),
      cancel_time: ms(t.cancelTime),
      transaction: t.id,
      state: t.state,
      reason: t.reason ?? null,
    });
  }

  private async statement(params: Record<string, unknown>): Promise<RpcResult> {
    const from = timeSchema.safeParse(params.from);
    const to = timeSchema.safeParse(params.to);
    if (!from.success || !to.success) return fail(PAYME_ERRORS.INVALID_REQUEST);
    const rows = await this.prisma.paymentProviderTransaction.findMany({
      where: { provider: 'payme', providerTime: { gte: BigInt(from.data), lte: BigInt(to.data) } },
      include: { payment: { select: { orderRef: true } } },
      orderBy: { providerTime: 'asc' },
      take: 10_000,
    });
    return ok({
      transactions: rows.map((t) => ({
        id: t.providerTransactionId,
        time: Number(t.providerTime ?? 0n),
        amount: Number(t.amountMinor),
        account: { [this.field]: t.payment.orderRef },
        create_time: ms(t.createTime),
        perform_time: ms(t.performTime),
        cancel_time: ms(t.cancelTime),
        transaction: t.id,
        state: t.state,
        reason: t.reason ?? null,
      })),
    });
  }

  private async setFiscalData(params: Record<string, unknown>): Promise<RpcResult> {
    const id = txIdSchema.safeParse(params.id);
    const type = z.enum(['PERFORM', 'CANCEL']).safeParse(params.type);
    const data = z.record(z.string(), z.unknown()).safeParse(params.fiscal_data);
    if (!id.success || !type.success || !data.success) return fail(PAYME_ERRORS.INVALID_REQUEST);
    const t = await this.findTx(id.data, this.prisma);
    if (!t) return fail(PAYME_ERRORS.TRANSACTION_NOT_FOUND);
    await this.fiscal.applyPaymeFiscalData(t.paymentId, type.data, data.data as PaymeFiscalData);
    return ok({ success: true });
  }
}
