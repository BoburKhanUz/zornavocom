import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Prisma, type BillingPeriod } from '@prisma/client';
import {
  allFreeRequestSchema,
  PLAN_CODES,
  planPatchSchema,
  planUpsertSchema,
  promoPatchSchema,
  promoUpsertSchema,
  refundRequestSchema,
  transactionsQuerySchema,
  type FinanceOverview,
  type Plan as PlanRow,
  type PromoCode as PromoRow,
  type RefundResult,
} from '@zornavo/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type Redis from 'ioredis';
import { z } from 'zod';
import { Audit } from '../../audit/audit.decorator';
import { CurrentUser, RequirePermission, StepUp } from '../../common/decorators/auth.decorators';
import {
  ApiZodBody,
  ApiZodQuery,
  ZodBody,
  ZodQuery,
} from '../../common/decorators/zod-api.decorators';
import { Errors } from '../../common/errors/app-exception';
import type { AuthUser } from '../../common/security/auth-user';
import { BillingRefundService } from '../../billing/refund.service';
import { requestMeta } from '../../common/http/request-meta';
import { PrismaService } from '../../prisma/prisma.service';
import { REDIS } from '../../redis/redis.module';
import { SettingsService } from '../../settings/settings.service';
import { ApprovalService } from '../approval.service';
import { cached, invalidateCache } from '../ops/cache';

const overviewQuery = z.object({ days: z.coerce.number().int().min(7).max(365).default(30) });
const s = (v: bigint | null | undefined) => (v ?? 0n).toString();
const monthlyMinor = (amount: bigint, period: BillingPeriod, interval: number) => {
  const n = BigInt(Math.max(1, interval));
  if (period === 'year') return amount / (12n * n);
  if (period === 'month') return amount / n;
  if (period === 'week') return (amount * 52n) / (12n * n);
  return (amount * 365n) / (12n * n);
};
const uiStatus = (st: string): 'succeeded' | 'failed' | 'pending' | 'refunded' =>
  st === 'succeeded' || st === 'partially_refunded'
    ? 'succeeded'
    : st === 'refunded'
      ? 'refunded'
      : st === 'failed' || st === 'canceled'
        ? 'failed'
        : 'pending';

/**
 * Moliya: daromad paneli, to'lovlar ro'yxati va qaytarish, tariflar/narxlar, promo-kodlar, "hamma bepul" (to'rt ko'z).
 * To'lov provayderlari va obuna hayot sikli — W6 (bu yerda faqat o'qiladi; qaytarish W6 `BillingRefundService` orqali — yagona yo'l).
 */
