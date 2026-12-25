import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import {
  Prisma,
  type ApprovalRequest,
  type LedgerEntryType,
  type RightsHolderType,
} from '@prisma/client';
import { z } from 'zod';
import { ApprovalService } from '../admin/approval.service';
import { Errors } from '../common/errors/app-exception';
import { FieldEncryptionService } from '../common/security/field-encryption.service';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { calculateRoyalties, type RoyaltyConfigSnapshot } from './royalty-calc';
import { monthOf, RoyaltyCalculationService } from './royalty-calculation.service';

/** Mavjud balansga kiradigan ledger turlari (docs/DB.md, LedgerEntry izohi). */
export const AVAILABLE_TYPES: LedgerEntryType[] = [
  'royalty',
  'royalty_release',
  'payout_hold',
  'payout_hold_reversal',
  'payout',
  'payout_reversal',
  'adjustment',
  'fee',
  'tax_withholding',
];

export interface HolderBalance {
  holderType: RightsHolderType;
  holderId: string;
  holderName: string;
  availableMinor: bigint;
  heldMinor: bigint;
  /** Eksport qilingan, hali to'lanmagan (processing) to'lovlar. */
  inFlightMinor: bigint;
}

export const PAYOUT_EXPORT_ENTITY = 'royalty-payouts';

const royaltyApprovePayload = z.object({
  periodId: z.string().uuid(),
  month: z.string(),
  runNumber: z.number().int(),
  poolMinor: z.string(),
  inputsHash: z.string(),
});
const payoutExportPayload = z.object({ note: z.string().max(1000).nullable() });

/** SEC2-N11: hold qatorlarini deterministik (id) tartibda `FOR UPDATE` qulflash (deadlock'siz). */
export async function lockHolds(
  tx: Pick<Prisma.TransactionClient, '$queryRaw'>,
  holdIds: string[],
): Promise<void> {
  if (!holdIds.length) return;
  await tx.$queryRaw`SELECT id FROM royalty_holds WHERE id = ANY(${holdIds}::uuid[]) ORDER BY id FOR UPDATE`;
}

/**
 * Boshqa oqimlar (takedown: restore/uphold) `resolution`ni o'rnatgan hold'lar uchun escrow qoldig'ini yozadi.
 * Chaqiruvchi tranzaksiyasi ichida, hold'lar `lockHolds` bilan qulflangandan keyin chaqiriladi.
 */
export async function settleResolvedHolds(
  tx: Prisma.TransactionClient,
  holdIds: string[],
  actorId: string,
): Promise<number> {
  if (!holdIds.length) return 0;
  const holds = await tx.royaltyHold.findMany({
    where: { id: { in: holdIds }, resolution: { not: null } },
    select: { id: true, resolution: true },
  });
  let total = 0;
  for (const h of holds) {
    const rows = await tx.$queryRaw<
      Array<{
        holder_type: RightsHolderType;
        artist_id: string | null;
        label_id: string | null;
        held: bigint;
        settled: bigint;
      }>
    >`
      SELECT holder_type, artist_id, label_id,
        COALESCE(sum(amount_minor) FILTER (WHERE type = 'royalty_hold'), 0)::bigint AS held,
        COALESCE(sum(abs(amount_minor)) FILTER (WHERE type IN ('royalty_release', 'royalty_hold_forfeit')), 0)::bigint AS settled
      FROM ledger_entries WHERE royalty_hold_id = ${h.id}::uuid
      GROUP BY holder_type, artist_id, label_id`;
    const released = h.resolution === 'released';
    const entries: Prisma.LedgerEntryCreateManyInput[] = [];
    for (const row of rows) {
      const left = BigInt(row.held) - BigInt(row.settled);
      if (left <= 0n) continue;
      entries.push({
        holderType: row.holder_type,
        artistId: row.artist_id,
        labelId: row.label_id,
        type: released ? 'royalty_release' : 'royalty_hold_forfeit',
        amountMinor: released ? left : -left,
        royaltyHoldId: h.id,
        createdById: actorId,
        note: `Hold ${h.resolution}`,
      });
    }
    if (entries.length) await tx.ledgerEntry.createMany({ data: entries });
    total += entries.length;
  }
  return total;
}

