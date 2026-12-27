import { Injectable, Logger } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { PrismaService } from '../../../prisma/prisma.service';
import { BillingConfig } from '../../billing.config';
import { ORDER_REF_RE } from '../../core/order-ref';
import { BillingEntitlementService } from '../../entitlement.service';
import { PaymentsService } from '../../payments.service';

/** Uzum Bank Merchant API xato kodlari. */
export const UZUM_ERRORS = {
  AUTH_FAILED: 10001,
  PARSE_JSON: 10002,
  METHOD_ERROR: 10003,
  REQUIRED_PARAMS_MISSING: 10005,
  INCORRECT_SERVICE_ID: 10006,
  PAYABLE_NOT_FOUND: 10007,
  ALREADY_PAID: 10008,
  CANCELLED: 10009,
  TRANSACTION_ALREADY_CREATED: 10010,
  INCORRECT_AMOUNT: 10011,
  TRANSACTION_NOT_FOUND: 10014,
  TRANSACTION_CANCELLED: 10015,
  TRANSACTION_ALREADY_CONFIRMED: 10016,
  CANNOT_BE_REVERSED: 10017,
  TRANSACTION_ALREADY_REVERSED: 10018,
  OTHER: 99999,
} as const;

export type UzumMethod = 'check' | 'create' | 'confirm' | 'reverse' | 'status';
type Reply = { status: number; body: Record<string, unknown> };

const baseSchema = z.object({
  serviceId: z.union([z.number(), z.string()]).transform(String),
  timestamp: z.union([z.number(), z.string()]).optional(),
  transId: z.string().min(1).max(255).optional(),
  amount: z.number().int().positive().optional(),
  params: z.record(z.string(), z.unknown()).optional(),
});

/** state: 1 CREATED, 2 CONFIRMED, -1 FAILED (tasdiqlanmagan/bekor), -2 REVERSED (tasdiqlangandan keyin). */
const STATE_NAME: Record<number, string> = {
  1: 'CREATED',
  2: 'CONFIRMED',
  [-1]: 'FAILED',
  [-2]: 'REVERSED',
};

/**
 * Uzum Bank Merchant API: Uzum bizning 5 ta webhook'imizni chaqiradi — `check`, `create`, `confirm`, `reverse`,
 * `status` (JSON, `Authorization: Basic login:password`). Buyurtma `params.orderId` (= payments.order_ref),
 * summa tiyinda. Xatolar HTTP 400 + `status: FAILED` + `errorCode`. Ixtiyoriy qo'shimcha himoya:
 * `UZUM_WEBHOOK_HMAC_SECRET` berilsa `X-Signature: hex(HMAC-SHA256(raw body))` ham majburiy.
 * `confirm` yaratilgandan `UZUM_CONFIRM_TIMEOUT_MIN` daqiqadan keyin kelsa — tranzaksiya FAILED.
 */
@Injectable()
export class UzumMerchantService {
  private readonly logger = new Logger(UzumMerchantService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: BillingConfig,
    private readonly payments: PaymentsService,
    private readonly entitlements: BillingEntitlementService,
  ) {}

  authorized(header: string | undefined): boolean {
    const { UZUM_WEBHOOK_LOGIN: login, UZUM_WEBHOOK_PASSWORD: password } = this.config.env;
    if (!header?.startsWith('Basic ') || !login || !password) return false;
    const got = Buffer.from(Buffer.from(header.slice(6).trim(), 'base64').toString('utf8'));
    const exp = Buffer.from(`${login}:${password}`);
    return got.length === exp.length && timingSafeEqual(got, exp);
  }

  signatureValid(raw: string, header: string | undefined): boolean {
    const secret = this.config.env.UZUM_WEBHOOK_HMAC_SECRET;
    if (!secret) return true;
    if (!header) return false;
    const exp = Buffer.from(createHmac('sha256', secret).update(raw).digest('hex'));
    const got = Buffer.from(header.trim().toLowerCase());
    return got.length === exp.length && timingSafeEqual(got, exp);
  }

