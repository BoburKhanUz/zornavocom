import { Injectable, Logger } from '@nestjs/common';
import { Prisma, type RevenueSource } from '@prisma/client';
import { Errors } from '../common/errors/app-exception';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { paymentDeductions } from './payment-deductions';
import { addMonths, billingMonths, sliceRevenue } from './royalty-calc';
import { monthOf } from './royalty-calculation.service';
import { tashkentMonth, tashkentMonthRange } from './royalty-rules';

/** Yillik tarif 12 oyga bo'linadi — oxirgi 12+ oy ichidagi to'lovlar shu oyga ulush berishi mumkin. */
const LOOKBACK_MONTHS = 24;

/**
 * Daromadni tan olish va royalti kirimlari:
 * 1) Muvaffaqiyatli obuna/reklama to'lovlari → `revenue_recognitions` bo'laklari (Toshkent oylari; yillik — 12 oy,
 *    qaytarilgan summa ayiriladi; to'lov tizimi komissiyasi va soliq — `payment_fees_bps`, `revenue_tax` bo'yicha).
 *    `(payment_id, period_month)` unikal — qayta ishga tushirish dublikat yaratmaydi.
 * 2) Davr oyi bo'laklari (hali kirimga bog'lanmagan) → bitta `royalty_revenue_inputs` qatori (manba bo'yicha).
 * Valyuta: hovuz faqat UZS. UZS bo'lmagan to'lov `metadata.fxRate` (CBU kursi) bilan, aks holda o'tkazib yuboriladi.
 */
@Injectable()
export class RevenueRecognitionService {
  private readonly logger = new Logger(RevenueRecognitionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  async recognizePayments(untilMonth: string): Promise<{ created: number; skipped: number }> {
    const from = tashkentMonthRange(addMonths(untilMonth, -LOOKBACK_MONTHS)).start;
    const to = tashkentMonthRange(untilMonth).end;
    const payments = await this.prisma.payment.findMany({
      where: {
        status: { in: ['succeeded', 'partially_refunded'] },
        purpose: { in: ['subscription', 'ad_campaign'] },
        paidAt: { gte: from, lt: to },
        revenueRecognitions: { none: {} },
      },
      include: { subscription: { include: { planPrice: true } } },
      orderBy: { id: 'asc' },
      take: 5000,
    });
    const [fees, tax] = await Promise.all([
      this.settings.get('payment_fees_bps'),
      this.settings.get('revenue_tax'),
    ]);
    let created = 0;
    let skipped = 0;
    for (const p of payments) {
      let fx = new Prisma.Decimal(1);
      if (p.currency !== 'UZS') {
        const raw = (p.metadata as { fxRate?: string | number } | null)?.fxRate;
        if (!raw || !(Number(raw) > 0)) {
          skipped++;
          this.logger.warn(
            { paymentId: p.id, currency: p.currency },
            "Kurs yo'q — daromad tan olinmadi",
          );
          continue;
        }
        fx = new Prisma.Decimal(raw);
      }
      const toUzs = (minor: bigint) =>
        BigInt(new Prisma.Decimal(minor.toString()).mul(fx).toFixed(0, Prisma.Decimal.ROUND_DOWN));
      const net = p.amountMinor - p.refundedMinor;
      if (net <= 0n) {
        skipped++;
        continue;
      }
      const cut = paymentDeductions(p, fees, tax);
      const months =
        p.purpose === 'subscription' && p.subscription?.planPrice
          ? billingMonths(p.subscription.planPrice.period, p.subscription.planPrice.intervalCount)
          : 1;
      const start = tashkentMonth(p.billingPeriodStart ?? p.paidAt ?? p.createdAt);
      const source: RevenueSource = p.purpose === 'ad_campaign' ? 'ads' : 'subscriptions';
      const slices = sliceRevenue({
        startMonth: start,
        months,
        grossMinor: toUzs(net),
        feesMinor: toUzs(cut.feeMinor),
        taxesMinor: toUzs(cut.taxMinor),
      });
      const orig = sliceRevenue({
        startMonth: start,
        months,
        grossMinor: net,
        feesMinor: 0n,
        taxesMinor: 0n,
      });
      const r = await this.prisma.revenueRecognition.createMany({
        data: slices.map((s, i) => ({
          paymentId: p.id,
          periodMonth: new Date(`${s.periodMonth}T00:00:00Z`),
          source,
          grossMinor: s.grossMinor,
          feesMinor: s.feesMinor,
          taxesMinor: s.taxesMinor,
          originalCurrency: p.currency,
          originalAmountMinor: orig[i].grossMinor,
          fxRate: fx,
        })),
        skipDuplicates: true,
      });
      created += r.count;
    }
    return { created, skipped };
  }

  /** Davr oyi uchun tan olingan (bog'lanmagan) bo'laklarni kirimga aylantiradi. */
  async syncPeriod(
    periodId: string,
    actorId: string | null,
  ): Promise<{ recognized: number; inputs: number }> {
    const period = await this.prisma.royaltyPeriod.findUnique({ where: { id: periodId } });
    if (!period) throw Errors.notFound('Davr topilmadi');
    if (!['open', 'calculated'].includes(period.status))
      throw Errors.conflict('PERIOD_LOCKED', 'Davr tasdiqlangan yoki yopilgan');
    const month = monthOf(period);
    const { created } = await this.recognizePayments(month);
    let inputs = 0;
    await this.prisma.$transaction(async (tx) => {
      const groups = await tx.revenueRecognition.groupBy({
        by: ['source'],
        where: { periodMonth: period.periodStart, royaltyInputId: null },
        _sum: { grossMinor: true, feesMinor: true, taxesMinor: true },
        _count: true,
      });
      for (const g of groups) {
        const input = await tx.royaltyRevenueInput.create({
          data: {
            periodId,
            source: g.source,
            description: `Tan olingan daromad (${g._count} bo'lak)`,
            grossMinor: g._sum.grossMinor ?? 0n,
            feesMinor: g._sum.feesMinor ?? 0n,
            taxesMinor: g._sum.taxesMinor ?? 0n,
            createdById: actorId,
          },
        });
        await tx.revenueRecognition.updateMany({
          where: { periodMonth: period.periodStart, royaltyInputId: null, source: g.source },
          data: { royaltyInputId: input.id },
        });
        inputs++;
      }
    });
    return { recognized: created, inputs };
  }

  async addManualInput(
    periodId: string,
    input: {
      source: RevenueSource;
      description: string;
      grossMinor: bigint;
      feesMinor: bigint;
      taxesMinor: bigint;
      originalCurrency: string;
      originalAmountMinor: bigint | null;
      fxRate: string;
    },
    actorId: string,
  ) {
    const period = await this.prisma.royaltyPeriod.findUnique({ where: { id: periodId } });
    if (!period) throw Errors.notFound('Davr topilmadi');
    if (!['open', 'calculated'].includes(period.status))
      throw Errors.conflict('PERIOD_LOCKED', 'Davr tasdiqlangan yoki yopilgan');
    return this.prisma.royaltyRevenueInput.create({
      data: { periodId, ...input, fxRate: new Prisma.Decimal(input.fxRate), createdById: actorId },
    });
  }
}
