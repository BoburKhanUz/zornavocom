import {
  addMonths,
  billingMonths,
  calculateRoyalties,
  canonicalJson,
  computeInputsHash,
  largestRemainder,
  poolFromNet,
  resultFingerprint,
  RoyaltyCalcError,
  sliceRevenue,
  type PlaySegment,
  type RoyaltyConfigSnapshot,
  type TrackPlayTotals,
} from './royalty-calc';
import { playWindowsFor } from './royalty-rules';

const cfg: RoyaltyConfigSnapshot = {
  platformShareBps: 3000,
  minPlaySeconds: 30,
  fraudRulesVersion: 'test',
  splitSource: 'track_rights_splits',
  rounding: 'largest_remainder',
  cutoffAt: '2027-01-02T00:00:00.000Z',
};
const rev = (id: string, gross: bigint, fees = 0n, taxes = 0n) => ({
  id,
  source: 'subscriptions',
  grossMinor: gross,
  feesMinor: fees,
  taxesMinor: taxes,
});
const T = (
  trackId: string,
  counted: number,
  held = 0,
  excluded = 0,
  premium = 0,
): TrackPlayTotals => ({
  trackId,
  counted: BigInt(counted),
  held: BigInt(held),
  excluded: BigInt(excluded),
  premium: BigInt(premium),
});
const S = (
  trackId: string,
  holder: string,
  plays: number,
  opts: Partial<PlaySegment> = {},
): PlaySegment => ({
  trackId,
  splitId: null,
  holderType: holder.startsWith('L') ? 'label' : 'artist',
  holderId: holder,
  shareBps: 10_000,
  holdId: null,
  plays: BigInt(plays),
  premium: 0n,
  ...opts,
});
const sumAll = (r: ReturnType<typeof calculateRoyalties>) =>
  r.statements.reduce((a, s) => a + s.amountMinor + s.heldAmountMinor, 0n);

describe('largestRemainder', () => {
  it("yig'indi aniq total, qoldiq eng katta qoldiqqa, teng bo'lsa kalit bo'yicha", () => {
    const r = largestRemainder(100n, [
      { key: 'b', weight: 1n },
      { key: 'a', weight: 1n },
      { key: 'c', weight: 1n },
    ]);
    expect([...r.values()].reduce((a, b) => a + b, 0n)).toBe(100n);
    expect(r.get('a')).toBe(34n); // teng qoldiq — 'a' birinchi
    expect(r.get('b')).toBe(33n);
    expect(r.get('c')).toBe(33n);
  });

  it("kirish tartibi natijaga ta'sir qilmaydi", () => {
    const w = Array.from({ length: 50 }, (_, i) => ({
      key: `k${i}`,
      weight: BigInt((i * 7919) % 101),
    }));
    const a = largestRemainder(1_000_003n, w);
    const b = largestRemainder(1_000_003n, [...w].reverse());
    expect(canonicalJson(a)).toBe(canonicalJson(b));
    expect([...a.values()].reduce((x, y) => x + y, 0n)).toBe(1_000_003n);
  });

  it("og'irliklar 0 — hammasi 0; manfiy — xato", () => {
    expect([...largestRemainder(10n, [{ key: 'a', weight: 0n }]).values()]).toEqual([0n]);
    expect(() => largestRemainder(10n, [{ key: 'a', weight: -1n }])).toThrow();
    expect(() => largestRemainder(-1n, [])).toThrow();
  });
});

describe('poolFromNet', () => {
  it('platforma ulushi pastga yaxlitlanadi, hovuz = qolgani', () => {
    expect(poolFromNet(1_000_001n, 3000)).toEqual({ platformShare: 300_000n, pool: 700_001n });
    expect(poolFromNet(0n, 3000)).toEqual({ platformShare: 0n, pool: 0n });
  });
  it("manfiy sof daromad va noto'g'ri bps — xato", () => {
    expect(() => poolFromNet(-1n, 3000)).toThrow(RoyaltyCalcError);
    expect(() => poolFromNet(1n, 10_001)).toThrow(RoyaltyCalcError);
  });
});