/**
 * Tasdiq (to'rt ko'z) → ledger, hold'lar, to'lov eksporti va "to'landi" belgilash.
 * Ledger append-only: xato faqat teskari yozuv (`adjustment`) bilan tuzatiladi. Idempotentlik — DB unikal
 * indekslari (`(statement_id) WHERE type='royalty'`, `(statement_id, royalty_hold_id) WHERE type='royalty_hold'`,
 * `(payout_id, type)`) + holat o'tishlari `updateMany(where status=...)` bilan atomar.
 */
@Injectable()
export class RoyaltyLedgerService implements OnModuleInit {
  private readonly logger = new Logger(RoyaltyLedgerService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly approvals: ApprovalService,
    private readonly calc: RoyaltyCalculationService,
    private readonly settings: SettingsService,
    private readonly crypto: FieldEncryptionService,
  ) {}

  onModuleInit(): void {
    // Yagona to'rt ko'z registri: so'rov faqat maxsus endpoint'lar orqali (POST /admin/royalties/runs/:id/request-approval,
    // POST /admin/payouts/export) — ular biznes holatini tekshiradi; umumiy POST /admin/approval-requests rad etadi.
    this.approvals.register('royalties.approve', {
      requestPermission: 'royalty.calculate',
      approvePermission: 'royalty.approve',
      payload: royaltyApprovePayload,
      internalOnly: true,
      summary: (r) => {
        const p = r.payload as { month?: string; poolMinor?: string; runNumber?: number };
        return `Royalti ${p.month?.slice(0, 7) ?? ''} — run #${p.runNumber ?? '?'}, hovuz ${p.poolMinor ?? '0'} tiyin`;
      },
      execute: async (row, approverId) => ({ auditMeta: await this.postRun(row, approverId) }),
    });
    this.approvals.register('payouts.export', {
      requestPermission: 'payouts.execute',
      approvePermission: 'payouts.execute',
      payload: payoutExportPayload,
      internalOnly: true,
      summary: (r) =>
        `To'lovlar eksporti: ${(r.payload as { note?: string | null }).note ?? 'royalti balanslari'}`,
      execute: async (row, approverId) => ({
        auditMeta: await this.createPayoutBatch(row, approverId),
      }),
    });
  }

  // ------------------------------------------------------------ tasdiq

  async requestRunApproval(runId: string, actorId: string, reason?: string) {
    const run = await this.prisma.royaltyCalculationRun.findUnique({
      where: { id: runId },
      include: { period: true },
    });
    if (!run) throw Errors.notFound('Run topilmadi');
    if (run.status !== 'completed')
      throw Errors.conflict(
        'RUN_NOT_COMPLETED',
        'Faqat yakunlangan (oxirgi) run tasdiqqa yuboriladi',
      );
    if (run.period.status !== 'calculated')
      throw Errors.conflict('PERIOD_LOCKED', 'Davr holati tasdiqqa mos emas');
    return this.approvals.create('royalties.approve', actorId, {
      entityType: 'royalty_run',
      entityId: run.id,
      reason,
      payload: {
        periodId: run.periodId,
        month: monthOf(run.period),
        runNumber: run.runNumber,
        poolMinor: run.poolMinor.toString(),
        inputsHash: run.inputsHash,
      },
    });
  }