  authError(body: unknown): Reply {
    const b = (body ?? {}) as Record<string, unknown>;
    return {
      status: 401,
      body: {
        serviceId: b.serviceId ?? null,
        timestamp: b.timestamp ?? null,
        status: 'FAILED',
        errorCode: UZUM_ERRORS.AUTH_FAILED,
      },
    };
  }

  async handle(method: UzumMethod, body: unknown): Promise<Reply> {
    if (body === null)
      return { status: 400, body: { status: 'FAILED', errorCode: UZUM_ERRORS.PARSE_JSON } };
    const parsed = baseSchema.safeParse(body);
    const b = (body ?? {}) as Record<string, unknown>;
    const err = (code: number, extra: Record<string, unknown> = {}): Reply => ({
      status: 400,
      body: {
        serviceId: b.serviceId ?? null,
        ...(method === 'check'
          ? { timestamp: b.timestamp ?? null }
          : { transId: b.transId ?? null }),
        status: 'FAILED',
        errorCode: code,
        ...extra,
      },
    });
    if (!parsed.success) return err(UZUM_ERRORS.REQUIRED_PARAMS_MISSING);
    const req = parsed.data;
    if (req.serviceId !== this.config.env.UZUM_SERVICE_ID)
      return err(UZUM_ERRORS.INCORRECT_SERVICE_ID);
    try {
      switch (method) {
        case 'check':
          return await this.check(req, err);
        case 'create':
          return await this.create(req, err);
        case 'confirm':
          return await this.confirm(req, err);
        case 'reverse':
          return await this.reverse(req, err);
        case 'status':
          return await this.status(req, err);
      }
    } catch (e) {
      this.logger.error({ err: e, method }, "Uzum so'rovi xatosi");
      return err(UZUM_ERRORS.OTHER);
    }
  }

  private orderRef(params: Record<string, unknown> | undefined): string | null {
    const v = params?.orderId ?? params?.order_id ?? params?.account;
    const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v : null;
    return s && ORDER_REF_RE.test(s) ? s : null;
  }

  private async check(req: z.infer<typeof baseSchema>, err: (c: number) => Reply): Promise<Reply> {
    const ref = this.orderRef(req.params);
    if (!ref) return err(UZUM_ERRORS.REQUIRED_PARAMS_MISSING);
    const payment = await this.prisma.payment.findUnique({ where: { orderRef: ref } });
    if (!payment || payment.provider !== 'uzum') return err(UZUM_ERRORS.PAYABLE_NOT_FOUND);
    const reason = await this.payments.notPayableReason(payment);
    if (reason === 'already_paid' || reason === 'already_premium')
      return err(UZUM_ERRORS.ALREADY_PAID);
    if (reason) return err(UZUM_ERRORS.CANCELLED);
    return {
      status: 200,
      body: {
        serviceId: Number(req.serviceId) || req.serviceId,
        timestamp: req.timestamp ?? Date.now(),
        status: 'OK',
        data: { orderId: { value: ref }, amount: { value: Number(payment.amountMinor) } },
      },
    };
  }