describe('calculateRoyalties', () => {
  it("oddiy pro-rata: sof daromad (komissiya va soliqsiz), hovuz to'liq taqsimlanadi", () => {
    const r = calculateRoyalties({
      config: cfg,
      revenue: [rev('r1', 1_100_000n, 50_000n, 50_000n)],
      tracks: [T('t1', 2), T('t2', 1)],
      segments: [S('t1', 'A1', 2), S('t2', 'A2', 1)],
    });
    expect(r.netRevenueMinor).toBe(1_000_000n);
    expect(r.platformShareMinor).toBe(300_000n);
    expect(r.poolMinor).toBe(700_000n);
    expect(r.tracks.map((t) => t.amountMinor)).toEqual([466_667n, 233_333n]);
    expect(r.roundingRemainderMinor).toBe(0n);
    expect(sumAll(r)).toBe(700_000n);
    expect(r.statements.find((s) => s.holderId === 'A1')!.sharePpm).toBe(666_667);
  });

  describe('alohida platforma ulushi', () => {
    const input = {
      revenue: [rev('r', 1_000_003n)],
      tracks: [T('t1', 3), T('t2', 2, 1), T('t3', 1)],
      segments: [
        S('t1', 'A1', 3),
        S('t2', 'A2', 2, { splitId: 's1', shareBps: 6000 }),
        S('t2', 'A1', 2, { splitId: 's2', shareBps: 4000 }),
        S('t2', 'A2', 1, { splitId: 's1', shareBps: 6000, holdId: 'h' }),
        S('t2', 'A1', 1, { splitId: 's2', shareBps: 4000, holdId: 'h' }),
        S('t3', 'A3', 1),
      ],
    };
    const of = (r: ReturnType<typeof calculateRoyalties>, id: string) =>
      r.statements.find((s) => s.holderId === id)!;
    const std = calculateRoyalties({ config: { platformShareBps: 3000 }, ...input });

    it("20% va 40%: farq faqat platforma ulushidan, boshqalar o'zgarmaydi, Σ = sof daromad", () => {
      for (const bps of [0, 2000, 4000, 10_000]) {
        const r = calculateRoyalties({
          config: {
            platformShareBps: 3000,
            holderShares: [{ holderType: 'artist', holderId: 'A1', shareBps: bps }],
          },
          ...input,
        });
        const total = of(r, 'A1').amountMinor + of(r, 'A1').heldAmountMinor;
        // A1 ulushi: (3 + 3×0.4) / 7 = 0.6 → 600 001,8 × (1 − ulush)
        const want = (600_001.8 * (10_000 - bps)) / 10_000;
        expect(Math.abs(Number(total) - want)).toBeLessThanOrEqual(4);
        expect(of(r, 'A1').platformShareBps).toBe(bps);
        for (const id of ['A2', 'A3'])
          expect(of(r, id)).toMatchObject({
            amountMinor: of(std, id).amountMinor,
            heldAmountMinor: of(std, id).heldAmountMinor,
            platformShareBps: 3000,
          });
        expect(sumAll(r)).toBe(r.poolMinor);
        expect(r.poolMinor + r.platformShareMinor).toBe(1_000_003n);
        expect(r.roundingRemainderMinor).toBe(0n);
        expect(r.tracks.reduce((a, t) => a + t.amountMinor, 0n)).toBe(r.poolMinor);
        const held = of(r, 'A1');
        expect([...held.holdAmounts.values()].reduce((a, b) => a + b, 0n)).toBe(
          held.heldAmountMinor,
        );
      }
    });

    it("standartga teng ulush natijani o'zgartirmaydi; platforma ulushi hech qachon manfiy emas", () => {
      const same = calculateRoyalties({
        config: {
          platformShareBps: 3000,
          holderShares: [{ holderType: 'artist', holderId: 'A1', shareBps: 3000 }],
        },
        ...input,
      });
      expect(resultFingerprint(same)).toBe(resultFingerprint(std));
      for (let n = 0n; n < 40n; n++) {
        const r = calculateRoyalties({
          config: {
            platformShareBps: 1,
            holderShares: ['A1', 'A2'].map((holderId) => ({
              holderType: 'artist' as const,
              holderId,
              shareBps: 0,
            })),
          },
          ...input,
          revenue: [rev('r', n)],
        });
        expect(r.platformShareMinor >= 0n).toBe(true);
        expect(r.poolMinor + r.platformShareMinor).toBe(n);
        expect(sumAll(r)).toBe(r.poolMinor);
      }
    });

    it('chegaradan tashqari ulush — xato', () => {
      expect(() =>
        calculateRoyalties({
          config: {
            platformShareBps: 3000,
            holderShares: [{ holderType: 'artist', holderId: 'A1', shareBps: 10_001 }],
          },
          ...input,
        }),
      ).toThrow(RoyaltyCalcError);
    });
  });

  it("ko'p leybl split: trek ulushlari bo'yicha, yaxlitlash bilan ham yig'indi = trek summasi", () => {
    const r = calculateRoyalties({
      config: { platformShareBps: 0 },
      revenue: [rev('r', 1001n)],
      tracks: [T('t1', 3)],
      segments: [
        S('t1', 'L1', 3, { splitId: 's1', shareBps: 3333 }),
        S('t1', 'L2', 3, { splitId: 's2', shareBps: 3333 }),
        S('t1', 'A1', 3, { splitId: 's3', shareBps: 3334 }),
      ],
    });
    const by = Object.fromEntries(r.statements.map((s) => [s.holderId, s.amountMinor]));
    // 1001×3334/10000 = 333.73 (eng katta qoldiq +1), 333.63 × 2 (teng qoldiq — kalit tartibi: s1 < s2)
    expect(by).toEqual({ A1: 334n, L1: 334n, L2: 333n });
    expect(sumAll(r)).toBe(1001n);
    expect(r.statements.find((s) => s.holderId === 'L1')!.lines[0]).toMatchObject({
      splitId: 's1',
      shareBps: 3333,
      countedPlays: 3n,
    });
  });

  it("split oynasi o'zgaradi: davr ichida leybl almashsa, har oyna o'z tinglashlari bilan; snapshot egasi — split yo'q joyda", () => {
    // t1: 4 tinglash L1 split oynasida (100%), 6 tasi yangi oynada L1 50% + L2 50%. t2: split yo'q → snapshot A9.
    const r = calculateRoyalties({
      config: { platformShareBps: 0 },
      revenue: [rev('r', 2000n)],
      tracks: [T('t1', 10), T('t2', 10)],
      segments: [
        S('t1', 'L1', 4, { splitId: 'old' }),
        S('t1', 'L1', 6, { splitId: 'n1', shareBps: 5000 }),
        S('t1', 'L2', 6, { splitId: 'n2', shareBps: 5000 }),
        S('t2', 'A9', 10),
      ],
    });
    const by = Object.fromEntries(r.statements.map((s) => [s.holderId, s.amountMinor]));
    expect(by).toEqual({ A9: 1000n, L1: 700n, L2: 300n });
    const l1 = r.statements.find((s) => s.holderId === 'L1')!;
    expect(l1.lines.map((l) => [l.splitId, l.amountMinor])).toEqual([
      ['n1', 300n],
      ['old', 400n],
    ]);
    expect(r.statements.find((s) => s.holderId === 'A9')!.lines[0].splitId).toBeNull();
  });

  it("hold: maxrajda bor, summasi escrow (heldAmount), hold bo'yicha taqsimlanadi", () => {
    const r = calculateRoyalties({
      config: { platformShareBps: 0 },
      revenue: [rev('r', 1000n)],
      tracks: [T('t1', 6, 4), T('t2', 10)],
      segments: [
        S('t1', 'A1', 6),
        S('t1', 'A1', 3, { holdId: 'h1' }),
        S('t1', 'A1', 1, { holdId: 'h2' }),
        S('t2', 'A2', 10),
      ],
    });
    expect(r.totalCountedPlays).toBe(16n);
    expect(r.totalHeldPlays).toBe(4n);
    const a1 = r.statements.find((s) => s.holderId === 'A1')!;
    expect(a1.amountMinor).toBe(300n);
    expect(a1.heldAmountMinor).toBe(200n);
    expect(Object.fromEntries(a1.holdAmounts)).toEqual({ h1: 150n, h2: 50n });
    expect(a1.lines[0]).toMatchObject({
      countedPlays: 6n,
      heldPlays: 4n,
      amountMinor: 300n,
      heldAmountMinor: 200n,
    });
    expect(sumAll(r)).toBe(1000n);
  });

  it('fraud/qisqa (excluded) tinglashlar maxrajga kirmaydi', () => {
    const base = { config: { platformShareBps: 0 }, revenue: [rev('r', 900n)] };
    const withExcluded = calculateRoyalties({
      ...base,
      tracks: [T('t1', 1, 0, 1000), T('t2', 2)],
      segments: [S('t1', 'A1', 1), S('t2', 'A2', 2)],
    });
    expect(withExcluded.tracks.map((t) => t.amountMinor)).toEqual([300n, 600n]);
    expect(withExcluded.tracks[0].excluded).toBe(1000n);
  });

  it('T = 0: hech kimga taqsimlanmaydi, butun hovuz qoldiqda', () => {
    const r = calculateRoyalties({
      config: cfg,
      revenue: [rev('r', 1000n)],
      tracks: [T('t1', 0, 0, 5)],
      segments: [],
    });
    expect(r.roundingRemainderMinor).toBe(700n);
    expect(r.statements).toEqual([]);
  });

  it('bepul rejim (daromad 0): summalar 0, tinglashlar hisoblanadi', () => {
    const r = calculateRoyalties({
      config: cfg,
      revenue: [],
      tracks: [T('t1', 5)],
      segments: [S('t1', 'A1', 5)],
    });
    expect(r.poolMinor).toBe(0n);
    expect(r.statements[0]).toMatchObject({ countedPlays: 5n, amountMinor: 0n, sharePpm: 0 });
  });

  it("split qoplamasi to'liq emas (yig'indi ≠ 10000) — SPLIT_COVERAGE", () => {
    expect(() =>
      calculateRoyalties({
        config: cfg,
        revenue: [rev('r', 10n)],
        tracks: [T('t1', 2)],
        segments: [S('t1', 'L1', 2, { splitId: 's', shareBps: 6000 })],
      }),
    ).toThrow(expect.objectContaining({ code: 'SPLIT_COVERAGE', details: { trackIds: ['t1'] } }));
    expect(() =>
      calculateRoyalties({ config: cfg, revenue: [], tracks: [], segments: [S('t9', 'A', 1)] }),
    ).toThrow(expect.objectContaining({ code: 'SPLIT_COVERAGE' }));
    expect(() =>
      calculateRoyalties({
        config: cfg,
        revenue: [],
        tracks: [T('t', 1)],
        segments: [S('t', 'A', 1, { shareBps: 0 })],
      }),
    ).toThrow(expect.objectContaining({ code: 'INVALID_SHARE' }));
  });

  it("katta fixture: yig'indi hovuzga aniq teng, determinizm (aralashtirilgan kirish → bir xil natija)", () => {
    const tracks: TrackPlayTotals[] = [];
    const segments: PlaySegment[] = [];
    for (let i = 0; i < 300; i++) {
      const counted = (i * 7919) % 997;
      const held = i % 11 === 0 ? (i * 31) % 17 : 0;
      tracks.push(T(`t${String(i).padStart(3, '0')}`, counted, held, i % 5, counted >> 1));
      if (i % 3 === 0) {
        // 3 ta leybl/artist split'i
        for (const [h, bps] of [
          ['L1', 5000],
          ['L2', 3000],
          [`A${i}`, 2000],
        ] as const) {
          segments.push(
            S(`t${String(i).padStart(3, '0')}`, h, counted, {
              splitId: `s${i}${h}`,
              shareBps: bps,
            }),
          );
          if (held)
            segments.push(
              S(`t${String(i).padStart(3, '0')}`, h, held, {
                splitId: `s${i}${h}`,
                shareBps: bps,
                holdId: `h${i}`,
              }),
            );
        }
      } else {
        segments.push(S(`t${String(i).padStart(3, '0')}`, `A${i % 40}`, counted));
        if (held)
          segments.push(
            S(`t${String(i).padStart(3, '0')}`, `A${i % 40}`, held, { holdId: `h${i}` }),
          );
      }
    }
    const revenue = [rev('a', 987_654_321n, 12_345n, 678n), rev('b', 1_234_567n), rev('c', 3n)];
    const r1 = calculateRoyalties({ config: cfg, revenue, tracks, segments });
    const shuffled = <X>(a: X[]) =>
      a
        .map((x, i) => ({ x, k: (i * 2654435761) % 4294967296 }))
        .sort((p, q) => p.k - q.k)
        .map((p) => p.x);
    const r2 = calculateRoyalties({
      config: cfg,
      revenue: shuffled(revenue),
      tracks: shuffled(tracks),
      segments: shuffled(segments),
    });
    expect(resultFingerprint(r1)).toBe(resultFingerprint(r2));
    expect(sumAll(r1)).toBe(r1.poolMinor);
    expect(r1.roundingRemainderMinor).toBe(0n);
    expect(r1.tracks.reduce((a, t) => a + t.amountMinor, 0n)).toBe(r1.poolMinor);
    for (const st of r1.statements) {
      expect(st.lines.reduce((a, l) => a + l.amountMinor, 0n)).toBe(st.amountMinor);
      expect(st.lines.reduce((a, l) => a + l.heldAmountMinor, 0n)).toBe(st.heldAmountMinor);
      expect([...st.holdAmounts.values()].reduce((a, b) => a + b, 0n)).toBe(st.heldAmountMinor);
    }
  });
});

