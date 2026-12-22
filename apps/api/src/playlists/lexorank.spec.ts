import { between, evenRanks, fromKey, needsRebalance, ranksBetween, toKey } from './lexorank';

const sorted = (xs: string[]) => [...xs].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

describe('lexorank', () => {
  it('toKey/fromKey', () => {
    expect(fromKey(toKey(1))).toBe(1);
    expect(fromKey(toKey(123_456_789))).toBe(123_456_789);
    expect(toKey(1)).toBe('000001');
  });

  it('between har doim oraliqda va 0 bilan tugamaydi', () => {
    const cases: [string | null, string | null][] = [
      [null, null],
      [null, '000001'],
      ['000001', '000002'],
      ['000001', null],
      ['zzzzzz', null],
      ['A', 'B'],
      ['A', 'A1'],
      ['000001V', '000002'],
    ];
    for (const [a, b] of cases) {
      const m = between(a, b);
      if (a !== null) expect(m > a).toBe(true);
      if (b !== null) expect(m < b).toBe(true);
      expect(m.endsWith('0')).toBe(false);
    }
  });

  it('ikki qo\'shni orasiga ko\'p marta qo\'shish tartibni saqlaydi', () => {
    let lo = toKey(10);
    const hi = toKey(11);
    const seen = [lo, hi];
    for (let i = 0; i < 400; i++) {
      lo = between(lo, hi);
      seen.push(lo);
    }
    expect(sorted(seen)).toEqual([toKey(10), ...seen.slice(2), hi]);
    expect(needsRebalance(seen)).toBe(true);
  });

  it('ranksBetween: teng qadam va zich oraliq', () => {
    const a = ranksBetween(null, null, 5);
    expect(sorted(a)).toEqual(a);
    expect(a.every((x) => x.length === 6)).toBe(true);
    const b = ranksBetween(toKey(5), toKey(6), 10);
    expect(sorted(b)).toEqual(b);
    expect(b[0] > toKey(5) && b[9] < toKey(6)).toBe(true);
    const c = ranksBetween(a[4], null, 3);
    expect(c[0] > a[4]).toBe(true);
  });

  it('evenRanks: 10000 ta kalit 6 belgili va o\'sib boradi', () => {
    const r = evenRanks(10_000);
    expect(new Set(r).size).toBe(10_000);
    expect(sorted(r)).toEqual(r);
    expect(r.every((x) => x.length === 6)).toBe(true);
  });
});
