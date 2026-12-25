import {
  isoDate,
  lastCompletePeriod,
  parseIsoDate,
  periodContaining,
  previousPeriod,
} from './chart-period';

describe('chart davrlari', () => {
  const d = parseIsoDate('2026-12-23'); // chorshanba

  it('davr chegaralari (UTC, inclusive)', () => {
    expect(periodContaining('daily', d)).toEqual({ start: d, end: d });
    const w = periodContaining('weekly', d);
    expect([isoDate(w.start), isoDate(w.end)]).toEqual(['2026-12-21', '2026-12-27']);
    const m = periodContaining('monthly', d);
    expect([isoDate(m.start), isoDate(m.end)]).toEqual(['2026-12-01', '2026-12-31']);
  });

  it("oxirgi to'liq davr", () => {
    const now = new Date('2026-12-23T10:00:00Z');
    expect(isoDate(lastCompletePeriod('daily', now).start)).toBe('2026-12-22');
    expect(isoDate(lastCompletePeriod('weekly', now).start)).toBe('2026-12-14');
    expect(isoDate(lastCompletePeriod('monthly', now).start)).toBe('2026-11-01');
    expect(isoDate(lastCompletePeriod('monthly', now).end)).toBe('2026-11-30');
  });

  it("oldingi davr va noto'g'ri sana", () => {
    expect(isoDate(previousPeriod('weekly', parseIsoDate('2026-12-21')).start)).toBe('2026-12-14');
    expect(isoDate(previousPeriod('monthly', parseIsoDate('2026-03-01')).start)).toBe('2026-02-01');
    expect(() => parseIsoDate('2026-02-30')).toThrow();
  });
});
