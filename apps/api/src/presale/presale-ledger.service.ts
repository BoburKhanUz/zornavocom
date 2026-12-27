import { Injectable } from '@nestjs/common';
import type { PresaleLedgerType, PresalePurchase, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';

type Tx = Prisma.TransactionClient;
const DAY_MS = 86_400_000;

/**
 * Pul platformaga qaysi kanal orqali keladi — payout hold shunga bog'liq ("artistga faqat platforma pulni haqiqatan
 * olgandan keyin to'lanadi"): `apple` (App Store), `google` (Google Play), `local` (Click/Payme/Uzum/Octo/karta).
 */
export type PresaleHoldChannel = 'apple' | 'google' | 'local';

/** Xarid provayderidan (`presale_purchases.provider`) hold kanali. */
export function presaleHoldChannelOf(provider: string): PresaleHoldChannel {
  if (provider === 'app_store') return 'apple';
  if (provider === 'google_play') return 'google';
  return 'local';
}

/** Kanal → hold sozlamasi (`settings` jadvali; standartlar presale.settings.ts da). */
const HOLD_SETTING = {
  apple: 'presale_payout_hold_days_apple',
  google: 'presale_payout_hold_days_google',
  local: 'presale_payout_hold_days',
} as const satisfies Record<PresaleHoldChannel, string>;

/** Foiz (masalan 15 yoki 12.5) bo'yicha ulush, tiyinda pastga yaxlitlangan. */
export function percentOf(amount: bigint, percent: number): bigint {
  return (amount * BigInt(Math.round(percent * 100))) / 10_000n;
}

/**
 * Presale daromadi hisobi (`presale_ledger_entries`) — royalti `ledger_entries` va pro-rata puldan **alohida**:
 * - sotuv: `sale` (+brutto), `commission` (−platforma %), do'kon orqali bo'lsa `store_fee` (−do'kon %);
 * - qaytarish: `refund` (−), `refund_commission` (+), `refund_store_fee` (+) — artist balansi aniq tiklanadi;
 * - qaytarish bekor qilinsa (tiklash): `refund_reversal` (+), `refund_commission_reversal` (−), `refund_store_fee_reversal` (−);
 * - `availableAt = paidAt + kanal hold'i`: mahalliy provayder — `presale_payout_hold_days` (chargeback oynasi, 14),
 *   App Store — `presale_payout_hold_days_apple` (76: Apple fiskal oyi tugagach ~45 kunda to'laydi), Google Play —
 *   `presale_payout_hold_days_google` (46: sotuv oyidan keyingi oyning ~15-sanasi). Artistga pul platforma do'kondan
 *   pulni olishidan oldin chiqmasin. `(purchaseId, type, cycle)` unikal — idempotent.
 * Artistga to'lab berish (payout) jarayoni yurist bilan kelishilgach ulanadi (docs/PRESALE.md, "Huquqiy TODO").
 */
@Injectable()
export class PresaleLedgerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  /** Kanal bo'yicha payout hold (kun). */
  holdDays(channel: PresaleHoldChannel): Promise<number> {
    return this.settings.get(HOLD_SETTING[channel]);
  }

  async recordSale(
    tx: Tx,
    purchase: PresalePurchase,
    presale: { id: string; artistId: string },
    opts: { paidAt: Date; channel: PresaleHoldChannel; grossMinor?: bigint },
  ): Promise<void> {
    const [commissionPct, storePct, holdDays] = await Promise.all([
      this.settings.get('presale_commission_percent'),
      this.settings.get('presale_store_fee_percent'),
      this.holdDays(opts.channel),
    ]);
    const gross = opts.grossMinor ?? purchase.amountMinor;
    const availableAt = new Date(opts.paidAt.getTime() + holdDays * DAY_MS);
    const rows: { type: PresaleLedgerType; amountMinor: bigint; note?: string }[] = [
      { type: 'sale', amountMinor: gross },
      {
        type: 'commission',
        amountMinor: -percentOf(gross, commissionPct),
        note: `${commissionPct}%`,
      },
    ];
    if (opts.channel !== 'local')
      rows.push({
        type: 'store_fee',
        amountMinor: -percentOf(gross, storePct),
        note: `${storePct}%`,
      });
    await tx.presaleLedgerEntry.createMany({
      data: rows.map((r) => ({
        presaleId: presale.id,
        artistId: presale.artistId,
        purchaseId: purchase.id,
        type: r.type,
        amountMinor: r.amountMinor,
        availableAt,
        note: r.note ?? null,
      })),
      skipDuplicates: true,
    });
  }

  /**
   * Sotuv yozuvlarini teskari yozish (qaytarish). `fraction` — qaytarilgan ulush (to'liq = 1).
   * Sikl (`cycle`) = shu xariddagi oldingi tiklashlar soni: tiklangan xarid yana qaytarilsa — yangi sikl, ikki marta yozilmaydi.
   * Qaytaradi: yozuv kiritilgan sikl (sotuv yo'q bo'lsa `null`).
   */
  async recordRefund(
    tx: Tx,
    purchaseId: string,
    fraction: { num: bigint; den: bigint } = { num: 1n, den: 1n },
  ): Promise<number | null> {
    const entries = await tx.presaleLedgerEntry.findMany({ where: { purchaseId } });
    const by = (t: PresaleLedgerType) => entries.find((e) => e.type === t);
    const sale = by('sale');
    if (!sale) return null;
    const cycle = entries.filter((e) => e.type === 'refund_reversal').length;
    const scale = (v: bigint) => (v * fraction.num) / fraction.den;
    const now = new Date();
    const rows: { type: PresaleLedgerType; amountMinor: bigint }[] = [
      { type: 'refund', amountMinor: -scale(sale.amountMinor) },
    ];
    const commission = by('commission');
    if (commission)
      rows.push({ type: 'refund_commission', amountMinor: -scale(commission.amountMinor) });
    const storeFee = by('store_fee');
    if (storeFee)
      rows.push({ type: 'refund_store_fee', amountMinor: -scale(storeFee.amountMinor) });
    await tx.presaleLedgerEntry.createMany({
      data: rows.map((r) => ({
        presaleId: sale.presaleId,
        artistId: sale.artistId,
        purchaseId,
        type: r.type,
        amountMinor: r.amountMinor,
        availableAt: now,
        cycle,
      })),
      skipDuplicates: true,
    });
    return cycle;
  }

  /**
   * Qaytarishni bekor qilish (Apple `REFUND_REVERSED` yoki admin tiklashi): joriy sikldagi `refund*` yozuvlarining aynan
   * teskarisi (`refund_reversal` +, `refund_commission_reversal` −, `refund_store_fee_reversal` −) — qisman qaytarish
   * ham to'g'ri tiklanadi, ikki marta hisoblanmaydi (`(purchaseId, type, cycle)` unikal).
   * Payout hold: qayta kreditlangan pul `max(sotuvning availableAt, hozir + xarid kanalining hold'i)` gacha ushlanadi —
   * qaytarish/tiklash tebranishi chargeback xavfi belgisi, artistga darhol chiqarilmaydi; do'kon (Apple/Google) tiklangan
   * pulni keyingi to'lovlaridan birida qayta qo'shadi, shuning uchun kanal hold'i (76/46 kun) qo'llanadi.
   * Qaytaradi: teskari yozilgan sikl yoki `null` (bekor qilinadigan qaytarish yozuvi yo'q).
   */
  async recordRefundReversal(
    tx: Tx,
    purchase: { id: string; provider: string },
    now = new Date(),
  ): Promise<number | null> {
    const purchaseId = purchase.id;
    const entries = await tx.presaleLedgerEntry.findMany({ where: { purchaseId } });
    const sale = entries.find((e) => e.type === 'sale');
    if (!sale) return null;
    const cycle = entries.filter((e) => e.type === 'refund_reversal').length;
    const at = (t: PresaleLedgerType) => entries.find((e) => e.type === t && e.cycle === cycle);
    const refund = at('refund');
    if (!refund) return null;
    const holdDays = await this.holdDays(presaleHoldChannelOf(purchase.provider));
    const availableAt = new Date(
      Math.max(sale.availableAt.getTime(), now.getTime() + holdDays * DAY_MS),
    );
    const pairs: [PresaleLedgerType, PresaleLedgerType][] = [
      ['refund', 'refund_reversal'],
      ['refund_commission', 'refund_commission_reversal'],
      ['refund_store_fee', 'refund_store_fee_reversal'],
    ];
    const rows = pairs.flatMap(([from, to]) => {
      const e = at(from);
      return e ? [{ type: to, amountMinor: -e.amountMinor }] : [];
    });
    await tx.presaleLedgerEntry.createMany({
      data: rows.map((r) => ({
        presaleId: sale.presaleId,
        artistId: sale.artistId,
        purchaseId,
        type: r.type,
        amountMinor: r.amountMinor,
        availableAt,
        cycle,
      })),
      skipDuplicates: true,
    });
    return cycle;
  }

  /** Dashboard uchun yig'indilar (tiyin). */
  async totals(presaleId: string, now = new Date()) {
    const rows = await this.prisma.presaleLedgerEntry.groupBy({
      by: ['type'],
      where: { presaleId },
      _sum: { amountMinor: true },
    });
    const sum = (t: PresaleLedgerType) => rows.find((r) => r.type === t)?._sum.amountMinor ?? 0n;
    const [held, available, nextRelease] = await Promise.all([
      this.prisma.presaleLedgerEntry.aggregate({
        where: { presaleId, availableAt: { gt: now }, type: { not: 'payout' } },
        _sum: { amountMinor: true },
      }),
      this.prisma.presaleLedgerEntry.aggregate({
        where: { presaleId, availableAt: { lte: now } },
        _sum: { amountMinor: true },
      }),
      this.prisma.presaleLedgerEntry.findFirst({
        where: { presaleId, availableAt: { gt: now } },
        orderBy: { availableAt: 'asc' },
        select: { availableAt: true },
      }),
    ]);
    return {
      gross: sum('sale'),
      commission: -(
        sum('commission') +
        sum('refund_commission') +
        sum('refund_commission_reversal')
      ),
      storeFee: -(sum('store_fee') + sum('refund_store_fee') + sum('refund_store_fee_reversal')),
      refunded: -(sum('refund') + sum('refund_reversal')),
      paid: -sum('payout'),
      net: rows.reduce((a, r) => a + (r.type === 'payout' ? 0n : (r._sum.amountMinor ?? 0n)), 0n),
      held: held._sum.amountMinor ?? 0n,
      available: available._sum.amountMinor ?? 0n,
      nextReleaseAt: nextRelease?.availableAt ?? null,
    };
  }
}
