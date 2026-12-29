import { describe, expect, it } from 'vitest';
import type { ReleaseDetail } from '@zornavo/shared';
import { formFromRelease, releasePatch } from './api-ext/catalog-edit';
import { equalShares, sharesOk, toShares } from './roster';

const a = { id: 'a', name: 'A' };
const b = { id: 'b', name: 'B' };
const c = { id: 'c', name: 'C' };
const with2 = (x: string, y: string) => ({
  artists: [
    { ...a, percent: x },
    { ...b, percent: y },
  ],
});

describe('daromad foizi', () => {
  it('teng boʻlinadi va yigʻindi doim aniq 100', () => {
    expect(equalShares([a, b]).map((x) => x.percent)).toEqual(['50', '50']);
    const three = { artists: equalShares([a, b, c]) };
    expect(three.artists.map((x) => x.percent)).toEqual(['33,34', '33,33', '33,33']);
    for (let n = 1; n <= 11; n++) {
      const list = equalShares(Array.from({ length: n }, (_, i) => ({ id: `${i}`, name: '' })));
      expect(sharesOk({ artists: list })).toBe(true);
    }
  });
  it('yigʻindi 100 boʻlmasa yoki son boʻlmasa saqlanmaydi', () => {
    expect(sharesOk(with2('60', '40'))).toBe(true);
    expect(sharesOk(with2('33.33', '66,67'))).toBe(true);
    for (const [x, y] of [
      ['60', '30'],
      ['', '100'],
      ['-10', '110'],
      ['abc', '50'],
      ['33,333', '66,667'],
    ] as const)
      expect(sharesOk(with2(x, y))).toBe(false);
  });
  it('0% yuborilmaydi; hammasi asosiyniki boʻlsa boʻlinish yoʻq', () => {
    expect(toShares(with2('70', '30'))).toEqual([
      { artistId: 'a', shareBps: 7000 },
      { artistId: 'b', shareBps: 3000 },
    ]);
    expect(toShares(with2('100', '0'))).toEqual([]);
    expect(toShares(with2('0', '100'))).toEqual([{ artistId: 'b', shareBps: 10000 }]);
  });
});

describe('relizni tahrirlash', () => {
  const track = (id: string, featured: object[] = [], splits: object[] = []) => ({
    id,
    title: id,
    isrc: null,
    explicit: false,
    credits: [],
    featuredArtists: featured,
    splits,
  });
  const form = (tracks: object[], label: object | null = null) =>
    formFromRelease({
      title: 'R',
      type: 'ep',
      primaryArtist: a,
      publisherLabel: label,
      tracks,
    } as unknown as ReleaseDetail);
  const half = [
    { artistId: 'a', shareBps: 5000 },
    { artistId: 'b', shareBps: 5000 },
  ];

  it('koʻpchilik tarkibi umumiy, farqlisi oʻzinikini saqlaydi; tegilmasa soʻrov boʻsh', () => {
    const was = form([track('1', [b], half), track('2'), track('3')]);
    expect(was.roster.artists.map((x) => x.id)).toEqual(['a']);
    expect(was.tracks.map((t) => t.own?.artists.map((x) => x.percent) ?? null)).toEqual([
      ['50', '50'],
      null,
      null,
    ]);
    expect(releasePatch(was, structuredClone(was))).toEqual({});
  });
  it('umumiy tarkib oʻzgarsa faqat unga ergashgan qoʻshiqlar oʻzgaradi', () => {
    const was = form([track('1', [b], half), track('2'), track('3')]);
    const now = { ...structuredClone(was), roster: { artists: equalShares([a, c]) } };
    const shares = [
      { artistId: 'a', shareBps: 5000 },
      { artistId: 'c', shareBps: 5000 },
    ];
    expect(releasePatch(was, now).tracks).toEqual([
      { id: '1' },
      { id: '2', featuredArtistIds: ['c'], artistShares: shares },
      { id: '3', featuredArtistIds: ['c'], artistShares: shares },
    ]);
    expect(releasePatch(was, now, null, false).tracks?.[1]).toEqual({
      id: '2',
      featuredArtistIds: ['c'],
    });
  });
  it('duetdan bittasi olinsa boʻlinish ham bekor boʻladi', () => {
    const was = form([track('1', [b], half)]);
    const now = { ...structuredClone(was), roster: { artists: equalShares([a]) } };
    expect(releasePatch(was, now).tracks).toEqual([
      { id: '1', featuredArtistIds: [], artistShares: [] },
    ]);
  });
  it('leybl yoki boshqa odam ulushi bor qoʻshiqda pul boʻlinishiga tegilmaydi', () => {
    for (const was of [
      form([track('1', [b])], { id: 'l', name: 'L' }),
      form([track('1', [b], [{ artistId: 'x', shareBps: 10000 }])]),
    ]) {
      expect(was.roster.locked).toBe(true);
      const now = {
        ...structuredClone(was),
        roster: { ...was.roster, artists: equalShares([a, b, c]) },
      };
      expect(releasePatch(was, now).tracks).toEqual([{ id: '1', featuredArtistIds: ['b', 'c'] }]);
    }
  });
});
