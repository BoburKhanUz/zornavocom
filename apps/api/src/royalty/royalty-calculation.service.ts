import { Injectable, Logger } from '@nestjs/common';
import { Prisma, type RoyaltyCalculationRun, type RoyaltyPeriod } from '@prisma/client';
import { Errors } from '../common/errors/app-exception';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import {
  calculateRoyalties,
  computeInputsHash,
  FRAUD_RULES_VERSION,
  resultFingerprint,
  RoyaltyCalcError,
  type PlaySegment,
  type RevenueLine,
  type RoyaltyConfigSnapshot,
  type RoyaltyResult,
  type TrackPlayTotals,
} from './royalty-calc';
import { PlatformShareService } from './platform-share.service';
import { RoyaltyInputsRepository } from './royalty-inputs.repository';
import {
  invalidSplitTracks,
  nextMonth,
  playWindowsFor,
  tashkentMonth,
  tashkentMonthRange,
  type PlayWindow,
} from './royalty-rules';

export const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export interface PreparedInputs {
  month: string;
  config: RoyaltyConfigSnapshot;
  windows: PlayWindow[];
  revenue: RevenueLine[];
  tracks: TrackPlayTotals[];
  segments: PlaySegment[];
  inputsHash: string;
  maxReceivedAt: Date | null;
}

/** 'YYYY-MM-01' (DB `date`) */
export const monthOf = (p: Pick<RoyaltyPeriod, 'periodStart'>) =>
  p.periodStart.toISOString().slice(0, 10);

/**
 * Royalti davrlari va hisob run'lari. Run'ni worker (`royalty` navbati) yoki CLI `execute(runId)` bilan bajaradi.
 * Har run — yangi qator (append-only natijalar); bir xil kirim (inputsHash) va config → bir xil natija.
 */
@Injectable()
export class RoyaltyCalculationService {
  private readonly logger = new Logger(RoyaltyCalculationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly repo: RoyaltyInputsRepository,
    private readonly shares: PlatformShareService,
  ) {}

