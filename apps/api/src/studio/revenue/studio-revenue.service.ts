import { Injectable } from '@nestjs/common';
import type { LedgerEntryType, Prisma, RoyaltyStatement } from '@prisma/client';
import type {
  Balance,
  BankDetails,
  LabelArtistRevenue,
  PayoutAccountInfo,
  PayoutRequestInfo,
  RevenueStatementDetail,
  StudioRevenueStatement,
} from '@zornavo/shared';
import type { FastifyRequest } from 'fastify';
import { AuditService } from '../../audit/audit.service';
import { Errors } from '../../common/errors/app-exception';
import { requestMeta } from '../../common/http/request-meta';
import { FieldEncryptionService } from '../../common/security/field-encryption.service';
import type { AuthUser } from '../../common/security/auth-user';
import { PrismaService } from '../../prisma/prisma.service';
import { SettingsService } from '../../settings/settings.service';

/** Daromad egasi: artist yoki leybl (statement/ledger/payout holder). */
export interface Holder {
  type: 'artist' | 'label';
  id: string;
}

const AVAILABLE_TYPES: LedgerEntryType[] = [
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
const OPEN_PAYOUT = ['pending', 'approved', 'processing'] as const;
/** Ichki birlik: tiyin (1 so'm = 100). */
const toUzs = (minor: bigint | number) => Number(minor) / 100;
const holderWhere = (h: Holder) =>
  h.type === 'artist'
    ? { holderType: 'artist' as const, artistId: h.id }
    : { holderType: 'label' as const, labelId: h.id };

function mask(account: string): string {
  return `${account.slice(0, 4)} •••• ${account.slice(-4)}`;
}

/**
 * Yangi to'lov rekviziti (`pending_verification`): raqamlar `payout_account:<id>` kontekstida shifrlanadi.
 * Studio "Rekvizitlar" va I-4 (ariza tasdiqlanganda arizadagi rekvizitlar) shu bitta funksiyadan foydalanadi.
 */
export function payoutAccountCreateData(
  enc: FieldEncryptionService,
  holder: Holder,
  body: {
    holderName: string;
    bankName?: string | null;
    account: string;
    mfo?: string | null;
    inn?: string | null;
  },
  createdByUserId: string | null,
): Prisma.PayoutAccountUncheckedCreateInput {
  const type = body.account.length === 16 ? 'card' : 'bank_account';
  const id = crypto.randomUUID();
  const details = {
    accountNumber: type === 'bank_account' ? body.account : undefined,
    cardNumber: type === 'card' ? body.account : undefined,
    mfo: body.mfo || undefined,
    stir: body.inn || undefined,
    bankName: body.bankName || undefined,
  };
  return {
    id,
    ...holderWhere(holder),
    type,
    detailsEnc: enc.encryptJson(details, `payout_account:${id}`),
    displayMask: mask(body.account),
    holderName: body.holderName,
    bankName: body.bankName || null,
    isDefault: true,
    status: 'pending_verification',
    createdByUserId,
  };
}
function csvCell(v: string | number): string {
  const s = String(v);
  // CSV in'ektsiyasi (=, +, -, @ bilan boshlanuvchi) va qo'shtirnoqlardan himoya.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/**
 * Daromad hisobotlari (tasdiqlangan royalti run'lari), balans (ledger), to'lov rekvizitlari (shifrlangan) va
 * chiqarib olish so'rovlari. So'rov yaratilganda `payout_hold` (manfiy) yoziladi; minimal summa `settings` dan.
 * Artist kabinetida publisher filtri: all | independent | <labelId> (leybl relizlari daromadi — bog'lanishda canViewRevenue bo'lsa).
 */
@Injectable()
export class StudioRevenueService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly enc: FieldEncryptionService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
  ) {}

  private async log(
    user: AuthUser,
    req: FastifyRequest,
    action: string,
    entityType: string,
    entityId: string,
    meta?: unknown,
  ) {
    const m = requestMeta(req);
    await this.audit.log({
      actorUserId: user.id,
      action,
      entityType,
      entityId,
      meta,
      ip: m.ip,
      userAgent: m.userAgent,
      requestId: m.requestId,
    });
  }

  // ---------- Hisobotlar ----------

  /** Artist ko'radigan leybl hisobotlari: faqat canViewRevenue bog'lanishlar; satrlar — shu artist treklari. */
  private async revenueLabels(artistId: string, publisher?: string): Promise<string[]> {
    const links = await this.prisma.labelArtist.findMany({
      where: { artistId, canViewRevenue: true },
      select: { labelId: true },
    });
    const ids = [...new Set(links.map((l) => l.labelId))];
    if (publisher && publisher !== 'all' && publisher !== 'independent') {
      if (!ids.includes(publisher)) throw Errors.notFound('Leybl daromadi topilmadi');
      return [publisher];
    }
    return publisher === 'independent' ? [] : ids;
  }

  private statementStatus(
    s: RoyaltyStatement & { period: { status: string } },
  ): StudioRevenueStatement['status'] {
    if (s.status !== 'final') return 'open';
    return s.period.status === 'closed' ? 'paid' : 'calculated';
  }

  private async approvedStatements(where: Prisma.RoyaltyStatementWhereInput, limit: number) {
    return this.prisma.royaltyStatement.findMany({
      where: {
        ...where,
        status: { not: 'void' },
        period: { approvedRunId: { not: null } },
        run: { approvedFor: { isNot: null } },
      },
      include: {
        period: true,
        run: { select: { totalCountedPlays: true, totalHeldPlays: true } },
        label: { select: { name: true } },
      },
      orderBy: { period: { periodStart: 'desc' } },
      take: limit,
    });
  }

  async statements(
    holder: Holder,
    publisher: string | undefined,
    limit: number,
  ): Promise<StudioRevenueStatement[]> {
    const out: StudioRevenueStatement[] = [];
    if (holder.type === 'artist') {
      if (
        publisher !== undefined &&
        publisher !== 'all' &&
        publisher !== 'independent' &&
        !/^[0-9a-f-]{36}$/i.test(publisher)
      ) {
        throw Errors.badRequest('VALIDATION_FAILED', 'publisher: all | independent | labelId');
      }
      const labelIds = await this.revenueLabels(holder.id, publisher);
      const includeOwn = !publisher || publisher === 'all' || publisher === 'independent';
      const own = includeOwn
        ? await this.approvedStatements({ holderType: 'artist', artistId: holder.id }, limit)
        : [];
      for (const s of own) {
        // Mustaqil: artist egasi bo'lgan treklar satrlari (leybl treklaridagi split ulushi — "all" da).
        const lines = await this.prisma.royaltyStatementLine.findMany({
          where: {
            statementId: s.id,
            ...(publisher === 'independent' ? { track: { rightsHolderType: 'artist' } } : {}),
          },
          select: { countedPlays: true, amountMinor: true },
        });
        out.push(this.summary(s, lines, null, null));
      }
      for (const labelId of labelIds) {
        const ls = await this.approvedStatements({ holderType: 'label', labelId }, limit);
        for (const s of ls) {
          const lines = await this.prisma.royaltyStatementLine.findMany({
            where: {
              statementId: s.id,
              track: { artists: { some: { artistId: holder.id, role: 'primary' } } },
            },
            select: { countedPlays: true, amountMinor: true },
          });
          if (lines.length) out.push(this.summary(s, lines, labelId, s.label?.name ?? null));
        }
      }
    } else {
      for (const s of await this.approvedStatements(
        { holderType: 'label', labelId: holder.id },
        limit,
      )) {
        out.push(this.summary(s, null, holder.id, s.label?.name ?? null));
      }
    }
    return out.sort((a, b) => b.period.localeCompare(a.period)).slice(0, limit);
  }

  private summary(
    s: RoyaltyStatement & {
      period: { periodStart: Date; status: string };
      run: { totalCountedPlays: bigint; totalHeldPlays: bigint };
    },
    lines: { countedPlays: bigint; amountMinor: bigint }[] | null,
    labelId: string | null,
    labelName: string | null,
  ): StudioRevenueStatement {
    const counted = lines
      ? lines.reduce((a, l) => a + Number(l.countedPlays), 0)
      : Number(s.countedPlays);
    const amount = lines
      ? lines.reduce((a, l) => a + Number(l.amountMinor), 0)
      : Number(s.amountMinor);
    const total = Number(s.run.totalCountedPlays + s.run.totalHeldPlays);
    return {
      id: s.id,
      holderType: s.holderType,
      period: s.period.periodStart.toISOString().slice(0, 7),
      countedStreams: counted,
      totalPlatformStreams: total,
      sharePercent: total ? Math.round((counted / total) * 1e6) / 1e4 : 0,
      grossUzs: toUzs(amount),
      netUzs: toUzs(amount),
      platformSharePercent: s.platformShareBps === null ? null : s.platformShareBps / 100,
      status: this.statementStatus(s),
      labelId,
      labelName,
    };
  }

  /**
   * Leybl daromadi san'atkorlar kesimida: leybl hisobotlaridagi satrlar (leybl ulushi) + o'sha davr hisob-kitobidagi
   * shu treklarning san'atkor egalari satrlari (san'atkor ulushi). Trek asosiy san'atkoriga biriktiriladi.
   * Summalar hisobotlardagi kabi to'lanadigan qism (escrow'dagi hold'siz).
   */
  async labelArtistRevenue(
    labelId: string,
    q: { period?: string; artistId?: string },
  ): Promise<LabelArtistRevenue> {
    const statements = await this.approvedStatements({ holderType: 'label', labelId }, 24);
    const periods = [
      ...new Set(statements.map((s) => s.period.periodStart.toISOString().slice(0, 7))),
    ];
    const chosen = q.period
      ? statements.filter((s) => s.period.periodStart.toISOString().slice(0, 7) === q.period)
      : statements;
    const empty = { countedStreams: 0, grossUzs: 0, labelShareUzs: 0, artistShareUzs: 0 };
    if (!chosen.length) return { period: q.period ?? null, periods, rows: [], totals: empty };
    const labelLines = await this.prisma.royaltyStatementLine.findMany({
      where: { statementId: { in: chosen.map((s) => s.id) } },
      select: { trackId: true, countedPlays: true, amountMinor: true },
    });
    const trackIds = [...new Set(labelLines.map((l) => l.trackId))];
    const primary = await this.prisma.trackArtist.findMany({
      where: { trackId: { in: trackIds }, role: 'primary' },
      select: { trackId: true, artistId: true, position: true, artist: { select: { name: true } } },
      orderBy: { position: 'asc' },
    });
    const ownerOf = new Map<string, { id: string; name: string }>();
    for (const p of primary)
      if (!ownerOf.has(p.trackId)) ownerOf.set(p.trackId, { id: p.artistId, name: p.artist.name });
    // San'atkor ulushi: o'sha hisob-kitob(lar)dagi artist hisobotlarining shu treklar satrlari.
    const artistLines = await this.prisma.royaltyStatementLine.findMany({
      where: {
        trackId: { in: trackIds },
        statement: {
          runId: { in: [...new Set(chosen.map((s) => s.runId))] },
          holderType: 'artist',
          status: { not: 'void' },
        },
      },
      select: { trackId: true, amountMinor: true },
    });
    const rows = new Map<
      string,
      { artistId: string; artistName: string; plays: bigint; label: bigint; artist: bigint }
    >();
    const row = (trackId: string) => {
      const o = ownerOf.get(trackId);
      if (!o) return null;
      if (q.artistId && o.id !== q.artistId) return null;
      let r = rows.get(o.id);
      if (!r)
        rows.set(
          o.id,
          (r = { artistId: o.id, artistName: o.name, plays: 0n, label: 0n, artist: 0n }),
        );
      return r;
    };
    for (const l of labelLines) {
      const r = row(l.trackId);
      if (!r) continue;
      r.plays += l.countedPlays;
      r.label += l.amountMinor;
    }
    for (const l of artistLines) {
      const r = row(l.trackId);
      if (r) r.artist += l.amountMinor;
    }
    const out = [...rows.values()]
      .map((r) => ({
        artistId: r.artistId,
        artistName: r.artistName,
        countedStreams: Number(r.plays),
        grossUzs: toUzs(r.label + r.artist),
        labelShareUzs: toUzs(r.label),
        artistShareUzs: toUzs(r.artist),
      }))
      .sort((a, b) => b.grossUzs - a.grossUzs || a.artistName.localeCompare(b.artistName));
    const totals = out.reduce(
      (t, r) => ({
        countedStreams: t.countedStreams + r.countedStreams,
        grossUzs: t.grossUzs + r.grossUzs,
        labelShareUzs: t.labelShareUzs + r.labelShareUzs,
        artistShareUzs: t.artistShareUzs + r.artistShareUzs,
      }),
      empty,
    );
    // Kasr xatolari (so'm, 2 xona) — jami summalarni yaxlitlaymiz.
    const round = (n: number) => Math.round(n * 100) / 100;
    return {
      period: q.period ?? null,
      periods,
      rows: out,
      totals: {
        countedStreams: totals.countedStreams,
        grossUzs: round(totals.grossUzs),
        labelShareUzs: round(totals.labelShareUzs),
        artistShareUzs: round(totals.artistShareUzs),
      },
    };
  }

  /** Batafsil hisobot. Artist leybl hisobotini ko'rsa — faqat o'z treklari satrlari. */
  async detail(holder: Holder, id: string): Promise<RevenueStatementDetail> {
    const s = await this.prisma.royaltyStatement.findFirst({
      where: { id, status: { not: 'void' }, run: { approvedFor: { isNot: null } } },
      include: { period: true, label: { select: { name: true } } },
    });
    if (!s) throw Errors.notFound('Hisobot topilmadi');
    let lineWhere: Prisma.RoyaltyStatementLineWhereInput = { statementId: id };
    if (holder.type === 'artist') {
      if (s.holderType === 'artist') {
        if (s.artistId !== holder.id) throw Errors.notFound('Hisobot topilmadi');
      } else {
        const allowed = await this.revenueLabels(holder.id);
        if (!s.labelId || !allowed.includes(s.labelId)) throw Errors.notFound('Hisobot topilmadi');
        lineWhere = {
          statementId: id,
          track: { artists: { some: { artistId: holder.id, role: 'primary' } } },
        };
      }
    } else if (s.holderType !== 'label' || s.labelId !== holder.id)
      throw Errors.notFound('Hisobot topilmadi');
    const lines = await this.prisma.royaltyStatementLine.findMany({
      where: lineWhere,
      include: { track: { select: { title: true } } },
      orderBy: { amountMinor: 'desc' },
      take: 5000,
    });
    return {
      id: s.id,
      period: s.period.periodStart.toISOString().slice(0, 7),
      periodStart: s.period.periodStart.toISOString().slice(0, 10),
      periodEnd: s.period.periodEnd.toISOString().slice(0, 10),
      holderType: s.holderType,
      labelId: s.labelId,
      labelName: s.label?.name ?? null,
      countedStreams: lines.reduce((a, l) => a + Number(l.countedPlays), 0),
      amountUzs: toUzs(lines.reduce((a, l) => a + l.amountMinor, 0n)),
      heldAmountUzs: toUzs(lines.reduce((a, l) => a + l.heldAmountMinor, 0n)),
      status: this.statementStatus(s),
      lines: lines.map((l) => ({
        trackId: l.trackId,
        trackTitle: l.track.title,
        countedStreams: Number(l.countedPlays),
        shareBps: l.shareBps,
        amountUzs: toUzs(l.amountMinor),
        heldAmountUzs: toUzs(l.heldAmountMinor),
      })),
    };
  }

  async csv(
    holder: Holder,
    id: string,
    user: AuthUser,
    req: FastifyRequest,
  ): Promise<{ filename: string; body: string }> {
    const d = await this.detail(holder, id);
    const rows = [
      [
        'period',
        'track_id',
        'track_title',
        'counted_streams',
        'share_bps',
        'amount_uzs',
        'held_amount_uzs',
      ],
      ...d.lines.map((l) => [
        d.period,
        l.trackId,
        l.trackTitle,
        l.countedStreams,
        l.shareBps,
        l.amountUzs.toFixed(2),
        l.heldAmountUzs.toFixed(2),
      ]),
    ];
    await this.log(user, req, 'studio.revenue.export', 'royalty_statement', id, { holder });
    return {
      filename: `zornavo-${d.period}-${d.id.slice(0, 8)}.csv`,
      body: '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\n') + '\n',
    };
  }

  // ---------- Balans ----------

  async balanceMinor(tx: Prisma.TransactionClient, holder: Holder) {
    const g = await tx.ledgerEntry.groupBy({
      by: ['type'],
      where: holderWhere(holder),
      _sum: { amountMinor: true },
    });
    const sum = (types: LedgerEntryType[]) =>
      g.filter((x) => types.includes(x.type)).reduce((a, x) => a + (x._sum.amountMinor ?? 0n), 0n);
    const abs = (v: bigint) => (v < 0n ? -v : v);
    const held =
      abs(sum(['royalty_hold'])) -
      abs(sum(['royalty_release'])) -
      abs(sum(['royalty_hold_forfeit']));
    const pending = await tx.payoutRequest.aggregate({
      where: { ...holderWhere(holder), status: { in: [...OPEN_PAYOUT] } },
      _sum: { amountMinor: true },
    });
    // I-1: paket eksportidagi (so'rovsiz) hali to'lanmagan to'lovlar ledger'ga to'langanda yoziladi — ungacha ularni
    // mavjud balansdan ayiramiz (aks holda shu pulni so'rov bilan yana chiqarish mumkin bo'lardi).
    const inFlight = await tx.payout.aggregate({
      where: { ...holderWhere(holder), status: 'processing', payoutRequestId: null },
      _sum: { amountMinor: true },
    });
    const batch = inFlight._sum.amountMinor ?? 0n;
    return {
      available: sum(AVAILABLE_TYPES) - batch,
      held: held < 0n ? 0n : held,
      pending: (pending._sum.amountMinor ?? 0n) + batch,
    };
  }

  async balance(holder: Holder): Promise<Balance> {
    const b = await this.balanceMinor(this.prisma, holder);
    const min = await this.settings.get('payout_min_amount_minor');
    return {
      availableUzs: toUzs(b.available),
      heldUzs: toUzs(b.held),
      pendingPayoutUzs: toUzs(b.pending),
      minPayoutUzs: toUzs(min),
      currency: 'UZS',
    };
  }

  // ---------- Rekvizitlar ----------

  private toAccount(a: {
    id: string;
    type: 'bank_account' | 'card';
    holderName: string;
    bankName: string | null;
    displayMask: string;
    status: PayoutAccountInfo['status'];
    isDefault: boolean;
    updatedAt: Date;
    rejectionReason?: string | null;
  }): PayoutAccountInfo {
    return {
      id: a.id,
      type: a.type,
      holderName: a.holderName,
      bankName: a.bankName,
      accountMasked: a.displayMask,
      status: a.status,
      isDefault: a.isDefault,
      updatedAt: a.updatedAt.toISOString(),
      rejectionReason: a.status === 'rejected' ? (a.rejectionReason ?? null) : null,
    };
  }

  async account(holder: Holder): Promise<PayoutAccountInfo | null> {
    const a = await this.prisma.payoutAccount.findFirst({
      where: { ...holderWhere(holder), isDefault: true, deletedAt: null },
    });
    return a ? this.toAccount(a) : null;
  }

  async saveAccount(
    user: AuthUser,
    holder: Holder,
    body: BankDetails,
    req: FastifyRequest,
    recheckAccess: () => Promise<unknown>,
  ): Promise<PayoutAccountInfo> {
    const created = await this.prisma.$transaction(async (tx) => {
      // Admin sahifani shu payt uzayotgan bo'lishi mumkin: qulfdan keyin ruxsat qayta tekshiriladi, aks holda
      // sobiq egasining kartasi egasiz sahifada qolib ketardi.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`payout:${holder.type}:${holder.id}`}))`;
      await recheckAccess();
      await tx.payoutAccount.updateMany({
        where: { ...holderWhere(holder), isDefault: true, deletedAt: null },
        data: { isDefault: false, deletedAt: new Date() },
      });
      return tx.payoutAccount.create({
        data: payoutAccountCreateData(this.enc, holder, body, user.id),
      });
    });
    const type = created.type;
    await this.log(user, req, 'studio.payout_account.save', 'payout_account', created.id, {
      holder,
      type,
      mask: created.displayMask,
    });
    return this.toAccount(created);
  }

  // ---------- Chiqarib olish ----------

  async requests(holder: Holder): Promise<PayoutRequestInfo[]> {
    const rows = await this.prisma.payoutRequest.findMany({
      where: holderWhere(holder),
      include: {
        payoutAccount: { select: { displayMask: true } },
        payouts: {
          where: { status: 'paid' },
          select: { paidAt: true, externalRef: true },
          take: 1,
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    // Sahifa boshqa odamga o'tgan bo'lsa, oldingi egasining kartasi, to'lov raqami va izohlari yangi egaga ko'rinmaydi
    // (summa va holat — artistning tarixi, qoladi).
    const members =
      holder.type === 'artist'
        ? new Set(
            (
              await this.prisma.artistMember.findMany({
                where: { artistId: holder.id },
                select: { userId: true },
              })
            ).map((m) => m.userId),
          )
        : null;
    const hidden = (r: { requestedByUserId: string }) =>
      members !== null && !members.has(r.requestedByUserId);
    return rows.map((r) => ({
      paidAt: r.payouts[0]?.paidAt?.toISOString() ?? null,
      paymentReference: hidden(r) ? null : (r.payouts[0]?.externalRef ?? null),
      id: r.id,
      amountUzs: toUzs(r.amountMinor),
      status: r.status,
      accountMasked: hidden(r) ? '••••' : r.payoutAccount.displayMask,
      createdAt: r.createdAt.toISOString(),
      reviewedAt: r.reviewedAt?.toISOString() ?? null,
      rejectionReason: hidden(r) ? null : r.rejectionReason,
    }));
  }

  async requestPayout(
    user: AuthUser,
    holder: Holder,
    amountUzs: number,
    req: FastifyRequest,
  ): Promise<PayoutRequestInfo> {
    const amountMinor = BigInt(amountUzs) * 100n;
    const min = BigInt(await this.settings.get('payout_min_amount_minor'));
    if (amountMinor < min)
      throw Errors.badRequest('PAYOUT_BELOW_MINIMUM', 'Summa minimal chiqarish summasidan kam', {
        minUzs: toUzs(min),
      });
    const created = await this.prisma.$transaction(async (tx) => {
      // Bir egasi uchun parallel so'rovlar ketma-ket bajariladi (balans ikki marta sarflanmasin).
      // To'lov paketi eksporti bilan ham ketma-ket (u exclusive oladi): paket balansni o'qiyotganda hold qo'shilmaydi.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtext('zornavo:payout-export'))`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`payout:${holder.type}:${holder.id}`}))`;
      const account = await tx.payoutAccount.findFirst({
        where: { ...holderWhere(holder), isDefault: true, deletedAt: null },
      });
      if (!account || account.status === 'disabled')
        throw Errors.badRequest('PAYOUT_ACCOUNT_REQUIRED', "Avval to'lov rekvizitlarini kiriting");
      // Yangi/o'zgartirilgan rekvizitga moliya bo'limi tasdig'idan oldin pul chiqarilmaydi (akkaunt o'g'irlanganda himoya).
      if (account.status !== 'verified')
        throw Errors.badRequest(
          'PAYOUT_ACCOUNT_NOT_VERIFIED',
          "To'lov rekvizitlari hali tasdiqlanmagan",
          { status: account.status },
        );
      const b = await this.balanceMinor(tx, holder);
      if (b.available < amountMinor)
        throw Errors.badRequest('INSUFFICIENT_BALANCE', 'Balans yetarli emas', {
          availableUzs: toUzs(b.available),
        });
      const pr = await tx.payoutRequest.create({
        data: {
          ...holderWhere(holder),
          payoutAccountId: account.id,
          amountMinor,
          requestedByUserId: user.id,
        },
      });
      await tx.ledgerEntry.create({
        data: {
          ...holderWhere(holder),
          type: 'payout_hold',
          amountMinor: -amountMinor,
          payoutRequestId: pr.id,
          createdById: user.id,
          note: "Chiqarib olish so'rovi",
        },
      });
      return { ...pr, payoutAccount: account };
    });
    await this.log(user, req, 'studio.payout.request', 'payout_request', created.id, {
      holder,
      amountMinor: created.amountMinor.toString(),
    });
    return {
      id: created.id,
      amountUzs: toUzs(created.amountMinor),
      status: created.status,
      accountMasked: created.payoutAccount.displayMask,
      createdAt: created.createdAt.toISOString(),
      reviewedAt: null,
      rejectionReason: null,
    };
  }
}