@ApiTags('admin-finance')
@ApiBearerAuth()
@Controller('admin')
export class AdminFinanceController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly approvals: ApprovalService,
    private readonly refunds: BillingRefundService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  // ---------------------------------------------------------------- daromad paneli

  @RequirePermission('billing.read')
  @Get('finance/overview')
  @ApiZodQuery(overviewQuery)
  overview(@ZodQuery(overviewQuery) q: z.infer<typeof overviewQuery>): Promise<FinanceOverview> {
    return cached(this.redis, `finance:overview:${q.days}`, 60, () => this.computeOverview(q.days));
  }

  private async computeOverview(days: number): Promise<FinanceOverview> {
    const since = new Date(Date.now() - days * 86400_000);
    const [totals] = await this.prisma.$queryRaw<
      Array<{
        revenue: bigint | null;
        refunds: bigint | null;
        fees: bigint | null;
        ok: bigint;
        failed: bigint;
        total: bigint;
      }>
    >`
      SELECT sum(amount_minor) FILTER (WHERE status IN ('succeeded','partially_refunded','refunded')) AS revenue,
             sum(refunded_minor) AS refunds,
             sum(fee_minor) FILTER (WHERE status IN ('succeeded','partially_refunded','refunded')) AS fees,
             count(*) FILTER (WHERE status IN ('succeeded','partially_refunded','refunded')) AS ok,
             count(*) FILTER (WHERE status IN ('failed','canceled')) AS failed,
             count(*) AS total
      FROM payments WHERE created_at >= ${since} AND currency = 'UZS'`;
    const series = await this.prisma.$queryRaw<
      Array<{ d: Date; revenue: bigint | null; n: bigint }>
    >`
      SELECT (date_trunc('day', paid_at AT TIME ZONE 'Asia/Tashkent'))::date AS d,
             sum(amount_minor - refunded_minor) AS revenue, count(*) AS n
      FROM payments WHERE paid_at >= ${since} AND status IN ('succeeded','partially_refunded','refunded') AND currency = 'UZS'
      GROUP BY 1 ORDER BY 1`;
    const byProvider = await this.prisma.$queryRaw<
      Array<{ provider: string; revenue: bigint | null; n: bigint; failed: bigint }>
    >`
      SELECT provider::text, sum(amount_minor - refunded_minor) FILTER (WHERE status IN ('succeeded','partially_refunded','refunded')) AS revenue,
             count(*) FILTER (WHERE status IN ('succeeded','partially_refunded','refunded')) AS n,
             count(*) FILTER (WHERE status IN ('failed','canceled')) AS failed
      FROM payments WHERE created_at >= ${since} GROUP BY 1 ORDER BY 2 DESC NULLS LAST`;
    const subs = await this.prisma.subscription.findMany({
      where: { status: { in: ['active', 'past_due', 'trialing'] } },
      select: {
        status: true,
        plan: { select: { code: true } },
        planPrice: { select: { amountMinor: true, period: true, intervalCount: true } },
      },
    });
    const byPlan = new Map<string, { active: number; mrr: bigint }>();
    let mrr = 0n;
    for (const sub of subs) {
      const m =
        sub.status !== 'trialing' && sub.planPrice
          ? monthlyMinor(
              sub.planPrice.amountMinor,
              sub.planPrice.period,
              sub.planPrice.intervalCount,
            )
          : 0n;
      mrr += m;
      const cur = byPlan.get(sub.plan.code) ?? { active: 0, mrr: 0n };
      byPlan.set(sub.plan.code, { active: cur.active + 1, mrr: cur.mrr + m });
    }
    const [created, canceled] = await Promise.all([
      this.prisma.subscription.count({
        where: { createdAt: { gte: since }, status: { notIn: ['pending'] } },
      }),
      this.prisma.subscription.count({ where: { canceledAt: { gte: since } } }),
    ]);
    const paying = subs.filter((x) => x.status !== 'trialing').length;
    const total = Number(totals?.total ?? 0n);
    return {
      currency: 'UZS',
      days,
      revenueMinor: s(totals?.revenue),
      refundsMinor: s(totals?.refunds),
      feesMinor: s(totals?.fees),
      mrrMinor: mrr.toString(),
      arpuMinor: paying ? (mrr / BigInt(paying)).toString() : '0',
      activeSubscriptions: subs.length,
      newSubscriptions: created,
      canceledSubscriptions: canceled,
      churnRate: subs.length + canceled ? canceled / (subs.length + canceled) : 0,
      failedPaymentRate: total ? Number(totals?.failed ?? 0n) / total : 0,
      allFree: await this.settings.get('all_free_mode'),
      series: series.map((r) => ({
        date: r.d.toISOString().slice(0, 10),
        revenueMinor: s(r.revenue),
        payments: Number(r.n),
      })),
      byProvider: byProvider.map((r) => ({
        provider: r.provider,
        revenueMinor: s(r.revenue),
        payments: Number(r.n),
        failed: Number(r.failed),
      })),
      byPlan: [...byPlan.entries()]
        .map(([plan, v]) => ({ plan, active: v.active, mrrMinor: v.mrr.toString() }))
        .sort((a, b) => b.active - a.active),
    };
  }

  // ---------------------------------------------------------------- to'lovlar

  /** `useResource('transactions')` — transactionSchema + qo'shimcha maydonlar. */
  @RequirePermission('billing.read')
  @Get('transactions')
  @ApiZodQuery(transactionsQuerySchema)
  async transactions(
    @ZodQuery(transactionsQuerySchema) q: z.infer<typeof transactionsQuerySchema>,
  ) {
    const statusMap: Record<string, Prisma.PaymentWhereInput['status']> = {
      succeeded: { in: ['succeeded', 'partially_refunded'] },
      refunded: 'refunded',
      failed: { in: ['failed', 'canceled'] },
      pending: { in: ['pending', 'processing'] },
    };
    const rows = await this.prisma.payment.findMany({
      where: {
        ...(q.status ? { status: statusMap[q.status] } : {}),
        ...(q.provider ? { provider: q.provider as never } : {}),
        ...(q.before ? { createdAt: { lt: new Date(q.before) } } : {}),
        ...(q.q
          ? {
              OR: [
                { orderRef: { contains: q.q, mode: 'insensitive' } },
                { providerTransactionId: { contains: q.q } },
                { user: { displayName: { contains: q.q, mode: 'insensitive' } } },
              ],
            }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: q.limit,
      include: {
        user: { select: { displayName: true } },
        subscription: { select: { plan: { select: { code: true } } } },
      },
    });
    return rows.map((p) => ({
      id: p.id,
      provider: p.provider,
      providerTxnId: p.providerTransactionId ?? p.orderRef,
      userName: p.user?.displayName ?? '—',
      plan: p.subscription?.plan.code ?? p.purpose,
      amountUzs: Number(p.amountMinor) / 100,
      amountMinor: p.amountMinor.toString(),
      refundedMinor: p.refundedMinor.toString(),
      status: uiStatus(p.status),
      rawStatus: p.status,
      createdAt: p.createdAt.toISOString(),
      errorCode: p.failureCode,
    }));
  }

  /**
   * Qaytarish — W6 `BillingRefundService.refund()` ga delegatsiya (yagona qaytarish yo'li: provayder adapteri,
   * qisman/to'liq, obuna tugatish, entitlement keshi, audit). Yagona admin qaytarish endpointi
   * (eski `POST /admin/billing/payments/:id/refunds` W35 da olib tashlandi), admin panel shakli (`refundResultSchema`). Summa berilmasa — qolgan summa to'liq.
   * Provayderda API orqali qaytarish yo'q — 400 REFUND_UNSUPPORTED (merchant kabinetidan).
   */
  @RequirePermission('billing.refund')
  @StepUp(300)
  @Audit('payment.refund', { entityType: 'payment', entityIdParam: 'id' })
  @Post('payments/:id/refund')
  @ApiZodBody(refundRequestSchema)
  async refund(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(refundRequestSchema) b: z.infer<typeof refundRequestSchema>,
    @CurrentUser() user: AuthUser,
    @Req() req: FastifyRequest,
  ): Promise<RefundResult> {
    let amount: bigint;
    if (b.amountMinor) amount = BigInt(b.amountMinor);
    else {
      const p = await this.prisma.payment.findUnique({
        where: { id },
        select: { amountMinor: true, refundedMinor: true },
      });
      if (!p) throw Errors.notFound("To'lov topilmadi");
      const pending =
        (
          await this.prisma.refund.aggregate({
            where: { paymentId: id, status: 'pending' },
            _sum: { amountMinor: true },
          })
        )._sum.amountMinor ?? 0n;
      amount = p.amountMinor - p.refundedMinor - pending;
    }
    const meta = requestMeta(req);
    const r = await this.refunds.refund(id, amount, b.reason, {
      userId: user.id,
      ip: meta.ip,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    await invalidateCache(this.redis, 'finance:');
    const row = await this.prisma.refund.findUniqueOrThrow({
      where: { id: r.id },
      select: { providerRefundId: true },
    });
    const status =
      r.status === 'succeeded' ? 'succeeded' : r.status === 'failed' ? 'failed' : 'pending';
    return {
      refundId: r.id,
      status,
      providerRefundId: row.providerRefundId ?? null,
      amountMinor: amount.toString(),
    };
  }

  // ---------------------------------------------------------------- tariflar

  @RequirePermission('billing.read')
  @Get('plans')
  async plans(): Promise<PlanRow[]> {
    const plans = await this.prisma.plan.findMany({
      orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
      include: {
        prices: { where: { isActive: true, currency: 'UZS' }, orderBy: { createdAt: 'desc' } },
      },
    });
    return plans
      .filter((p) => (PLAN_CODES as readonly string[]).includes(p.code))
      .map((p) => this.planView(p));
  }

  @RequirePermission('plans.manage')
  @StepUp(600)
  @Audit('plan.create', { entityType: 'plan' })
  @Post('plans')
  @ApiZodBody(planUpsertSchema)
  async createPlan(
    @ZodBody(planUpsertSchema) b: z.infer<typeof planUpsertSchema>,
  ): Promise<PlanRow> {
    if (await this.prisma.plan.findUnique({ where: { code: b.code } }))
      throw Errors.conflict('PLAN_EXISTS', 'Bu kodli tarif mavjud');
    const plan = await this.prisma.plan.create({
      data: {
        code: b.code,
        nameI18n: b.name,
        features: {},
        maxMembers: b.maxMembers,
        isActive: b.active,
        prices: {
          create: b.prices.map((pr) => ({
            period: pr.period,
            amountMinor: BigInt(pr.amountUzs) * 100n,
            trialDays: b.trialDays,
          })),
        },
      },
      include: { prices: true },
    });
    await invalidateCache(this.redis, 'finance:');
    return this.planView(plan);
  }

  /**
   * Narx versiyalanadi (W6 billing modeli bilan bir xil): eski narx yopiladi (isActive=false, validTo=now) va yangi qator
   * (validFrom=now). Checkout faqat faol + amal qilish oynasidagi narxni ko'rsatadi; mavjud obuna keyingi uzaytirishda
   * shu davrning yangi faol narxiga o'tadi (`CheckoutService.renewalPrice`). Narx qatorlari o'chirilmaydi (to'lov tarixi).
   */
  @RequirePermission('plans.manage')
  @StepUp(600)
  @Audit('plan.update', { entityType: 'plan', entityIdParam: 'code' })
  @Patch('plans/:code')
  @ApiZodBody(planPatchSchema)
  async updatePlan(
    @Param('code') code: string,
    @ZodBody(planPatchSchema) b: z.infer<typeof planPatchSchema>,
  ): Promise<PlanRow> {
    const plan = await this.prisma.plan.findUnique({
      where: { code },
      include: { prices: { where: { isActive: true, currency: 'UZS' } } },
    });
    if (!plan) throw Errors.notFound('Tarif topilmadi');
    await this.prisma.$transaction(async (tx) => {
      await tx.plan.update({
        where: { id: plan.id },
        data: {
          ...(b.name ? { nameI18n: b.name } : {}),
          ...(b.maxMembers ? { maxMembers: b.maxMembers } : {}),
          ...(b.active !== undefined ? { isActive: b.active } : {}),
        },
      });
      const now = new Date();
      for (const pr of b.prices ?? []) {
        const cur = plan.prices.find((x) => x.period === pr.period && x.intervalCount === 1);
        const amount = BigInt(pr.amountUzs) * 100n;
        const trial = b.trialDays ?? cur?.trialDays ?? 0;
        if (cur && cur.amountMinor === amount && cur.trialDays === trial) continue;
        if (cur)
          await tx.planPrice.update({
            where: { id: cur.id },
            data: { isActive: false, validTo: now },
          });
        await tx.planPrice.create({
          data: {
            planId: plan.id,
            period: pr.period,
            amountMinor: amount,
            trialDays: trial,
            validFrom: now,
          },
        });
      }
      if (b.trialDays !== undefined && !b.prices) {
        for (const cur of plan.prices) {
          if (cur.trialDays === b.trialDays) continue;
          await tx.planPrice.update({
            where: { id: cur.id },
            data: { isActive: false, validTo: now },
          });
          await tx.planPrice.create({
            data: {
              planId: plan.id,
              period: cur.period,
              intervalCount: cur.intervalCount,
              amountMinor: cur.amountMinor,
              trialDays: b.trialDays,
              validFrom: now,
            },
          });
        }
      }
    });
    await invalidateCache(this.redis, 'finance:');
    const fresh = await this.prisma.plan.findUniqueOrThrow({
      where: { id: plan.id },
      include: {
        prices: { where: { isActive: true, currency: 'UZS' }, orderBy: { createdAt: 'desc' } },
      },
    });
    return this.planView(fresh);
  }

  private planView(p: Prisma.PlanGetPayload<{ include: { prices: true } }>): PlanRow {
    const active = p.prices.filter((x) => x.isActive && x.currency === 'UZS');
    const seen = new Set<string>();
    const prices = active
      .filter((x) => (seen.has(x.period) ? false : (seen.add(x.period), true)))
      .map((x) => ({ period: x.period, amountUzs: Number(x.amountMinor / 100n) }));
    return {
      code: p.code as PlanRow['code'],
      name: {
        'uz-Latn': '',
        'uz-Cyrl': '',
        ru: '',
        en: '',
        ...(p.nameI18n as Record<string, string>),
      },
      maxMembers: p.maxMembers,
      trialDays: active.find((x) => x.period === 'month')?.trialDays ?? active[0]?.trialDays ?? 0,
      prices,
      active: p.isActive,
    };
  }

  // ---------------------------------------------------------------- promo-kodlar

  @RequirePermission('billing.read')
  @Get('promoCodes')
  async promoCodes(): Promise<PromoRow[]> {
    const [rows, plans] = await Promise.all([
      this.prisma.promoCode.findMany({ orderBy: { createdAt: 'desc' }, take: 500 }),
      this.prisma.plan.findMany({ select: { id: true, code: true } }),
    ]);
    const codeOf = new Map(plans.map((p) => [p.id, p.code]));
    return rows.map((r) => ({
      code: r.code,
      discountPercent: r.percentOffBps
        ? Math.round(r.percentOffBps / 100)
        : r.type === 'free_period'
          ? 100
          : 0,
      plans: r.planIds
        .map((id) => codeOf.get(id))
        .filter(
          (c): c is PromoRow['plans'][number] =>
            !!c && (PLAN_CODES as readonly string[]).includes(c),
        ),
      maxRedemptions: r.maxRedemptions,
      redemptions: r.redeemedCount,
      expiresAt: r.validTo?.toISOString() ?? null,
      active: r.isActive,
    }));
  }

  @RequirePermission('plans.manage')
  @StepUp(600)
  @Audit('promo.create', { entityType: 'promo_code' })
  @Post('promoCodes')
  @ApiZodBody(promoUpsertSchema)
  async createPromo(
    @ZodBody(promoUpsertSchema) b: z.infer<typeof promoUpsertSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    if (await this.prisma.promoCode.findUnique({ where: { code: b.code } }))
      throw Errors.conflict('PROMO_EXISTS', 'Bu promo-kod mavjud');
    await this.prisma.promoCode.create({
      data: {
        code: b.code,
        type: 'percent_off',
        percentOffBps: b.discountPercent * 100,
        planIds: await this.planIds(b.plans),
        maxRedemptions: b.maxRedemptions,
        validTo: b.expiresAt ? new Date(b.expiresAt) : null,
        isActive: b.active,
        createdById: user.id,
      },
    });
    return (await this.promoCodes()).find((p) => p.code === b.code);
  }

  @RequirePermission('plans.manage')
  @StepUp(600)
  @Audit('promo.update', { entityType: 'promo_code', entityIdParam: 'code' })
  @Patch('promoCodes/:code')
  @ApiZodBody(promoPatchSchema)
  async updatePromo(
    @Param('code') code: string,
    @ZodBody(promoPatchSchema) b: z.infer<typeof promoPatchSchema>,
  ) {
    const row = await this.prisma.promoCode.findUnique({ where: { code } });
    if (!row) throw Errors.notFound('Promo-kod topilmadi');
    if (
      b.maxRedemptions !== undefined &&
      b.maxRedemptions !== null &&
      b.maxRedemptions < row.redeemedCount
    ) {
      throw Errors.badRequest(
        'PROMO_LIMIT_BELOW_USED',
        "Limit ishlatilganlar sonidan kam bo'lishi mumkin emas",
      );
    }
    await this.prisma.promoCode.update({
      where: { id: row.id },
      data: {
        ...(b.discountPercent !== undefined
          ? { type: 'percent_off', percentOffBps: b.discountPercent * 100 }
          : {}),
        ...(b.plans ? { planIds: await this.planIds(b.plans) } : {}),
        ...(b.maxRedemptions !== undefined ? { maxRedemptions: b.maxRedemptions } : {}),
        ...(b.expiresAt !== undefined
          ? { validTo: b.expiresAt ? new Date(b.expiresAt) : null }
          : {}),
        ...(b.active !== undefined ? { isActive: b.active } : {}),
      },
    });
    return (await this.promoCodes()).find((p) => p.code === code);
  }

  /** Ishlatilgan promo-kod o'chirilmaydi (hisob tarixi) — faqat o'chirib qo'yiladi. */
  @RequirePermission('plans.manage')
  @StepUp(600)
  @Audit('promo.deactivate', { entityType: 'promo_code', entityIdParam: 'code' })
  @Delete('promoCodes/:code')
  @HttpCode(204)
  async deletePromo(@Param('code') code: string) {
    const r = await this.prisma.promoCode.updateMany({
      where: { code },
      data: { isActive: false },
    });
    if (!r.count) throw Errors.notFound('Promo-kod topilmadi');
  }

  private async planIds(codes: string[]): Promise<string[]> {
    if (!codes.length) return [];
    const plans = await this.prisma.plan.findMany({
      where: { code: { in: codes } },
      select: { id: true },
    });
    return plans.map((p) => p.id);
  }

  // ---------------------------------------------------------------- "hamma bepul" (to'rt ko'z)

  /** `all_free_mode` — FOUR_EYES_SETTING_KEYS: so'rov yaratiladi (202), boshqa admin tasdiqlagach qo'llanadi. */
  @RequirePermission('plans.manage', 'settings.manage')
  @StepUp(600)
  @Audit('settings.all_free.request', { entityType: 'setting' })
  @Post('finance/all-free')
  @ApiZodBody(allFreeRequestSchema)
  async allFree(
    @ZodBody(allFreeRequestSchema) b: z.infer<typeof allFreeRequestSchema>,
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    void reply.status(202);
    return {
      key: 'all_free_mode',
      approvalRequired: true as const,
      approvalRequest: await this.approvals.requestSettingChange(
        'all_free_mode',
        b.enabled,
        user.id,
        b.reason,
      ),
    };
  }
}
