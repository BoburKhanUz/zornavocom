import { Inject, Injectable } from '@nestjs/common';
import { JOBS, type ParsedJobPayload } from '@zornavo/shared';
import { PrismaService } from '../../../api/src/prisma/prisma.service';
import { PlatformShareNoticeService } from '../../../api/src/royalty/platform-share-notice.service';
import { PermanentJobError } from '../common/errors';
import type { JobContext, JobHandlers, QueueProcessor } from '../common/job-runner';
import { ROYALTY_ENGINE, RoyaltyEngineMissingError, type RoyaltyEngine } from './royalty-engine';

/** Oy boshi (YYYY-MM-01) → [boshlanish, oxirgi kun]. Bo'sh — o'tgan oy (UTC). */
export function monthPeriod(month?: string): { start: Date; end: Date } {
  const now = new Date();
  const base = month
    ? new Date(`${month.slice(0, 7)}-01T00:00:00Z`)
    : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  if (Number.isNaN(base.getTime())) throw new PermanentJobError('INVALID_MONTH', String(month));
  const start = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), 1));
  const end = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 0));
  return { start, end };
}

/**
 * royalty navbati — vazifa qobig'i: davrni aniqlaydi (yo'q bo'lsa `open` holatda yaratadi), parallel hisoblashga
 * yo'l qo'ymaydi (davrda `running` run bo'lsa — kutadi/qayta urinadi), tasdiqlangan/yopilgan davrni qayta
 * hisoblamaydi va hisobni `ROYALTY_ENGINE` (API servisi) ga topshiradi.
 */
@Injectable()
export class RoyaltyProcessor implements QueueProcessor {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(ROYALTY_ENGINE) private readonly engine: RoyaltyEngine,
    private readonly notices: PlatformShareNoticeService,
  ) {}

  handlers(): JobHandlers {
    return {
      [JOBS.royaltyCalculate]: (d, ctx) => this.calculate(d, ctx),
      [JOBS.royaltyExecuteRun]: (d, ctx) => this.executeRun(d, ctx),
      [JOBS.royaltyShareNotices]: () => this.notices.sendPending(),
    };
  }

  /** Admin yaratgan run (API: POST /admin/royalties/periods/:id/runs) — API servisi bajaradi; run yo'q — qayta urinilmaydi. */
  async executeRun(
    d: ParsedJobPayload<typeof JOBS.royaltyExecuteRun>,
    ctx: JobContext,
  ): Promise<{ runId: string; status: string }> {
    try {
      const res = await this.engine.executeRun(d.runId);
      ctx.log.info({ runId: res.runId, status: res.status }, 'royalti run bajarildi');
      return res;
    } catch (err) {
      if (err instanceof RoyaltyEngineMissingError)
        throw new PermanentJobError('ROYALTY_ENGINE_NOT_INTEGRATED', err.message);
      if ((err as { getStatus?: () => number }).getStatus?.() === 404)
        throw new PermanentJobError('RUN_NOT_FOUND', d.runId);
      throw err;
    }
  }

  async calculate(
    d: ParsedJobPayload<typeof JOBS.royaltyCalculate>,
    ctx: JobContext,
  ): Promise<{ runId: string; status: string } | { skipped: string }> {
    let period = d.periodId
      ? await this.prisma.royaltyPeriod.findUnique({ where: { id: d.periodId } })
      : null;
    if (d.periodId && !period) throw new PermanentJobError('PERIOD_NOT_FOUND', d.periodId);
    if (!period) {
      const { start, end } = monthPeriod(d.month);
      period = await this.prisma.royaltyPeriod.upsert({
        where: { periodStart: start },
        create: { periodStart: start, periodEnd: end },
        update: {},
      });
    }
    if (period.status === 'approved' || period.status === 'closed')
      return { skipped: `period_${period.status}` };
    if (period.status === 'calculated' && !d.rerun) return { skipped: 'already_calculated' };
    const running = await this.prisma.royaltyCalculationRun.findFirst({
      where: { periodId: period.id, status: 'running' },
      select: { id: true, createdAt: true },
    });
    if (running && running.createdAt > new Date(Date.now() - 6 * 3600_000))
      throw new Error(`davr hisoblanmoqda (run ${running.id}) — keyinroq qayta uriniladi`);
    try {
      const res = await this.engine.calculate({
        periodId: period.id,
        periodStart: period.periodStart.toISOString().slice(0, 10),
        periodEnd: period.periodEnd.toISOString().slice(0, 10),
        rerun: Boolean(d.rerun),
        requestedById: d.requestedById,
      });
      ctx.log.info(
        { periodId: period.id, runId: res.runId, status: res.status },
        'royalti hisoblandi',
      );
      return res;
    } catch (err) {
      if (err instanceof RoyaltyEngineMissingError)
        throw new PermanentJobError('ROYALTY_ENGINE_NOT_INTEGRATED', err.message);
      throw err;
    }
  }
}
