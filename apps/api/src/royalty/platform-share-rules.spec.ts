import { earliestRaiseMonth, planStandardChange, rateAt } from './platform-share-rules';

const base = [{ month: '2020-01-01', shareBps: 3000 }];

describe('platforma ulushi: oldindan xabar muddati', () => {
  it('30 kun toʻlmagan oy oʻtkazib yuboriladi (Toshkent vaqti)', () => {
    const at = (iso: string) => earliestRaiseMonth(new Date(iso), 30);
    expect(at('2026-12-30T10:00:00Z')).toBe('2027-02-01');
    // E'lon kuni kirmaydi: 1-yanvar 23:59 da e'lon — 2..31-yanvar 30 kun; 2-yanvarda e'lon — yetmaydi
    expect(at('2027-01-01T18:59:59Z')).toBe('2027-02-01');
    expect(at('2027-01-01T19:00:00Z')).toBe('2027-03-01');
    // Fevral 28 kun: 1-fevralda e'lon qilinsa mart ham yetmaydi
    expect(at('2027-02-01T00:00:00Z')).toBe('2027-04-01');
    expect(earliestRaiseMonth(new Date('2026-12-30T10:00:00Z'), 60)).toBe('2027-03-01');
  });

  it('oshirish faqat muddatdan keyin, kamaytirish — darhol', () => {
    expect(planStandardChange(base, 4000, '2026-12-01', '2027-02-01')).toEqual([
      { month: '2027-02-01', shareBps: 4000, prevBps: 3000 },
    ]);
    expect(planStandardChange(base, 2000, '2026-12-01', '2027-02-01')).toEqual([
      { month: '2026-12-01', shareBps: 2000, prevBps: 3000 },
    ]);
    expect(planStandardChange(base, 3000, '2026-12-01', '2027-02-01')).toEqual([]);
  });

  it('avval eʼlon qilingan oshirish: yana oshsa saqlanadi, kamaysa yoki bekor boʻlsa darhol tushadi', () => {
    const planned = [...base, { month: '2027-02-01', shareBps: 4000 }];
    expect(planStandardChange(planned, 4500, '2027-01-01', '2027-03-01')).toEqual([
      { month: '2027-03-01', shareBps: 4500, prevBps: 4000 },
    ]);
    expect(planStandardChange(planned, 3500, '2027-01-01', '2027-03-01')).toEqual([
      { month: '2027-02-01', shareBps: 3500, prevBps: 4000 },
    ]);
    expect(planStandardChange(planned, 3000, '2027-01-01', '2027-03-01')).toEqual([
      { month: '2027-02-01', shareBps: 3000, prevBps: 4000 },
    ]);
  });

  it('pasaytirib, keyin qaytarish ham oshirish hisoblanadi', () => {
    const low = [...base, { month: '2027-01-01', shareBps: 2000 }];
    expect(planStandardChange(low, 3000, '2027-01-01', '2027-03-01')).toEqual([
      { month: '2027-03-01', shareBps: 3000, prevBps: 2000 },
    ]);
  });

  it('rateAt', () => {
    expect(rateAt([], '2027-01-01')).toBeNull();
    expect(rateAt([...base, { month: '2027-02-01', shareBps: 1 }], '2027-01-01')).toBe(3000);
  });
});
