import { describe, expect, it } from 'vitest';
import { labelArtistRevenueSchema, type ReleaseSummary } from '@zornavo/shared';
import { artistLabelReleases, revenueShareSummary, rosterArtistHref } from './roster';
import { mockLabelArtistRevenue, mockRoster } from './mock-data';

const rel = (
  id: string,
  artistId: string,
  releaseDate: string | null,
  updatedAt = '2026-01-01T00:00:00Z',
) =>
  ({
    id,
    artistId,
    releaseDate,
    updatedAt,
    title: id,
    type: 'single',
    status: 'published',
    coverUrl: null,
    artistName: artistId,
    trackCount: 1,
    rejectionReason: null,
    streams: 0,
    labelId: 'l',
    labelName: 'L',
  }) as ReleaseSummary;

describe("leybl: san'atkor sahifasi", () => {
  it("roster qatoridan san'atkor sahifasiga havola", () => {
    expect(rosterArtistHref('art-nurafshon')).toBe('/roster/art-nurafshon');
  });
  it("faqat shu san'atkor relizlari, barqaror tartib (sana ↓, keyin yangilangan ↓, id)", () => {
    const list = [
      rel('b', 'x', '2026-05-01'),
      rel('a', 'x', '2026-05-01'),
      rel('c', 'y', '2026-09-01'),
      rel('d', 'x', null, '2026-12-01T00:00:00Z'),
      rel('e', 'x', '2026-08-01'),
    ];
    expect(artistLabelReleases(list, 'x').map((r) => r.id)).toEqual(['e', 'a', 'b', 'd']);
    expect(artistLabelReleases(undefined, 'x')).toEqual([]);
  });
  it("daromad ulushi xulosasi: gross = leybl + san'atkor, ulush nisbati; daromadsiz — null", () => {
    const d = mockLabelArtistRevenue({ artistId: 'art-nurafshon' });
    const s = revenueShareSummary(d)!;
    expect(s.grossUzs).toBe(s.labelShareUzs + s.artistShareUzs);
    expect(s.labelRatio).toBeCloseTo(0.7, 2);
    expect(
      revenueShareSummary({
        period: null,
        periods: [],
        rows: [],
        totals: { countedStreams: 0, grossUzs: 0, labelShareUzs: 0, artistShareUzs: 0 },
      }),
    ).toBeNull();
  });
});

describe("mock: leybl daromadi san'atkorlar kesimida (API kontrakti)", () => {
  it('sxemaga mos, jami = qatorlar yigʻindisi, davr filtri va faqat faol sanʼatkorlar', () => {
    const all = labelArtistRevenueSchema.parse(mockLabelArtistRevenue());
    const active = mockRoster().filter((a) => a.status === 'active').length;
    expect(all.rows).toHaveLength(active);
    expect(all.totals.grossUzs).toBe(all.rows.reduce((a, r) => a + r.grossUzs, 0));
    for (const r of all.rows) expect(r.grossUzs).toBe(r.labelShareUzs + r.artistShareUzs);
    const one = mockLabelArtistRevenue({ period: all.periods[0] });
    expect(one.period).toBe(all.periods[0]);
    expect(one.totals.grossUzs).toBeLessThan(all.totals.grossUzs);
    expect(mockLabelArtistRevenue({ period: '2020-01' }).rows).toEqual([]);
  });
});
