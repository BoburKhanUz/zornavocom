import { Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { RoyaltyCalculationRun, RoyaltyPeriod, RoyaltyRevenueInput } from '@prisma/client';
import {
  approvalReasonSchema,
  JOBS,
  createRoyaltyPeriodSchema,
  createRoyaltyRunSchema,
  payoutMarkFailedSchema,
  payoutMarkPaidSchema,
  platformShareQuerySchema,
  platformShareSetSchema,
  royaltyHoldCreateSchema,
  royaltyHoldResolveSchema,
  royaltyRevenueInputCreateSchema,
  type PayoutBatchView,
  type PlatformShareCurrent,
  type PlatformShareView,
  type RoyaltyPeriod as RoyaltyPeriodRow,
  type RoyaltyPeriodDetail,
  type RoyaltyRunDetail,
  type RoyaltyRunSummary,
  type RoyaltyStatementDetail,
} from '@zornavo/shared';
import type { FastifyReply } from 'fastify';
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
import { PrismaService } from '../../prisma/prisma.service';
import { PlatformShareService } from '../../royalty/platform-share.service';
import { RevenueRecognitionService } from '../../royalty/revenue-recognition.service';
import type { RoyaltyConfigSnapshot } from '../../royalty/royalty-calc';
import { monthOf, RoyaltyCalculationService } from '../../royalty/royalty-calculation.service';
import { RoyaltyLedgerService } from '../../royalty/royalty-ledger.service';
import { QueueProducer } from '../../queues/queue-producer.service';

const pageQuery = z.object({
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
const listQuery = z.object({ limit: z.coerce.number().int().min(1).max(120).default(24) });
const holdsQuery = z.object({
  status: z.enum(['open', 'resolved', 'all']).default('all'),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});

const s = (v: bigint) => v.toString();
const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

/**
 * Royalti boshqaruvi (admin). Ruxsatlar: ko'rish — royalty.read; hisoblash va tasdiqqa yuborish — royalty.calculate;
 * tasdiqlash — royalty.approve (umumiy /admin/approval-requests/:id/approve orqali, to'rt ko'z); to'lovlar —
 * payouts.execute (eksport ham to'rt ko'z). Pul o'zgartiruvchi amallar step-up + audit.
 */
@ApiTags('admin-royalties')
@ApiBearerAuth()
@Controller('admin')
export class AdminRoyaltiesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly calc: RoyaltyCalculationService,
    private readonly ledger: RoyaltyLedgerService,
    private readonly revenue: RevenueRecognitionService,
    private readonly queues: QueueProducer,
    private readonly shares: PlatformShareService,
  ) {}

  // ---------------------------------------------------------------- alohida platforma ulushi

  @RequirePermission('royalty.read')
  @Get('royalties/platform-shares/current')
  currentShares(): Promise<PlatformShareCurrent> {
    return this.shares.current();
  }

  @RequirePermission('royalty.read')
  @Get('royalties/platform-shares')
  @ApiZodQuery(platformShareQuerySchema)
  holderShare(
    @ZodQuery(platformShareQuerySchema) q: z.infer<typeof platformShareQuerySchema>,
  ): Promise<PlatformShareView> {
    return this.shares.view(q.holderType, q.holderId);
  }

  @RequirePermission('royalty.approve')
  @StepUp(600)
  @Audit('royalty.platform_share.set', { entityType: 'platform_share' })
  @Post('royalties/platform-shares')
  @HttpCode(200)
  @ApiZodBody(platformShareSetSchema)
  setHolderShare(
    @ZodBody(platformShareSetSchema) body: z.infer<typeof platformShareSetSchema>,
    @CurrentUser() user: AuthUser,
  ): Promise<PlatformShareView> {
    return this.shares.set(body, user.id);
  }

  // ---------------------------------------------------------------- ro'yxatlar (admin UI resurslari)

  /** `useResource('royalties')` — `royaltyPeriodSchema` ko'rinishi (oxirgi davrlar, yangisi birinchi). */
  @RequirePermission('royalty.read')
  @Get('royalties')
  @ApiZodQuery(listQuery)
  async listPeriods(
    @ZodQuery(listQuery) q: z.infer<typeof listQuery>,
  ): Promise<RoyaltyPeriodRow[]> {
    const periods = await this.prisma.royaltyPeriod.findMany({
      orderBy: { periodStart: 'desc' },
      take: q.limit,
      include: {
        runs: { orderBy: { runNumber: 'desc' }, take: 1, include: { trackTotals: false } },
      },
    });
    const runIds = periods
      .map((p) => p.approvedRunId ?? p.runs[0]?.id)
      .filter((x): x is string => !!x);
    const excluded = runIds.length
      ? await this.prisma.royaltyTrackTotal.groupBy({
          by: ['runId'],
          where: { runId: { in: runIds } },
          _sum: { excludedPlays: true },
        })
      : [];
    const exMap = new Map(excluded.map((e) => [e.runId, e._sum.excludedPlays ?? 0n]));
    const runs = runIds.length
      ? await this.prisma.royaltyCalculationRun.findMany({ where: { id: { in: runIds } } })
      : [];
    const runMap = new Map(runs.map((r) => [r.id, r]));
    return periods.map((p) => {
      const run = runMap.get(p.approvedRunId ?? p.runs[0]?.id ?? '');
      const cfg = run?.configSnapshot as RoyaltyConfigSnapshot | undefined;
      return {
        id: p.id,
        period: monthOf(p).slice(0, 7),
        grossUzs: run ? Number(run.netRevenueMinor) / 100 : 0,
        platformSharePercent: cfg ? cfg.platformShareBps / 100 : 0,
        poolUzs: run ? Number(run.poolMinor) / 100 : 0,
        countedStreams: run ? Number(run.totalCountedPlays + run.totalHeldPlays) : 0,
        excludedStreams: run ? Number(exMap.get(run.id) ?? 0n) : 0,
        status: p.status,
        preparedBy: run?.createdById ?? null,
        approvedBy: p.approvedById,
      };
    });
  }

  /** `useResource('payees')` — oxirgi tasdiqlangan (yoki yakunlangan) run'ning eng katta 20 egasi. */
  @RequirePermission('royalty.read')
  @Get('payees')
  async payees() {
    const run =
      (await this.prisma.royaltyCalculationRun.findFirst({
        where: { status: 'approved' },
        orderBy: [{ period: { periodStart: 'desc' } }, { runNumber: 'desc' }],
      })) ??
      (await this.prisma.royaltyCalculationRun.findFirst({
        where: { status: 'completed' },
        orderBy: { createdAt: 'desc' },
      }));
    if (!run) return [];
    const sts = await this.prisma.royaltyStatement.findMany({
      where: { runId: run.id },
      orderBy: [{ amountMinor: 'desc' }, { countedPlays: 'desc' }],
      take: 20,
      include: { artist: { select: { name: true } }, label: { select: { name: true } } },
    });
    return sts.map((st) => ({
      name: st.artist?.name ?? st.label?.name ?? '—',
      streams: Number(st.countedPlays + st.heldPlays),
      amountUzs: Number(st.amountMinor + st.heldAmountMinor) / 100,
      share: st.sharePpm / 1_000_000,
    }));
  }

  // ---------------------------------------------------------------- davrlar

  @RequirePermission('royalty.calculate')
  @Audit('royalty.period.open', { entityType: 'royalty_period' })
  @Post('royalties/periods')
  @ApiZodBody(createRoyaltyPeriodSchema)
  async openPeriod(
    @ZodBody(createRoyaltyPeriodSchema) body: z.infer<typeof createRoyaltyPeriodSchema>,
  ): Promise<RoyaltyPeriodDetail> {
    const p = await this.calc.ensurePeriod(body.month);
    return this.periodDetail(p.id);
  }

  @RequirePermission('royalty.read')
  @Get('royalties/periods/:id')
  periodDetailRoute(@Param('id', new ParseUUIDPipe()) id: string): Promise<RoyaltyPeriodDetail> {
    return this.periodDetail(id);
  }

  @RequirePermission('royalty.calculate')
  @StepUp(600)
  @Audit('royalty.revenue.add', { entityType: 'royalty_period', entityIdParam: 'id' })
  @Post('royalties/periods/:id/revenue-inputs')
  @ApiZodBody(royaltyRevenueInputCreateSchema)
  async addRevenue(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(royaltyRevenueInputCreateSchema) b: z.infer<typeof royaltyRevenueInputCreateSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    const row = await this.revenue.addManualInput(
      id,
      {
        source: b.source,
        description: b.description,
        grossMinor: BigInt(b.grossMinor),
        feesMinor: BigInt(b.feesMinor),
        taxesMinor: BigInt(b.taxesMinor),
        originalCurrency: b.originalCurrency,
        originalAmountMinor: b.originalAmountMinor ? BigInt(b.originalAmountMinor) : null,
        fxRate: b.fxRate,
      },
      user.id,
    );
    return revenueView(row);
  }

  /** Obuna/reklama to'lovlaridan tan olingan daromadni davr kirimiga yig'ish (yillik tarif oylarga bo'lingan). */
  @RequirePermission('royalty.calculate')
  @Audit('royalty.revenue.sync', { entityType: 'royalty_period', entityIdParam: 'id' })
  @Post('royalties/periods/:id/sync-revenue')
  @HttpCode(200)
  syncRevenue(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() user: AuthUser) {
    return this.revenue.syncPeriod(id, user.id);
  }

  /** Yangi hisob run'i: standart — `royalty` navbatiga (worker), `inline: true` — darhol (kichik hajm). */
  @RequirePermission('royalty.calculate')
  @Audit('royalty.run.create', { entityType: 'royalty_period', entityIdParam: 'id' })
  @Post('royalties/periods/:id/runs')
  @ApiZodBody(createRoyaltyRunSchema)
  async createRun(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(createRoyaltyRunSchema) body: z.infer<typeof createRoyaltyRunSchema>,
    @CurrentUser() user: AuthUser,
  ): Promise<RoyaltyRunSummary> {
    const run = await this.calc.createRun(id, user.id);
    if (body.inline) {
      await this.calc.execute(run.id);
    } else {
      try {
        // Worker: `royalty` navbati, JOBS.royaltyExecuteRun → RoyaltyCalculationService.execute(runId)
        await this.queues.add(JOBS.royaltyExecuteRun, { runId: run.id });
      } catch {
        // Navbat ishlamasa run osilib qolmasin: darhol bajaramiz.
        await this.calc.execute(run.id);
      }
    }
    return this.runSummary(
      await this.prisma.royaltyCalculationRun.findUniqueOrThrow({ where: { id: run.id } }),
    );
  }

  @RequirePermission('royalty.approve')
  @StepUp(600)
  @Audit('royalty.period.close', { entityType: 'royalty_period', entityIdParam: 'id' })
  @Post('royalties/periods/:id/close')
  @HttpCode(200)
  async closePeriod(@Param('id', new ParseUUIDPipe()) id: string): Promise<RoyaltyPeriodDetail> {
    await this.ledger.closePeriod(id);
    return this.periodDetail(id);
  }

  // ---------------------------------------------------------------- run'lar va hisobotlar

  @RequirePermission('royalty.read')
  @Get('royalties/runs/:id')
  @ApiZodQuery(pageQuery)
  async runDetail(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodQuery(pageQuery) q: z.infer<typeof pageQuery>,
  ): Promise<RoyaltyRunDetail> {
    const run = await this.prisma.royaltyCalculationRun.findUnique({
      where: { id },
      include: { period: true },
    });
    if (!run) throw Errors.notFound('Run topilmadi');
    const statements = await this.prisma.royaltyStatement.findMany({
      where: { runId: id, ...(q.cursor ? { id: { gt: q.cursor } } : {}) },
      orderBy: { id: 'asc' },
      take: q.limit + 1,
      include: { artist: { select: { name: true } }, label: { select: { name: true } } },
    });
    const more = statements.length > q.limit;
    const page = statements.slice(0, q.limit);
    const tracks = await this.prisma.royaltyTrackTotal.findMany({
      where: { runId: id },
      orderBy: [{ amountMinor: 'desc' }, { trackId: 'asc' }],
      take: 50,
      include: { track: { select: { title: true } } },
    });
    return {
      ...(await this.runSummary(run)),
      month: monthOf(run.period).slice(0, 7),
      statements: page.map((st) => ({
        id: st.id,
        runId: st.runId,
        holderType: st.holderType,
        holderId: (st.artistId ?? st.labelId)!,
        holderName: st.artist?.name ?? st.label?.name ?? '—',
        countedPlays: Number(st.countedPlays),
        heldPlays: Number(st.heldPlays),
        sharePpm: st.sharePpm,
        platformShareBps: appliedShare(st, run.configSnapshot),
        amountMinor: s(st.amountMinor),
        heldAmountMinor: s(st.heldAmountMinor),
        status: st.status,
      })),
      tracks: tracks.map((t) => ({
        trackId: t.trackId,
        trackTitle: t.track.title,
        countedPlays: Number(t.countedPlays),
        heldPlays: Number(t.heldPlays),
        excludedPlays: Number(t.excludedPlays),
        premiumPlays: Number(t.premiumPlays),
        amountMinor: s(t.amountMinor),
      })),
      nextCursor: more ? page[page.length - 1].id : null,
    };
  }

  @RequirePermission('royalty.read')
  @Get('royalties/statements/:id')
  async statement(@Param('id', new ParseUUIDPipe()) id: string): Promise<RoyaltyStatementDetail> {
    const st = await this.prisma.royaltyStatement.findUnique({
      where: { id },
      include: {
        run: { select: { configSnapshot: true } },
        artist: { select: { name: true } },
        label: { select: { name: true } },
        lines: {
          include: { track: { select: { title: true } } },
          orderBy: [{ amountMinor: 'desc' }, { id: 'asc' }],
        },
      },
    });
    if (!st) throw Errors.notFound('Hisobot topilmadi');
    return {
      id: st.id,
      runId: st.runId,
      holderType: st.holderType,
      holderId: (st.artistId ?? st.labelId)!,
      holderName: st.artist?.name ?? st.label?.name ?? '—',
      countedPlays: Number(st.countedPlays),
      heldPlays: Number(st.heldPlays),
      sharePpm: st.sharePpm,
      platformShareBps: appliedShare(st, st.run.configSnapshot),
      amountMinor: s(st.amountMinor),
      heldAmountMinor: s(st.heldAmountMinor),
      status: st.status,
      lines: st.lines.map((l) => ({
        trackId: l.trackId,
        trackTitle: l.track.title,
        splitId: l.splitId,
        shareBps: l.shareBps,
        countedPlays: Number(l.countedPlays),
        heldPlays: Number(l.heldPlays),
        premiumPlays: Number(l.premiumPlays),
        amountMinor: s(l.amountMinor),
        heldAmountMinor: s(l.heldAmountMinor),
      })),
    };
  }

  /** Determinizm tekshiruvi: saqlangan run'ni joriy kirimlar bilan qayta hisoblab solishtiradi (yozmaydi). */
  @RequirePermission('royalty.calculate')
  @Post('royalties/runs/:id/verify')
  @HttpCode(200)
  verify(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.calc.verify(id);
  }

  /** To'rt ko'z: tasdiq so'rovi (`royalties.approve`); tasdiqlovchi — boshqa admin, royalty.approve bilan. */
  @RequirePermission('royalty.calculate')
  @StepUp(600)
  @Audit('royalty.run.request_approval', { entityType: 'royalty_run', entityIdParam: 'id' })
  @Post('royalties/runs/:id/request-approval')
  @ApiZodBody(approvalReasonSchema)
  requestApproval(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(approvalReasonSchema) b: z.infer<typeof approvalReasonSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.ledger.requestRunApproval(id, user.id, b.reason);
  }

  // ---------------------------------------------------------------- hold'lar

  @RequirePermission('royalty.read')
  @Get('royalties/holds')
  @ApiZodQuery(holdsQuery)
  async holds(@ZodQuery(holdsQuery) q: z.infer<typeof holdsQuery>) {
    const rows = await this.prisma.royaltyHold.findMany({
      where:
        q.status === 'open'
          ? { resolution: null }
          : q.status === 'resolved'
            ? { resolution: { not: null } }
            : {},
      orderBy: { createdAt: 'desc' },
      take: q.limit,
      include: { track: { select: { title: true } } },
    });
    const sums = rows.length
      ? await this.prisma.ledgerEntry.groupBy({
          by: ['royaltyHoldId'],
          where: { royaltyHoldId: { in: rows.map((r) => r.id) }, type: 'royalty_hold' },
          _sum: { amountMinor: true },
        })
      : [];
    const sumMap = new Map(sums.map((x) => [x.royaltyHoldId, x._sum.amountMinor ?? 0n]));
    return rows.map((h) => ({
      id: h.id,
      trackId: h.trackId,
      trackTitle: h.track.title,
      validFrom: h.validFrom.toISOString(),
      validTo: iso(h.validTo),
      reason: h.reason,
      claimId: h.claimId,
      resolution: (h.resolution as 'released' | 'forfeited' | null) ?? null,
      resolvedAt: iso(h.resolvedAt),
      heldMinor: s(sumMap.get(h.id) ?? 0n),
      createdAt: h.createdAt.toISOString(),
    }));
  }

  @RequirePermission('royalty.approve')
  @StepUp(600)
  @Audit('royalty.hold.create', { entityType: 'royalty_hold' })
  @Post('royalties/holds')
  @ApiZodBody(royaltyHoldCreateSchema)
  async createHold(
    @ZodBody(royaltyHoldCreateSchema) b: z.infer<typeof royaltyHoldCreateSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    const h = await this.ledger.createHold(
      {
        trackId: b.trackId,
        validFrom: new Date(b.validFrom),
        validTo: b.validTo ? new Date(b.validTo) : null,
        reason: b.reason,
        claimId: b.claimId ?? null,
      },
      user.id,
    );
    return { id: h.id };
  }

  @RequirePermission('royalty.approve')
  @StepUp(600)
  @Audit('royalty.hold.resolve', { entityType: 'royalty_hold', entityIdParam: 'id' })
  @Post('royalties/holds/:id/resolve')
  @HttpCode(200)
  @ApiZodBody(royaltyHoldResolveSchema)
  async resolveHold(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(royaltyHoldResolveSchema) b: z.infer<typeof royaltyHoldResolveSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    const r = await this.ledger.resolveHold(id, b.resolution, user.id);
    return { id: r.hold.id, resolution: r.hold.resolution, entries: r.entries };
  }

  // ---------------------------------------------------------------- balanslar va to'lovlar

  @RequirePermission('royalty.read')
  @Get('royalties/balances')
  async balances() {
    const rows = await this.ledger.balances({ limit: 500 });
    return rows.map((b) => ({
      ...b,
      availableMinor: s(b.availableMinor),
      heldMinor: s(b.heldMinor),
      inFlightMinor: s(b.inFlightMinor),
    }));
  }

  @RequirePermission('payouts.execute')
  @StepUp(600)
  @Audit('payouts.export.request', { entityType: 'payout_batch' })
  @Post('royalties/payouts/request-export')
  @ApiZodBody(approvalReasonSchema)
  requestExport(
    @ZodBody(approvalReasonSchema) b: z.infer<typeof approvalReasonSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.ledger.requestPayoutExport(user.id, b.reason);
  }

  @RequirePermission('payouts.execute')
  @Get('royalties/payout-batches')
  async batches() {
    const rows = await this.prisma.approvalRequest.findMany({
      where: { actionType: 'payouts.export' },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return rows.map((r) => ({
      approvalId: r.id,
      status: r.status,
      requestedBy: r.requestedById,
      requestedAt: r.createdAt.toISOString(),
      payoutCount: ((r.payload as { payoutIds?: unknown[] }).payoutIds ?? []).length,
    }));
  }

  @RequirePermission('payouts.execute')
  @Get('royalties/payout-batches/:id')
  async batch(@Param('id', new ParseUUIDPipe()) id: string): Promise<PayoutBatchView> {
    const { approval, payouts } = await this.ledger.batch(id);
    return {
      approvalId: approval.id,
      status: approval.status,
      requestedBy: approval.requestedById,
      requestedAt: approval.createdAt.toISOString(),
      payouts: payouts.map((p) => ({
        id: p.id,
        holderType: p.holderType,
        holderName: p.artist?.name ?? p.label?.name ?? '—',
        accountMask: p.payoutAccount.displayMask,
        amountMinor: s(p.amountMinor),
        status: p.status,
        paidAt: iso(p.paidAt),
        externalRef: p.externalRef,
      })),
      skipped: ((approval.payload as { skipped?: PayoutBatchView['skipped'] }).skipped ?? []).slice(
        0,
        1000,
      ),
    };
  }

  /** Bank fayli (to'liq rekvizitlar bilan) — step-up + payouts.execute; har yuklash audit'ga yoziladi. */
  @RequirePermission('payouts.execute')
  @StepUp(300)
  @Audit('payouts.export.download', { entityType: 'payout_batch', entityIdParam: 'id' })
  @Get('royalties/payout-batches/:id/csv')
  @Header('Cache-Control', 'no-store')
  async batchCsv(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const csv = await this.ledger.batchCsv(id);
    void reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="zornavo-payouts-${id}.csv"`);
    return csv;
  }

  @RequirePermission('payouts.execute')
  @StepUp(600)
  @Audit('payouts.mark_paid', { entityType: 'payout_batch', entityIdParam: 'id' })
  @Post('royalties/payout-batches/:id/mark-paid')
  @HttpCode(200)
  @ApiZodBody(payoutMarkPaidSchema)
  markPaid(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(payoutMarkPaidSchema) b: z.infer<typeof payoutMarkPaidSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.ledger.markPaid(id, b, user.id);
  }

  @RequirePermission('payouts.execute')
  @StepUp(600)
  @Audit('payouts.mark_failed', { entityType: 'payout_batch', entityIdParam: 'id' })
  @Post('royalties/payout-batches/:id/mark-failed')
  @HttpCode(200)
  @ApiZodBody(payoutMarkFailedSchema)
  markFailed(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(payoutMarkFailedSchema) b: z.infer<typeof payoutMarkFailedSchema>,
  ) {
    return this.ledger.markFailed(id, b);
  }

  // ---------------------------------------------------------------- yordamchilar

  private async periodDetail(id: string): Promise<RoyaltyPeriodDetail> {
    const p = await this.prisma.royaltyPeriod.findUnique({
      where: { id },
      include: {
        revenueInputs: { orderBy: { createdAt: 'asc' } },
        runs: { orderBy: { runNumber: 'desc' }, take: 20 },
      },
    });
    if (!p) throw Errors.notFound('Davr topilmadi');
    const pending = await this.prisma.approvalRequest.findFirst({
      where: {
        actionType: 'royalties.approve',
        status: 'pending',
        entityId: { in: p.runs.map((r) => r.id) },
      },
      select: { id: true },
    });
    const range = this.calc.periodRange(p as RoyaltyPeriod);
    return {
      id: p.id,
      month: monthOf(p).slice(0, 7),
      status: p.status,
      approvedRunId: p.approvedRunId,
      approvedById: p.approvedById,
      approvedAt: iso(p.approvedAt),
      closedAt: iso(p.closedAt),
      rangeStart: range.start.toISOString(),
      rangeEnd: range.end.toISOString(),
      revenueInputs: p.revenueInputs.map(revenueView),
      runs: await Promise.all(p.runs.map((r) => this.runSummary(r))),
      pendingApprovalId: pending?.id ?? null,
    };
  }

  private async runSummary(r: RoyaltyCalculationRun): Promise<RoyaltyRunSummary> {
    const cfg = r.configSnapshot as unknown as RoyaltyConfigSnapshot;
    return {
      id: r.id,
      periodId: r.periodId,
      runNumber: r.runNumber,
      status: r.status,
      inputsHash: r.inputsHash,
      config: {
        platformShareBps: cfg.platformShareBps,
        minPlaySeconds: cfg.minPlaySeconds,
        fraudRulesVersion: cfg.fraudRulesVersion,
        cutoffAt: cfg.cutoffAt,
      },
      netRevenueMinor: s(r.netRevenueMinor),
      platformShareMinor: s(r.platformShareMinor),
      poolMinor: s(r.poolMinor),
      totalCountedPlays: Number(r.totalCountedPlays),
      totalHeldPlays: Number(r.totalHeldPlays),
      roundingRemainderMinor: s(r.roundingRemainderMinor),
      statementCount: await this.prisma.royaltyStatement.count({ where: { runId: r.id } }),
      errorMessage: r.errorMessage,
      createdById: r.createdById,
      createdAt: r.createdAt.toISOString(),
      completedAt: iso(r.completedAt),
    };
  }
}

/** Eski hisobotlarda ustun bo'sh — o'sha run'ning standart ulushi. */
function appliedShare(st: { platformShareBps: number | null }, config: unknown): number {
  return st.platformShareBps ?? (config as RoyaltyConfigSnapshot).platformShareBps;
}

function revenueView(r: RoyaltyRevenueInput) {
  return {
    id: r.id,
    source: r.source,
    description: r.description,
    grossMinor: s(r.grossMinor),
    feesMinor: s(r.feesMinor),
    taxesMinor: s(r.taxesMinor),
    originalCurrency: r.originalCurrency,
    originalAmountMinor: r.originalAmountMinor === null ? null : s(r.originalAmountMinor),
    fxRate: r.fxRate.toString(),
    createdAt: r.createdAt.toISOString(),
  };
}