  /** Davrni ochadi (bor bo'lsa qaytaradi). `month` — 'YYYY-MM'. Kelajak oyi uchun davr ochilmaydi. */
  async ensurePeriod(month: string): Promise<RoyaltyPeriod> {
    if (!MONTH_RE.test(month)) throw Errors.badRequest('VALIDATION_ERROR', 'Oy formati YYYY-MM');
    const first = `${month}-01`;
    if (first > tashkentMonth(new Date()))
      throw Errors.badRequest('PERIOD_IN_FUTURE', "Kelajak oyi uchun davr ochib bo'lmaydi");
    const periodStart = new Date(`${first}T00:00:00Z`);
    const existing = await this.prisma.royaltyPeriod.findUnique({ where: { periodStart } });
    if (existing) return existing;
    try {
      return await this.prisma.royaltyPeriod.create({
        data: { periodStart, periodEnd: new Date(`${nextMonth(first)}T00:00:00Z`) },
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')
        return this.prisma.royaltyPeriod.findUniqueOrThrow({ where: { periodStart } });
      throw e;
    }
  }

  /** `month` — davr oyi ('YYYY-MM-01'): alohida ulushlar shu oyda amal qilganlari bo'yicha. */
  async config(cutoff: Date, month: string): Promise<RoyaltyConfigSnapshot> {
    const holderShares = await this.shares.effective(month);
    return {
      platformShareBps: await this.settings.get('platform_share_bps'),
      ...(holderShares.length ? { holderShares } : {}),
      minPlaySeconds: await this.settings.get('min_play_seconds'),
      fraudRulesVersion: FRAUD_RULES_VERSION,
      splitSource: 'track_rights_splits',
      rounding: 'largest_remainder',
      cutoffAt: cutoff.toISOString(),
    };
  }

  /** Hisob kirimlarini yig'ish va xeshlash (DB'ga yozmaydi). */
  async prepare(period: RoyaltyPeriod, config: RoyaltyConfigSnapshot): Promise<PreparedInputs> {
    const month = monthOf(period);
    const periods = await this.prisma.royaltyPeriod.findMany({
      select: { periodStart: true, closedAt: true },
    });
    const windows = playWindowsFor(
      month,
      periods.map((p) => ({ month: monthOf(p), closedAt: p.closedAt })),
    );
    const cutoff = new Date(config.cutoffAt);
    const minMs = config.minPlaySeconds * 1000;
    const [revenue, totals, segments] = await Promise.all([
      this.repo.revenueLines(period.id),
      this.repo.trackTotals(windows, cutoff, minMs),
      this.repo.segments(windows, cutoff, minMs),
    ]);
    const trackIds = totals.tracks.map((t) => t.trackId);
    const from = new Date(Math.min(...windows.map((w) => w.start.getTime())));
    const to = new Date(Math.max(...windows.map((w) => w.end.getTime())));
    const [holds, splits] = await Promise.all([
      this.repo.holdsFor(trackIds, from, to),
      this.repo.splitsFor(trackIds, from, to),
    ]);
    const inputsHash = computeInputsHash({
      month,
      config,
      revenue,
      holds: holds.map(({ id, trackId, validFrom, validTo }) => ({
        id,
        trackId,
        validFrom,
        validTo,
      })),
      splits,
      maxReceivedAt: totals.maxReceivedAt,
      tracks: totals.tracks,
      segments,
    });
    // Split yig'indisi davr oralig'ida har nuqtada 10000 bo'lishi shart (docs/DB.md).
    const bad = new Set<string>();
    for (const w of windows) for (const t of invalidSplitTracks(splits, w.start, w.end)) bad.add(t);
    if (bad.size)
      throw new RoyaltyCalcError('SPLIT_COVERAGE', "Trek ulushlari yig'indisi 10000 bps emas", {
        trackIds: [...bad].sort(),
      });
    return {
      month,
      config,
      windows,
      revenue,
      tracks: totals.tracks,
      segments,
      inputsHash,
      maxReceivedAt: totals.maxReceivedAt,
    };
  }

  /**
   * Yangi run yaratadi (status `running`) — keyin `execute(runId)` (worker yoki inline).
   * Davr `open`/`calculated` holatida bo'lishi kerak; tasdiqlangan/yopilgan davr qayta hisoblanmaydi.
   */
  async createRun(periodId: string, actorId: string | null): Promise<RoyaltyCalculationRun> {
    return this.prisma.$transaction(async (tx) => {
      // Parallel ikki run yaratishda run_number to'qnashmasin: davr qatorini qulflaymiz.
      const [period] = await tx.$queryRaw<
        Array<{ id: string; status: string; month: string }>
      >`SELECT id, status::text, period_start::text AS month FROM royalty_periods WHERE id = ${periodId}::uuid FOR UPDATE`;
      if (!period) throw Errors.notFound('Davr topilmadi');
      if (!['open', 'calculated', 'calculating'].includes(period.status))
        throw Errors.conflict(
          'PERIOD_LOCKED',
          "Davr tasdiqlangan yoki yopilgan — qayta hisoblab bo'lmaydi",
        );
      const running = await tx.royaltyCalculationRun.count({
        where: { periodId, status: 'running' },
      });
      if (running)
        throw Errors.conflict('RUN_IN_PROGRESS', 'Bu davr uchun hisob allaqachon bajarilmoqda');
      const last = await tx.royaltyCalculationRun.aggregate({
        where: { periodId },
        _max: { runNumber: true },
      });
      const cutoff = new Date();
      const config = await this.config(cutoff, period.month);
      const run = await tx.royaltyCalculationRun.create({
        data: {
          periodId,
          runNumber: (last._max.runNumber ?? 0) + 1,
          status: 'running',
          configSnapshot: config as unknown as Prisma.InputJsonValue,
          inputsHash: '0'.repeat(64),
          createdById: actorId,
        },
      });
      await tx.royaltyPeriod.update({ where: { id: periodId }, data: { status: 'calculating' } });
      return run;
    });
  }

  /** Run'ni bajarish (idempotent: `running` bo'lmasa hech narsa qilmaydi). Worker/CLI shu metodni chaqiradi. */
  async execute(runId: string): Promise<RoyaltyCalculationRun> {
    const run = await this.prisma.royaltyCalculationRun.findUnique({
      where: { id: runId },
      include: { period: true },
    });
    if (!run) throw Errors.notFound('Run topilmadi');
    if (run.status !== 'running') return run;
    const config = run.configSnapshot as unknown as RoyaltyConfigSnapshot;
    try {
      const inputs = await this.prepare(run.period, config);
      const result = calculateRoyalties({
        config,
        revenue: inputs.revenue,
        tracks: inputs.tracks,
        segments: inputs.segments,
      });
      await this.persist(run, inputs, result);
      this.logger.log(
        {
          runId,
          period: inputs.month,
          pool: result.poolMinor.toString(),
          statements: result.statements.length,
        },
        'Royalti run tugadi',
      );
    } catch (err) {
      const msg =
        err instanceof RoyaltyCalcError
          ? `${err.code}: ${err.message} ${err.details ? JSON.stringify(err.details) : ''}`
          : String((err as Error).message ?? err);
      this.logger.error({ err, runId }, 'Royalti run xato');
      await this.prisma.$transaction([
        this.prisma.royaltyCalculationRun.update({
          where: { id: runId },
          data: { status: 'failed', errorMessage: msg.slice(0, 4000), completedAt: new Date() },
        }),
        this.prisma.royaltyPeriod.updateMany({
          where: { id: run.periodId, status: 'calculating' },
          data: { status: (await this.hasCompletedRun(run.periodId)) ? 'calculated' : 'open' },
        }),
      ]);
    }
    return this.prisma.royaltyCalculationRun.findUniqueOrThrow({ where: { id: runId } });
  }

  private async hasCompletedRun(periodId: string): Promise<boolean> {
    return (
      (await this.prisma.royaltyCalculationRun.count({
        where: { periodId, status: 'completed' },
      })) > 0
    );
  }

  private async persist(
    run: RoyaltyCalculationRun,
    inputs: PreparedInputs,
    r: RoyaltyResult,
  ): Promise<void> {
    await this.prisma.$transaction(
      async (tx) => {
        if (r.tracks.length) {
          await tx.royaltyTrackTotal.createMany({
            data: r.tracks.map((t) => ({
              runId: run.id,
              trackId: t.trackId,
              countedPlays: t.counted,
              heldPlays: t.held,
              excludedPlays: t.excluded,
              premiumPlays: t.premium,
              amountMinor: t.amountMinor,
            })),
          });
        }
        for (const st of r.statements) {
          const created = await tx.royaltyStatement.create({
            data: {
              runId: run.id,
              periodId: run.periodId,
              holderType: st.holderType,
              artistId: st.holderType === 'artist' ? st.holderId : null,
              labelId: st.holderType === 'label' ? st.holderId : null,
              countedPlays: st.countedPlays,
              heldPlays: st.heldPlays,
              sharePpm: st.sharePpm,
              platformShareBps: st.platformShareBps,
              amountMinor: st.amountMinor,
              heldAmountMinor: st.heldAmountMinor,
            },
            select: { id: true },
          });
          await tx.royaltyStatementLine.createMany({
            data: st.lines.map((l) => ({
              statementId: created.id,
              trackId: l.trackId,
              splitId: l.splitId,
              countedPlays: l.countedPlays,
              heldPlays: l.heldPlays,
              shareBps: l.shareBps,
              amountMinor: l.amountMinor,
              heldAmountMinor: l.heldAmountMinor,
              premiumPlays: l.premiumPlays,
            })),
          });
        }
        const done = await tx.royaltyCalculationRun.updateMany({
          where: { id: run.id, status: 'running' },
          data: {
            status: 'completed',
            inputsHash: inputs.inputsHash,
            netRevenueMinor: r.netRevenueMinor,
            platformShareMinor: r.platformShareMinor,
            poolMinor: r.poolMinor,
            totalCountedPlays: r.totalCountedPlays,
            totalHeldPlays: r.totalHeldPlays,
            roundingRemainderMinor: r.roundingRemainderMinor,
            completedAt: new Date(),
          },
        });
        if (done.count !== 1) throw new Error("Run holati o'zgargan");
        // Oldingi yakunlangan run'lar eskiradi — faqat oxirgisi tasdiqlanadi.
        await tx.royaltyCalculationRun.updateMany({
          where: { periodId: run.periodId, status: 'completed', id: { not: run.id } },
          data: { status: 'superseded' },
        });
        await tx.royaltyPeriod.update({
          where: { id: run.periodId },
          data: { status: 'calculated' },
        });
      },
      { timeout: 120_000, maxWait: 10_000 },
    );
  }

  /**
   * Qayta hisob (DB'ga yozmasdan): run'ning config snapshot'i bilan kirimlarni qayta yig'adi, xesh va natija
   * barmoq izini saqlangan natija bilan solishtiradi. CLI `verify` va tasdiqdan oldingi eskirish tekshiruvi.
   */
  async verify(runId: string): Promise<{
    runId: string;
    storedHash: string;
    currentHash: string;
    inputsMatch: boolean;
    resultMatch: boolean;
  }> {
    const run = await this.prisma.royaltyCalculationRun.findUnique({
      where: { id: runId },
      include: { period: true },
    });
    if (!run) throw Errors.notFound('Run topilmadi');
    const config = run.configSnapshot as unknown as RoyaltyConfigSnapshot;
    const inputs = await this.prepare(run.period, config);
    const fresh = calculateRoyalties({
      config,
      revenue: inputs.revenue,
      tracks: inputs.tracks,
      segments: inputs.segments,
    });
    const stored = await this.loadResult(runId);
    return {
      runId,
      storedHash: run.inputsHash,
      currentHash: inputs.inputsHash,
      inputsMatch: run.inputsHash === inputs.inputsHash,
      resultMatch: resultFingerprint(normalize(fresh)) === resultFingerprint(stored),
    };
  }

  /** Saqlangan natijani `RoyaltyResult` ko'rinishida (solishtirish uchun). */
  async loadResult(runId: string): Promise<RoyaltyResult> {
    const run = await this.prisma.royaltyCalculationRun.findUniqueOrThrow({ where: { id: runId } });
    const tracks = await this.prisma.royaltyTrackTotal.findMany({
      where: { runId },
      orderBy: { trackId: 'asc' },
    });
    const statements = await this.prisma.royaltyStatement.findMany({
      where: { runId },
      include: { lines: true, ledgerEntries: false },
    });
    return normalize({
      netRevenueMinor: run.netRevenueMinor,
      platformShareMinor: run.platformShareMinor,
      poolMinor: run.poolMinor,
      totalCountedPlays: run.totalCountedPlays,
      totalHeldPlays: run.totalHeldPlays,
      roundingRemainderMinor: run.roundingRemainderMinor,
      tracks: tracks.map((t) => ({
        trackId: t.trackId,
        counted: t.countedPlays,
        held: t.heldPlays,
        excluded: t.excludedPlays,
        premium: t.premiumPlays,
        amountMinor: t.amountMinor,
      })),
      statements: statements.map((s) => ({
        holderType: s.holderType,
        holderId: (s.artistId ?? s.labelId)!,
        countedPlays: s.countedPlays,
        heldPlays: s.heldPlays,
        sharePpm: s.sharePpm,
        platformShareBps:
          s.platformShareBps ??
          (run.configSnapshot as unknown as RoyaltyConfigSnapshot).platformShareBps,
        amountMinor: s.amountMinor,
        heldAmountMinor: s.heldAmountMinor,
        holdAmounts: new Map(),
        lines: s.lines.map((l) => ({
          trackId: l.trackId,
          splitId: l.splitId,
          shareBps: l.shareBps,
          countedPlays: l.countedPlays,
          heldPlays: l.heldPlays,
          premiumPlays: l.premiumPlays,
          amountMinor: l.amountMinor,
          heldAmountMinor: l.heldAmountMinor,
        })),
      })),
    });
  }

  /** Davr oralig'i (UTC) — UI uchun. */
  periodRange(p: RoyaltyPeriod) {
    return tashkentMonthRange(monthOf(p));
  }
}

/** Solishtirish uchun: holdAmounts saqlanmaydi (ledger'da), tartib — kalitlar bo'yicha. */
function normalize(r: RoyaltyResult): RoyaltyResult {
  const key = (s: { holderType: string; holderId: string }) => `${s.holderType}:${s.holderId}`;
  return {
    ...r,
    tracks: [...r.tracks].sort((a, b) => (a.trackId < b.trackId ? -1 : 1)),
    statements: [...r.statements]
      .map((s) => ({
        ...s,
        holdAmounts: new Map<string, bigint>(),
        lines: [...s.lines].sort((a, b) =>
          `${a.trackId}|${a.splitId ?? ''}` < `${b.trackId}|${b.splitId ?? ''}` ? -1 : 1,
        ),
      }))
      .sort((a, b) => (key(a) < key(b) ? -1 : 1)),
  };
}