  /**
   * To'rt ko'z ijrochisi: run kirimlari o'zgarmaganini tekshiradi (aks holda RUN_STALE — qayta hisoblash kerak),
   * statement'larni yakunlaydi va ledger'ga yozadi. Hold bo'yicha escrow summasi qayta hisobdan (deterministik)
   * olinadi; hold allaqachon hal qilingan bo'lsa release/forfeit darhol yoziladi.
   */
  async postRun(
    row: ApprovalRequest,
    approverId: string,
  ): Promise<{ statements: number; entries: number }> {
    const runId = row.entityId ?? '';
    const run = await this.prisma.royaltyCalculationRun.findUnique({
      where: { id: runId },
      include: { period: true },
    });
    if (!run) throw new Error('Run topilmadi');
    if (run.status !== 'completed') throw new Error(`Run holati: ${run.status}`);
    const config = run.configSnapshot as unknown as RoyaltyConfigSnapshot;
    const inputs = await this.calc.prepare(run.period, config);
    if (inputs.inputsHash !== run.inputsHash)
      throw new Error("RUN_STALE: kirimlar run'dan keyin o'zgargan — qayta hisoblang");
    const fresh = calculateRoyalties({
      config,
      revenue: inputs.revenue,
      tracks: inputs.tracks,
      segments: inputs.segments,
    });
    const holdAmounts = new Map(
      fresh.statements.map((s) => [`${s.holderType}:${s.holderId}`, s.holdAmounts]),
    );

    return this.prisma.$transaction(
      async (tx) => {
        const moved = await tx.royaltyCalculationRun.updateMany({
          where: { id: run.id, status: 'completed' },
          data: { status: 'approved' },
        });
        if (moved.count !== 1) throw new Error('Run allaqachon tasdiqlangan yoki eskirgan');
        const periodMoved = await tx.royaltyPeriod.updateMany({
          where: { id: run.periodId, status: 'calculated', approvedRunId: null },
          data: {
            status: 'approved',
            approvedRunId: run.id,
            approvedById: approverId,
            approvedAt: new Date(),
          },
        });
        if (periodMoved.count !== 1) throw new Error('Davr holati tasdiqqa mos emas');
        const statements = await tx.royaltyStatement.findMany({ where: { runId: run.id } });
        await tx.royaltyStatement.updateMany({
          where: { runId: run.id },
          data: { status: 'final', finalizedAt: new Date() },
        });
        const holdIds = [...new Set([...holdAmounts.values()].flatMap((m) => [...m.keys()]))];
        // SEC2-N11: hold qatorlari FOR UPDATE (id tartibida) — parallel `resolveHold` bilan ketma-ketlik kafolati:
        // yoki resolveHold avval commit qiladi va biz `resolution`ni ko'ramiz (release/forfeit shu yerda yoziladi),
        // yoki u bizning commit'imizni kutadi va escrow yozuvlarimizni ko'rib qoldiqni hal qiladi.
        await lockHolds(tx, holdIds);
        const holds = new Map(
          (await tx.royaltyHold.findMany({ where: { id: { in: holdIds } } })).map((h) => [h.id, h]),
        );
        const entries: Prisma.LedgerEntryCreateManyInput[] = [];
        const month = monthOf(run.period).slice(0, 7);
        for (const st of statements) {
          const holder = {
            holderType: st.holderType,
            artistId: st.artistId,
            labelId: st.labelId,
            createdById: approverId,
            statementId: st.id,
          };
          if (st.amountMinor > 0n)
            entries.push({
              ...holder,
              type: 'royalty',
              amountMinor: st.amountMinor,
              note: `Royalti ${month}`,
            });
          const byHold =
            holdAmounts.get(`${st.holderType}:${st.artistId ?? st.labelId}`) ??
            new Map<string, bigint>();
          for (const [holdId, amt] of [...byHold.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
            if (amt <= 0n) continue;
            entries.push({
              ...holder,
              type: 'royalty_hold',
              amountMinor: amt,
              royaltyHoldId: holdId,
              note: `Escrow ${month}`,
            });
            const h = holds.get(holdId);
            if (h?.resolution === 'released')
              entries.push({
                ...holder,
                statementId: null,
                type: 'royalty_release',
                amountMinor: amt,
                royaltyHoldId: holdId,
                note: `Hold hal qilingan (${month})`,
              });
            if (h?.resolution === 'forfeited')
              entries.push({
                ...holder,
                statementId: null,
                type: 'royalty_hold_forfeit',
                amountMinor: -amt,
                royaltyHoldId: holdId,
                note: `Hold musodara (${month})`,
              });
          }
        }
        const created = entries.length
          ? await tx.ledgerEntry.createMany({ data: entries, skipDuplicates: true })
          : { count: 0 };
        return { statements: statements.length, entries: created.count };
      },
      { timeout: 120_000, maxWait: 10_000 },
    );
  }

  /** Tasdiqlangan davrni yopish: keyin kelgan hodisalar keyingi ochiq davrga tushadi. */
  async closePeriod(periodId: string) {
    const r = await this.prisma.royaltyPeriod.updateMany({
      where: { id: periodId, status: 'approved' },
      data: { status: 'closed', closedAt: new Date() },
    });
    if (r.count !== 1)
      throw Errors.conflict('PERIOD_NOT_APPROVED', 'Faqat tasdiqlangan davr yopiladi');
    return this.prisma.royaltyPeriod.findUniqueOrThrow({ where: { id: periodId } });
  }

  // ------------------------------------------------------------ hold'lar

  async createHold(
    input: {
      trackId: string;
      validFrom: Date;
      validTo: Date | null;
      reason: string;
      claimId?: string | null;
    },
    actorId: string,
  ) {
    const track = await this.prisma.track.findUnique({
      where: { id: input.trackId },
      select: { id: true },
    });
    if (!track) throw Errors.notFound('Trek topilmadi');
    if (input.validTo && input.validTo <= input.validFrom)
      throw Errors.badRequest('VALIDATION_ERROR', "validTo validFrom dan keyin bo'lishi kerak");
    return this.prisma.royaltyHold.create({
      data: { ...input, claimId: input.claimId ?? null, createdById: actorId },
    });
  }

  /**
   * Hold'ni hal qilish: released — escrow egaga (`royalty_release` +), forfeited — escrow'dan chiqim
   * (`royalty_hold_forfeit` −). Har ega bo'yicha hali hal qilinmagan escrow qoldig'i yoziladi. Atomar: ikkinchi
   * chaqiruv 409.
   */
  async resolveHold(holdId: string, resolution: 'released' | 'forfeited', actorId: string) {
    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      // SEC2-N11: avval hold qatorini qulflaymiz (postRun bilan ketma-ketlik, yuqoriga qarang).
      await lockHolds(tx, [holdId]);
      const hold = await tx.royaltyHold.findUnique({ where: { id: holdId } });
      if (!hold) throw Errors.notFound('Hold topilmadi');
      const r = await tx.royaltyHold.updateMany({
        where: { id: holdId, resolution: null },
        data: {
          resolution,
          resolvedAt: now,
          ...(hold.validTo && hold.validTo <= now
            ? {}
            : { validTo: now > hold.validFrom ? now : new Date(hold.validFrom.getTime() + 1) }),
        },
      });
      if (r.count !== 1)
        throw Errors.conflict('HOLD_ALREADY_RESOLVED', 'Hold allaqachon hal qilingan');
      const entries = await settleResolvedHolds(tx, [holdId], actorId);
      return { hold: await tx.royaltyHold.findUniqueOrThrow({ where: { id: holdId } }), entries };
    });
  }

  // ------------------------------------------------------------ balanslar

  async balances(
    opts: { minAvailable?: bigint; limit?: number } = {},
    db: Pick<Prisma.TransactionClient, '$queryRaw'> = this.prisma,
  ): Promise<HolderBalance[]> {
    const rows = await db.$queryRaw<
      Array<{
        holder_type: RightsHolderType;
        holder_id: string;
        name: string | null;
        available: bigint;
        held: bigint;
        inflight: bigint;
      }>
    >`
      WITH l AS (
        SELECT holder_type, COALESCE(artist_id, label_id) AS holder_id,
          COALESCE(sum(amount_minor) FILTER (WHERE type::text = ANY(${AVAILABLE_TYPES})), 0)::bigint AS available,
          (COALESCE(sum(amount_minor) FILTER (WHERE type = 'royalty_hold'), 0)
            - COALESCE(sum(abs(amount_minor)) FILTER (WHERE type IN ('royalty_release', 'royalty_hold_forfeit')), 0))::bigint AS held
        FROM ledger_entries GROUP BY 1, 2
      ), f AS (
        SELECT holder_type, COALESCE(artist_id, label_id) AS holder_id, COALESCE(sum(amount_minor), 0)::bigint AS inflight
        -- I-1: so'rovga bog'langan to'lovlar hold (payout_hold) orqali available dan allaqachon ayirilgan.
        FROM payouts WHERE status = 'processing' AND payout_request_id IS NULL GROUP BY 1, 2
      )
      SELECT l.holder_type, l.holder_id::text, COALESCE(a.name, lb.name) AS name, l.available, l.held, COALESCE(f.inflight, 0)::bigint AS inflight
      FROM l
      LEFT JOIN f ON f.holder_type = l.holder_type AND f.holder_id = l.holder_id
      LEFT JOIN artists a ON l.holder_type = 'artist' AND a.id = l.holder_id
      LEFT JOIN labels lb ON l.holder_type = 'label' AND lb.id = l.holder_id
      WHERE l.available - COALESCE(f.inflight, 0) >= ${opts.minAvailable ?? -(2n ** 62n)}
      ORDER BY l.available DESC, l.holder_id
      LIMIT ${opts.limit ?? 500}`;
    return rows.map((r) => ({
      holderType: r.holder_type,
      holderId: r.holder_id,
      holderName: r.name ?? r.holder_id,
      availableMinor: BigInt(r.available),
      heldMinor: BigInt(r.held),
      inFlightMinor: BigInt(r.inflight),
    }));
  }

  // ------------------------------------------------------------ to'lovlar

  async requestPayoutExport(actorId: string, note?: string) {
    return this.approvals.create('payouts.export', actorId, {
      entityType: 'payout_batch',
      entityId: PAYOUT_EXPORT_ENTITY,
      reason: note,
      payload: { note: note ?? null },
    });
  }

  /**
   * Ijrochi: (mavjud − jarayondagi) ≥ `payout_min_amount_minor` va tasdiqlangan default rekvizitli egalar uchun
   * `payouts` (processing) yaratadi; to'lov ID'lari tasdiq so'rovi payload'iga yoziladi (CSV shu bo'yicha).
   *
   * I-1 (docs/PAYOUTS.md): studio chiqarib olish so'rovlari hold'lari (`payout_hold`) `available` dan allaqachon
   * ayirilgan — paket ularni TO'LAMAYDI (so'rov o'z navbatida, aynan so'ralgan summaga to'lanadi) va so'rovga bog'langan
   * to'lovlarni "jarayondagi" summaga qo'shmaydi. Studio so'rovi shu qulfni shared rejimda oladi: paket balansni
   * o'qiyotganda yangi hold paydo bo'lmaydi (ikki marta to'lash yo'q).
   */
  async createPayoutBatch(row: ApprovalRequest, approverId: string) {
    const min = BigInt(await this.settings.get('payout_min_amount_minor'));
    const payoutIds: string[] = [];
    const skipped: Array<{ holderType: string; holderId: string; reason: string }> = [];
    // Balans o'qish va to'lov yaratish bitta tranzaksiyada, global advisory lock ostida: parallel ikki eksport bir xil
    // balansni ikki marta to'lovga chiqarmasin (ikkinchisida birinchisining "jarayondagi" summasi ayiriladi).
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('zornavo:payout-export'))`;
      const candidates = await this.balances(
        { minAvailable: min > 0n ? min : 1n, limit: 5000 },
        tx,
      );
      const accounts = await tx.payoutAccount.findMany({
        where: {
          isDefault: true,
          deletedAt: null,
          status: 'verified',
          OR: [
            {
              artistId: {
                in: candidates.filter((c) => c.holderType === 'artist').map((c) => c.holderId),
              },
            },
            {
              labelId: {
                in: candidates.filter((c) => c.holderType === 'label').map((c) => c.holderId),
              },
            },
          ],
        },
      });
      const accountFor = new Map(
        accounts.map((a) => [`${a.holderType}:${a.artistId ?? a.labelId}`, a]),
      );
      for (const c of candidates) {
        const amount = c.availableMinor - c.inFlightMinor;
        if (amount < (min > 0n ? min : 1n)) continue;
        const acc = accountFor.get(`${c.holderType}:${c.holderId}`);
        if (!acc) {
          skipped.push({
            holderType: c.holderType,
            holderId: c.holderId,
            reason: 'NO_VERIFIED_ACCOUNT',
          });
          continue;
        }
        const p = await tx.payout.create({
          data: {
            holderType: c.holderType,
            artistId: c.holderType === 'artist' ? c.holderId : null,
            labelId: c.holderType === 'label' ? c.holderId : null,
            payoutAccountId: acc.id,
            amountMinor: amount,
            netAmountMinor: amount,
            status: 'processing',
            createdById: approverId,
          },
          select: { id: true },
        });
        payoutIds.push(p.id);
      }
      await tx.approvalRequest.update({
        where: { id: row.id },
        data: {
          payload: { ...(row.payload as object), payoutIds, skipped } as Prisma.InputJsonValue,
        },
      });
    });
    return { payouts: payoutIds.length, skipped: skipped.length };
  }

  async batch(approvalId: string) {
    const ar = await this.prisma.approvalRequest.findUnique({ where: { id: approvalId } });
    if (!ar || ar.actionType !== 'payouts.export') throw Errors.notFound('Eksport topilmadi');
    if (ar.status !== 'executed')
      throw Errors.conflict('EXPORT_NOT_APPROVED', 'Eksport hali tasdiqlanmagan');
    const ids = ((ar.payload as { payoutIds?: string[] }).payoutIds ?? []).filter(
      (x) => typeof x === 'string',
    );
    const payouts = await this.prisma.payout.findMany({
      where: { id: { in: ids } },
      include: {
        payoutAccount: true,
        artist: { select: { name: true } },
        label: { select: { name: true } },
      },
      orderBy: { id: 'asc' },
    });
    return { approval: ar, payouts };
  }

  /** Bank uchun CSV. To'liq rekvizitlar faqat shu yerda (step-up + payouts.execute + to'rt ko'z) deshifrlanadi. */
  async batchCsv(approvalId: string): Promise<string> {
    const { payouts } = await this.batch(approvalId);
    const header = [
      'payout_id',
      'holder_type',
      'holder_name',
      'account_holder',
      'bank_name',
      'account_type',
      'account_number',
      'mfo',
      'card_number',
      'amount_uzs',
      'amount_minor',
      'status',
    ];
    const lines = [header.join(',')];
    for (const p of payouts) {
      let details: Record<string, string> = {};
      try {
        // Kontekst studio'dagi shifrlash bilan bir xil (`StudioRevenueService.saveAccount`).
        details = this.crypto.decryptJson<Record<string, string>>(
          p.payoutAccount.detailsEnc,
          `payout_account:${p.payoutAccount.id}`,
        );
      } catch {
        details = {};
      }
      const row = [
        p.id,
        p.holderType,
        p.artist?.name ?? p.label?.name ?? '',
        p.payoutAccount.holderName,
        p.payoutAccount.bankName ?? '',
        p.payoutAccount.type,
        details.accountNumber ?? '',
        details.mfo ?? '',
        details.cardNumber ?? (details.accountNumber ? '' : p.payoutAccount.displayMask),
        formatUzs(p.amountMinor),
        p.amountMinor.toString(),
        p.status,
      ];
      lines.push(row.map(csvCell).join(','));
    }
    return lines.join('\r\n') + '\r\n';
  }

  /** To'langan deb belgilash: `payout` (−) ledger yozuvi, (payout_id, type) unikal — qayta chaqiruv dublikat yaratmaydi. */
  async markPaid(
    approvalId: string,
    input: { payoutIds?: string[]; externalRef?: string },
    actorId: string,
  ) {
    const { payouts } = await this.batch(approvalId);
    const target = payouts.filter((p) => !input.payoutIds || input.payoutIds.includes(p.id));
    let paid = 0;
    await this.prisma.$transaction(async (tx) => {
      for (const p of target) {
        const r = await tx.payout.updateMany({
          where: { id: p.id, status: 'processing' },
          data: {
            status: 'paid',
            paidAt: new Date(),
            externalRef: input.externalRef ?? p.externalRef,
          },
        });
        if (r.count !== 1) continue;
        await tx.ledgerEntry.createMany({
          data: [
            {
              holderType: p.holderType,
              artistId: p.artistId,
              labelId: p.labelId,
              type: 'payout',
              amountMinor: -p.amountMinor,
              payoutId: p.id,
              createdById: actorId,
              note: input.externalRef ?? "Royalti to'lovi",
            },
          ],
          skipDuplicates: true,
        });
        paid++;
      }
    });
    return { paid };
  }

  async markFailed(approvalId: string, input: { payoutIds: string[]; reason: string }) {
    const { payouts } = await this.batch(approvalId);
    const ids = payouts.filter((p) => input.payoutIds.includes(p.id)).map((p) => p.id);
    const r = await this.prisma.payout.updateMany({
      where: { id: { in: ids }, status: 'processing' },
      data: { status: 'failed', failureReason: input.reason },
    });
    return { failed: r.count };
  }
}

export function formatUzs(minor: bigint): string {
  const neg = minor < 0n;
  const abs = neg ? -minor : minor;
  return `${neg ? '-' : ''}${abs / 100n}.${String(abs % 100n).padStart(2, '0')}`;
}

/** CSV katak: formula injection'dan himoya (=,+,-,@ bilan boshlansa ' qo'shiladi) va qo'shtirnoq. */
export function csvCell(v: string): string {
  const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
