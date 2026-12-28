import { lastWeek, playsText } from './artist-weekly';

const iso = (d: Date) => d.toISOString().slice(0, 10);

describe("san'atkor haftalik hisoboti", () => {
  it('oldingi to`liq hafta: dushanba–yakshanba, Toshkent vaqti', () => {
    const w = lastWeek(new Date('2026-12-28T05:10:00Z')); // dushanba 10:10
    expect([iso(w.prev), iso(w.from), iso(w.to)]).toEqual([
      '2026-12-14',
      '2026-12-21',
      '2026-12-28',
    ]);
    // Yakshanba 23:30 UTC — Toshkentda allaqachon dushanba.
    expect(iso(lastWeek(new Date('2026-12-27T23:30:00Z')).to)).toBe('2026-12-28');
    // Kechikkan qayta urinish (payshanba) ham o'sha haftani oladi.
    expect(iso(lastWeek(new Date('2026-12-31T05:00:00Z')).from)).toBe('2026-12-21');
  });
  it('o`sish foizi faqat ishonchli solishtirishda', () => {
    expect(playsText(1240, 1000)).toBe('1\u00a0240 (+24%)');
    expect(playsText(90, 100)).toBe('90 (−10%)');
    expect(playsText(100, 100)).toBe('100 (0%)');
    expect(playsText(50, 3)).toBe('50');
  });
});
