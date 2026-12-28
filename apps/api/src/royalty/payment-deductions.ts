import type { BillingProvider } from '@prisma/client';
import type { PaymentFeeProvider, RevenueTaxMode } from '@zornavo/shared';

/** n/d ni eng yaqin butunga yaxlitlaydi (musbat sonlar). */
const divRound = (n: bigint, d: bigint) => (n + d / 2n) / d;

/**
 * To'lovdan 70/30 bo'linishidan oldin ushlanadigan komissiya va soliq.
 * - Provayder aniq summani yozgan bo'lsa (`feeMinor`/`taxMinor` > 0) — o'sha ishlatiladi.
 * - Komissiya to'liq summadan (qaytarishda to'lov tizimi uni odatda qaytarmaydi), soliq — qaytarilmagan qismidan.
 * - Ikkalasi birga qolgan summadan oshmaydi: sof daromad manfiy bo'lmaydi.
 * `promo` va `manual` (bank o'tkazmasi) to'lovlarida tizim komissiyasi yo'q.
 */
export function paymentDeductions(
  p: {
    provider: BillingProvider;
    amountMinor: bigint;
    refundedMinor: bigint;
    feeMinor: bigint;
    taxMinor: bigint;
  },
  fees: Partial<Record<PaymentFeeProvider, number>>,
  tax: { mode: RevenueTaxMode; bps: number },
): { feeMinor: bigint; taxMinor: bigint } {
  const net = p.amountMinor - p.refundedMinor;
  if (net <= 0n) return { feeMinor: 0n, taxMinor: 0n };
  const bps = BigInt(tax.bps);
  let taxMinor =
    p.taxMinor > 0n
      ? p.taxMinor
      : tax.mode === 'vat_included'
        ? divRound(net * bps, 10_000n + bps)
        : tax.mode === 'turnover'
          ? divRound(net * bps, 10_000n)
          : 0n;
  if (taxMinor > net) taxMinor = net;
  const feeBps = BigInt((fees as Record<string, number | undefined>)[p.provider] ?? 0);
  let feeMinor = p.feeMinor > 0n ? p.feeMinor : divRound(p.amountMinor * feeBps, 10_000n);
  if (feeMinor > net - taxMinor) feeMinor = net - taxMinor;
  return { feeMinor, taxMinor };
}
