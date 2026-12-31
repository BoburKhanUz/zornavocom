import { describe, expect, it } from 'vitest';
import { parseSharePercent, shareMonths } from './platform-share';

describe('parseSharePercent', () => {
  it('butun, vergulli va nuqtali foiz', () => {
    expect(['0', '20', ' 12,5 ', '33.33', '100'].map(parseSharePercent)).toEqual([
      0, 2000, 1250, 3333, 10_000,
    ]);
  });
  it("noto'g'ri qiymat — null", () => {
    expect(['', '-5', '101', '12.345', 'abc', '1e2'].map(parseSharePercent)).toEqual(
      Array(6).fill(null),
    );
  });
});

describe('shareMonths', () => {
  it('oshirish — xabar muddati tugagan oydan, kamaytirish — joriy oydan ham (yil almashadi)', () => {
    expect(shareMonths('2026-12', true, '2027-02')).toEqual(['2027-02', '2027-03', '2027-04']);
    expect(shareMonths('2026-12', false, '2027-02')).toEqual([
      '2027-01',
      '2027-02',
      '2027-03',
      '2026-12',
    ]);
  });
});
