import { paymentDeductions } from './payment-deductions';

const pay = (o: Partial<Parameters<typeof paymentDeductions>[0]> = {}) => ({
  provider: 'click' as const,
  amountMinor: 3_000_000n, // 30 000 so'm
  refundedMinor: 0n,
  feeMinor: 0n,
  taxMinor: 0n,
  ...o,
});
const vat = { mode: 'vat_included' as const, bps: 1200 };

describe('paymentDeductions', () => {
  it('QQS narx ichida 12% + komissiya 2%', () => {
    expect(paymentDeductions(pay(), { click: 200 }, vat)).toEqual({
      feeMinor: 60_000n,
      taxMinor: 321_429n,
    });
  });
  it('aylanma soligʻi 4%; sozlanmagan — nol', () => {
    expect(paymentDeductions(pay(), {}, { mode: 'turnover', bps: 400 })).toEqual({
      feeMinor: 0n,
      taxMinor: 120_000n,
    });
    expect(paymentDeductions(pay(), {}, { mode: 'none', bps: 1200 })).toEqual({
      feeMinor: 0n,
      taxMinor: 0n,
    });
  });
  it('har provayderning oʻz foizi; bank oʻtkazmasida komissiya yoʻq', () => {
    const fees = { click: 200, payme: 150 };
    const none = { mode: 'none' as const, bps: 0 };
    expect(paymentDeductions(pay({ provider: 'payme' }), fees, none).feeMinor).toBe(45_000n);
    expect(paymentDeductions(pay({ provider: 'manual' }), fees, none).feeMinor).toBe(0n);
  });
  it('qisman qaytarish: soliq qolganidan, komissiya toʻliq summadan, jami qolganidan oshmaydi', () => {
    expect(paymentDeductions(pay({ refundedMinor: 1_500_000n }), { click: 200 }, vat)).toEqual({
      feeMinor: 60_000n,
      taxMinor: 160_714n,
    });
    const r = paymentDeductions(pay({ refundedMinor: 2_999_900n }), { click: 5000 }, vat);
    expect(r.feeMinor + r.taxMinor).toBe(100n);
    expect(paymentDeductions(pay({ refundedMinor: 3_000_000n }), { click: 200 }, vat)).toEqual({
      feeMinor: 0n,
      taxMinor: 0n,
    });
  });
  it('provayder aniq yozgan summa ustun', () => {
    expect(paymentDeductions(pay({ feeMinor: 777n, taxMinor: 55n }), { click: 200 }, vat)).toEqual({
      feeMinor: 777n,
      taxMinor: 55n,
    });
  });
});