describe('computeInputsHash', () => {
  const base = {
    month: '2026-12-01',
    config: cfg,
    revenue: [rev('r1', 10n), rev('r2', 20n)],
    holds: [{ id: 'h', trackId: 't', validFrom: new Date('2026-12-01'), validTo: null }],
    splits: [],
    maxReceivedAt: new Date('2026-12-31T10:00:00Z'),
    tracks: [T('t', 1)],
    segments: [S('t', 'A', 1)],
  };
  it("tartibga bog'liq emas, cutoff xeshga kirmaydi, kirim o'zgarsa xesh o'zgaradi", () => {
    const h = computeInputsHash(base);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(
      computeInputsHash({
        ...base,
        revenue: [...base.revenue].reverse(),
        config: { ...cfg, cutoffAt: 'x' },
      }),
    ).toBe(h);
    expect(computeInputsHash({ ...base, revenue: [rev('r1', 11n), rev('r2', 20n)] })).not.toBe(h);
    expect(
      computeInputsHash({ ...base, maxReceivedAt: new Date('2026-12-31T10:00:01Z') }),
    ).not.toBe(h);
    expect(computeInputsHash({ ...base, config: { ...cfg, minPlaySeconds: 31 } })).not.toBe(h);
  });
});

describe('daromadni tan olish', () => {
  it("yillik tarif 12 oyga, yig'indi aniq, qoldiq birinchi oylarga; yil o'tishi", () => {
    const s = sliceRevenue({
      startMonth: '2026-11-01',
      months: 12,
      grossMinor: 34_900_00n + 7n,
      feesMinor: 13n,
      taxesMinor: 0n,
    });
    expect(s).toHaveLength(12);
    expect(s[0].periodMonth).toBe('2026-11-01');
    expect(s[2].periodMonth).toBe('2027-01-01');
    expect(s[11].periodMonth).toBe('2027-10-01');
    expect(s.reduce((a, x) => a + x.grossMinor, 0n)).toBe(34_900_07n);
    expect(s.reduce((a, x) => a + x.feesMinor, 0n)).toBe(13n);
    expect(s[0].grossMinor - s[11].grossMinor).toBeLessThanOrEqual(1n);
  });
  it('billing davri → oylar', () => {
    expect(billingMonths('month', 1)).toBe(1);
    expect(billingMonths('month', 3)).toBe(3);
    expect(billingMonths('year', 1)).toBe(12);
    expect(billingMonths('week', 1)).toBe(1);
    expect(addMonths('2026-12-01', 1)).toBe('2027-01-01');
    expect(addMonths('2027-01-01', -1)).toBe('2026-12-01');
  });
});