  private async create(
    req: z.infer<typeof baseSchema>,
    err: (c: number, e?: Record<string, unknown>) => Reply,
  ): Promise<Reply> {
    const ref = this.orderRef(req.params);
    if (!ref || !req.transId || !req.amount) return err(UZUM_ERRORS.REQUIRED_PARAMS_MISSING);
    const transId = req.transId;
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.paymentProviderTransaction.findUnique({
        where: {
          provider_providerTransactionId: { provider: 'uzum', providerTransactionId: transId },
        },
      });
      if (existing)
        return err(UZUM_ERRORS.TRANSACTION_ALREADY_CREATED, {
          transTime: existing.createTime?.getTime() ?? null,
        });
      const payment = await tx.payment.findUnique({ where: { orderRef: ref } });
      if (!payment || payment.provider !== 'uzum') return err(UZUM_ERRORS.PAYABLE_NOT_FOUND);
      await tx.$queryRaw`SELECT id FROM payments WHERE id = ${payment.id}::uuid FOR UPDATE`;
      const fresh = await tx.payment.findUniqueOrThrow({ where: { id: payment.id } });
      const reason = await this.payments.notPayableReason(fresh, new Date(), tx);
      if (reason === 'already_paid' || reason === 'already_premium')
        return err(UZUM_ERRORS.ALREADY_PAID);
      if (reason) return err(UZUM_ERRORS.CANCELLED);
      if (BigInt(req.amount!) !== fresh.amountMinor) return err(UZUM_ERRORS.INCORRECT_AMOUNT);
      const busy = await tx.paymentProviderTransaction.findFirst({
        where: { paymentId: fresh.id, provider: 'uzum', state: 1 },
      });
      if (busy) return err(UZUM_ERRORS.ALREADY_PAID);
      const now = new Date();
      await tx.paymentProviderTransaction.create({
        data: {
          paymentId: fresh.id,
          provider: 'uzum',
          providerTransactionId: transId,
          state: 1,
          createTime: now,
          providerTime: req.timestamp ? BigInt(req.timestamp) : null,
          amountMinor: fresh.amountMinor,
        },
      });
      await tx.payment.update({ where: { id: fresh.id }, data: { status: 'processing' } });
      return {
        status: 200,
        body: {
          serviceId: Number(req.serviceId) || req.serviceId,
          transId,
          status: 'CREATED',
          transTime: now.getTime(),
          data: { orderId: { value: ref } },
          amount: Number(fresh.amountMinor),
        },
      };
    });
  }

  private async confirm(
    req: z.infer<typeof baseSchema>,
    err: (c: number, e?: Record<string, unknown>) => Reply,
  ): Promise<Reply> {
    if (!req.transId) return err(UZUM_ERRORS.REQUIRED_PARAMS_MISSING);
    const transId = req.transId;
    let after: { paymentId: string; users: string[] } | null = null;
    const out = await this.prisma.$transaction(async (tx) => {
      const t = await tx.paymentProviderTransaction.findUnique({
        where: {
          provider_providerTransactionId: { provider: 'uzum', providerTransactionId: transId },
        },
      });
      if (!t) return err(UZUM_ERRORS.TRANSACTION_NOT_FOUND);
      await tx.$queryRaw`SELECT id FROM payments WHERE id = ${t.paymentId}::uuid FOR UPDATE`;
      const cur = await tx.paymentProviderTransaction.findUniqueOrThrow({ where: { id: t.id } });
      if (cur.state === 2)
        return err(UZUM_ERRORS.TRANSACTION_ALREADY_CONFIRMED, {
          confirmTime: cur.performTime?.getTime() ?? null,
        });
      if (cur.state < 0) return err(UZUM_ERRORS.TRANSACTION_CANCELLED);
      const now = new Date();
      const timedOut =
        cur.createTime &&
        now.getTime() - cur.createTime.getTime() >=
          this.config.env.UZUM_CONFIRM_TIMEOUT_MIN * 60_000;
      const payment = await tx.payment.findUniqueOrThrow({ where: { id: cur.paymentId } });
      const reason = timedOut ? 'expired' : await this.payments.notPayableReason(payment, now, tx);
      if (reason) {
        await tx.paymentProviderTransaction.update({
          where: { id: cur.id },
          data: { state: -1, cancelTime: now, reason: UZUM_ERRORS.TRANSACTION_CANCELLED },
        });
        await this.payments.markCanceled(payment.id, 'canceled', { code: `uzum_${reason}` }, tx);
        return err(UZUM_ERRORS.TRANSACTION_CANCELLED);
      }
      await tx.paymentProviderTransaction.update({
        where: { id: cur.id },
        data: { state: 2, performTime: now },
      });
      const r = await this.payments.markSucceeded(
        payment.id,
        { providerTransactionId: transId, paidAt: now, raw: { method: 'confirm', transId } },
        tx,
      );
      if (r.changed) after = { paymentId: payment.id, users: r.affectedUserIds };
      return {
        status: 200,
        body: {
          serviceId: Number(req.serviceId) || req.serviceId,
          transId,
          status: 'CONFIRMED',
          confirmTime: now.getTime(),
          data: { orderId: { value: payment.orderRef } },
          amount: Number(payment.amountMinor),
        },
      };
    });
    if (after)
      await this.payments.afterSucceeded(
        (after as { paymentId: string }).paymentId,
        (after as { users: string[] }).users,
      );
    return out;
  }

  private async reverse(
    req: z.infer<typeof baseSchema>,
    err: (c: number, e?: Record<string, unknown>) => Reply,
  ): Promise<Reply> {
    if (!req.transId) return err(UZUM_ERRORS.REQUIRED_PARAMS_MISSING);
    const transId = req.transId;
    let users: string[] = [];
    const out = await this.prisma.$transaction(async (tx) => {
      const t = await tx.paymentProviderTransaction.findUnique({
        where: {
          provider_providerTransactionId: { provider: 'uzum', providerTransactionId: transId },
        },
      });
      if (!t) return err(UZUM_ERRORS.TRANSACTION_NOT_FOUND);
      await tx.$queryRaw`SELECT id FROM payments WHERE id = ${t.paymentId}::uuid FOR UPDATE`;
      const cur = await tx.paymentProviderTransaction.findUniqueOrThrow({ where: { id: t.id } });
      if (cur.state === -2 || cur.state === -1)
        return err(UZUM_ERRORS.TRANSACTION_ALREADY_REVERSED, {
          reverseTime: cur.cancelTime?.getTime() ?? null,
        });
      const now = new Date();
      const payment = await tx.payment.findUniqueOrThrow({ where: { id: cur.paymentId } });
      if (cur.state === 1) {
        await tx.paymentProviderTransaction.update({
          where: { id: cur.id },
          data: { state: -1, cancelTime: now },
        });
        await this.payments.markCanceled(payment.id, 'canceled', { code: 'uzum_reversed' }, tx);
      } else {
        await tx.paymentProviderTransaction.update({
          where: { id: cur.id },
          data: { state: -2, cancelTime: now },
        });
        const r = await this.payments.applyRefund(tx, payment.id, {
          amountMinor: cur.amountMinor,
          provider: 'uzum',
          providerRefundId: transId,
          reason: 'uzum_reverse',
        });
        users = r.affectedUserIds;
      }
      return {
        status: 200,
        body: {
          serviceId: Number(req.serviceId) || req.serviceId,
          transId,
          status: 'REVERSED',
          reverseTime: now.getTime(),
          data: { orderId: { value: payment.orderRef } },
          amount: Number(cur.amountMinor),
        },
      };
    });
    await this.entitlements.invalidate(users);
    return out;
  }

  private async status(req: z.infer<typeof baseSchema>, err: (c: number) => Reply): Promise<Reply> {
    if (!req.transId) return err(UZUM_ERRORS.REQUIRED_PARAMS_MISSING);
    const t = await this.prisma.paymentProviderTransaction.findUnique({
      where: {
        provider_providerTransactionId: { provider: 'uzum', providerTransactionId: req.transId },
      },
      include: { payment: { select: { orderRef: true } } },
    });
    if (!t) return err(UZUM_ERRORS.TRANSACTION_NOT_FOUND);
    return {
      status: 200,
      body: {
        serviceId: Number(req.serviceId) || req.serviceId,
        transId: req.transId,
        status: STATE_NAME[t.state] ?? 'FAILED',
        transTime: t.createTime?.getTime() ?? null,
        confirmTime: t.performTime?.getTime() ?? null,
        reverseTime: t.cancelTime?.getTime() ?? null,
        data: { orderId: { value: t.payment.orderRef } },
        amount: Number(t.amountMinor),
      },
    };
  }
}
