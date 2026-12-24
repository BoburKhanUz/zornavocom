import { Injectable } from '@nestjs/common';
import type { PresaleLedgerType, PresalePurchase, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';

type Tx = Prisma.TransactionClient;
const DAY_MS = 86_400_000;

/** Foiz (masalan 15 yoki 12.5) bo'yicha ulush, tiyinda pastga yaxlitlangan. */
export function percentOf(amount: bigint, percent: number): bigint {
  return (amount * BigInt(Math.round(percent * 100))) / 10_000n;
}

/**
 * Presale daromadi hisobi (`presale_ledger_entries`) — royalti `ledger_entries` va pro-rata puldan **alohida**:
 * - sotuv: `sale` (+brutto), `commission` (−platforma %), do'kon orqali bo'lsa `store_fee` (−do'kon %);
 * - qaytarish: `refund` (−), `refund_commission` (+), `refund_store_fee` (+) — artist balansi aniq tiklanadi;
 * - `availableAt = paidAt + presale_payout_hold_days` (chargeback oynasi). `(purchaseId, type)` unikal — idempotent.
 * Artistga to'lab berish (payout) jarayoni yurist bilan kelishilgach ulanadi (docs/PRESALE.md, "Huquqiy TODO").
 */
@Injectable()
export class PresaleLedgerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  async recordSale(tx: Tx, purchase: PresalePurchase, presale: { id: string; artistId: string }, opts: { paidAt: Date; viaStore: boolean; grossMinor?: bigint }): Promise<void> {
    const [commissionPct, storePct, holdDays] = await Promise.all([
      this.settings.get('presale_commission_percent'),
      this.settings.get('presale_store_fee_percent'),
      this.settings.get('presale_payout_hold_days'),
    ]);
    const gross = opts.grossMinor ?? purchase.amountMinor;
    const availableAt = new Date(opts.paidAt.getTime() + holdDays * DAY_MS);
    const rows: { type: PresaleLedgerType; amountMinor: bigint; note?: string }[] = [
      { type: 'sale', amountMinor: gross },
      { type: 'commission', amountMinor: -percentOf(gross, commissionPct), note: `${commissionPct}%` },
    ];
    if (opts.viaStore) rows.push({ type: 'store_fee', amountMinor: -percentOf(gross, storePct), note: `${storePct}%` });
    await tx.presaleLedgerEntry.createMany({
      data: rows.map((r) => ({ presaleId: presale.id, artistId: presale.artistId, purchaseId: purchase.id, type: r.type, amountMinor: r.amountMinor, availableAt, note: r.note ?? null })),
      skipDuplicates: true,
    });
  }

  /** Sotuv yozuvlarini teskari yozish (qaytarish). `fraction` — qaytarilgan ulush (to'liq = 1). */
  async recordRefund(tx: Tx, purchaseId: string, fraction: { num: bigint; den: bigint } = { num: 1n, den: 1n }): Promise<void> {
    const entries = await tx.presaleLedgerEntry.findMany({ where: { purchaseId } });
    const by = (t: PresaleLedgerType) => entries.find((e) => e.type === t);
    const sale = by('sale');
    if (!sale) return;
    const scale = (v: bigint) => (v * fraction.num) / fraction.den;
    const now = new Date();
    const rows: { type: PresaleLedgerType; amountMinor: bigint }[] = [{ type: 'refund', amountMinor: -scale(sale.amountMinor) }];
    const commission = by('commission');
    if (commission) rows.push({ type: 'refund_commission', amountMinor: -scale(commission.amountMinor) });
    const storeFee = by('store_fee');
    if (storeFee) rows.push({ type: 'refund_store_fee', amountMinor: -scale(storeFee.amountMinor) });
    await tx.presaleLedgerEntry.createMany({
      data: rows.map((r) => ({ presaleId: sale.presaleId, artistId: sale.artistId, purchaseId, type: r.type, amountMinor: r.amountMinor, availableAt: now })),
      skipDuplicates: true,
    });
  }

  /** Dashboard uchun yig'indilar (tiyin). */
  async totals(presaleId: string, now = new Date()) {
    const rows = await this.prisma.presaleLedgerEntry.groupBy({ by: ['type'], where: { presaleId }, _sum: { amountMinor: true } });
    const sum = (t: PresaleLedgerType) => rows.find((r) => r.type === t)?._sum.amountMinor ?? 0n;
    const [held, available, nextRelease] = await Promise.all([
      this.prisma.presaleLedgerEntry.aggregate({ where: { presaleId, availableAt: { gt: now }, type: { not: 'payout' } }, _sum: { amountMinor: true } }),
      this.prisma.presaleLedgerEntry.aggregate({ where: { presaleId, availableAt: { lte: now } }, _sum: { amountMinor: true } }),
      this.prisma.presaleLedgerEntry.findFirst({ where: { presaleId, availableAt: { gt: now } }, orderBy: { availableAt: 'asc' }, select: { availableAt: true } }),
    ]);
    return {
      gross: sum('sale'),
      commission: -(sum('commission') + sum('refund_commission')),
      storeFee: -(sum('store_fee') + sum('refund_store_fee')),
      refunded: -sum('refund'),
      paid: -sum('payout'),
      net: rows.reduce((a, r) => a + (r.type === 'payout' ? 0n : (r._sum.amountMinor ?? 0n)), 0n),
      held: held._sum.amountMinor ?? 0n,
      available: available._sum.amountMinor ?? 0n,
      nextReleaseAt: nextRelease?.availableAt ?? null,
    };
  }
}