describe('playWindowsFor (kechikkan hodisalar)', () => {
  it("o'z oyi + oldingi yopilgan oydan kechikib kelganlar", () => {
    const periods = [
      { month: '2026-10-01', closedAt: new Date('2026-11-05T00:00:00Z') },
      { month: '2026-11-01', closedAt: new Date('2026-12-05T00:00:00Z') },
      { month: '2026-12-01', closedAt: null },
    ];
    const w = playWindowsFor('2026-12-01', periods);
    expect(w.map((x) => [x.month, x.late, x.receivedAfter?.toISOString() ?? null])).toEqual([
      ['2026-12-01', false, null],
      ['2026-11-01', true, '2026-12-05T00:00:00.000Z'],
      ['2026-10-01', true, '2026-12-05T00:00:00.000Z'],
    ]);
    // Noyabr oynasi: oktyabr yopilgandan keyin kelgan, noyabr yopilishigacha kelgan oktyabr hodisalari.
    const nov = playWindowsFor('2026-11-01', periods);
    expect(nov[0].receivedAtOrBefore?.toISOString()).toBe('2026-12-05T00:00:00.000Z');
    expect(nov[1]).toMatchObject({ month: '2026-10-01', late: true });
    expect(nov[1].receivedAfter?.toISOString()).toBe('2026-11-05T00:00:00.000Z');
  });
  it("oraliq oy yopilmagan bo'lsa eski oy hodisalari shu oraliq oyga tushadi", () => {
    const periods = [{ month: '2026-10-01', closedAt: new Date('2026-11-05T00:00:00Z') }];
    expect(playWindowsFor('2026-12-01', periods).map((x) => x.month)).toEqual(['2026-12-01']);
  });
});
