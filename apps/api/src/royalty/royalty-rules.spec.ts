import {
  attributePlay,
  invalidSplitTracks,
  proRata,
  tashkentMonth,
  tashkentMonthRange,
} from './royalty-rules';

describe('royalty rules', () => {
  it("Toshkent oyi: UTC 19:00 dan keyin keyingi kunga o'tadi", () => {
    expect(tashkentMonth(new Date('2026-11-30T18:59:59Z'))).toBe('2026-11-01');
    expect(tashkentMonth(new Date('2026-11-30T19:00:00Z'))).toBe('2026-12-01');
    expect(tashkentMonthRange('2026-12-01')).toEqual({
      start: new Date('2026-11-30T19:00:00Z'),
      end: new Date('2026-12-31T19:00:00Z'),
    });
    expect(tashkentMonthRange('2026-12-01').end).toEqual(tashkentMonthRange('2027-01-01').start);
  });

  it('yopilgan davrdan keyin kelgan hodisa keyingi ochiq davrga (late)', () => {
    const periods = [
      { month: '2026-10-01', closedAt: new Date('2026-11-05T00:00:00Z') },
      { month: '2026-11-01', closedAt: new Date('2026-12-05T00:00:00Z') },
    ];
    const occurred = new Date('2026-10-31T10:00:00Z');
    expect(attributePlay(occurred, new Date('2026-11-01T00:00:00Z'), periods)).toEqual({
      month: '2026-10-01',
      late: false,
    });
    expect(attributePlay(occurred, new Date('2026-11-06T00:00:00Z'), periods)).toEqual({
      month: '2026-11-01',
      late: true,
    });
    expect(attributePlay(occurred, new Date('2026-12-06T00:00:00Z'), periods)).toEqual({
      month: '2026-12-01',
      late: true,
    });
  });

  it("split yig'indisi 10000 bo'lishi shart, oynalar almashishi hisobga olinadi", () => {
    const from = new Date('2026-12-01T00:00:00Z');
    const to = new Date('2027-01-01T00:00:00Z');
    const mid = new Date('2026-12-15T00:00:00Z');
    const ok = [
      { trackId: 'a', shareBps: 10_000, validFrom: new Date('2026-01-01'), validTo: mid },
      { trackId: 'a', shareBps: 6_000, validFrom: mid, validTo: null },
      { trackId: 'a', shareBps: 4_000, validFrom: mid, validTo: null },
    ];
    expect(invalidSplitTracks(ok, from, to)).toEqual([]);
    const bad = [
      ...ok,
      { trackId: 'b', shareBps: 5_000, validFrom: new Date('2026-01-01'), validTo: null },
    ];
    expect(invalidSplitTracks(bad, from, to)).toEqual(['b']);
  });

  it('pro-rata: butun sonli, qoldiq alohida', () => {
    const { amounts, remainder } = proRata(
      100n,
      new Map([
        ['x', 1n],
        ['y', 2n],
      ]),
    );
    expect(amounts.get('x')).toBe(33n);
    expect(amounts.get('y')).toBe(66n);
    expect(remainder).toBe(1n);
  });
});
