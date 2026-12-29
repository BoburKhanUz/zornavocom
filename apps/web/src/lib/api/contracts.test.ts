import {
  clientAlbumDetailSchema,
  clientArtistDetailSchema,
  clientChartSchema,
  clientListOf,
  clientTrackDetailSchema,
  trackSummarySchema,
} from '@zornavo/shared';
import { describe, expect, it } from 'vitest';

const artist = {
  id: '00000000-0000-4000-8000-0000000000a1',
  name: 'A',
  slug: 'a',
  avatarUrl: null,
  verified: true,
};
const track = {
  id: '00000000-0000-4000-8000-000000000001',
  title: 'T',
  durationSec: 100,
  explicit: false,
  coverUrl: null,
  playCount: 1,
  artists: [artist],
  album: null,
};
const album = {
  id: '00000000-0000-4000-8000-0000000000b1',
  title: 'Al',
  type: 'album',
  coverUrl: null,
  releaseDate: null,
  artists: [artist],
};

/** API (catalog/discovery/listener) javoblari klient sxemalariga o'zgarishsiz tushishi kerak. */
describe('klient kontraktlari ↔ API shakllari', () => {
  it("artist: followerCount → followers, related yo'q bo'lsa []", () => {
    const r = clientArtistDetailSchema.parse({
      ...artist,
      bio: null,
      bannerUrl: null,
      followerCount: 7,
      monthlyListeners: 3,
      topTracks: [track],
      albums: [album],
    });
    expect(r.followers).toBe(7);
    expect(r.related).toEqual([]);
  });

  it('albom: durationSec → totalDurationSec, label/genre standart', () => {
    const r = clientAlbumDetailSchema.parse({
      ...album,
      description: null,
      trackCount: 1,
      durationSec: 100,
      tracks: [track],
    });
    expect(r).toMatchObject({ totalDurationSec: 100, label: null, genre: null, moreByArtist: [] });
  });

  it("trek: ranglarsiz janr, lyrics yo'q, noma'lum kredit roli", () => {
    const r = clientTrackDetailSchema.parse({
      ...track,
      language: 'uz',
      genre: { id: 'g', slug: 'pop', name: 'Pop' },
      releaseDate: null,
      hasLyrics: true,
      credits: [
        { role: 'featured', name: 'B', artistId: null },
        { role: 'composer', name: 'C', artistId: null },
        { role: 'lyricist', name: 'D', artistId: null },
      ],
    });
    expect(r.genre?.colors).toHaveLength(2);
    expect(r.lyrics).toBeNull();
    expect(r.credits).toEqual([
      { role: 'performer', name: 'B' },
      { role: 'music', name: 'C' },
      { role: 'lyrics', name: 'D' },
    ]);
  });

  it("chart: track bo'lmagan (albom) elementlari tashlanadi", () => {
    const r = clientChartSchema.parse({
      period: 'weekly',
      updatedAt: '2026-01-01',
      items: [
        { rank: 1, previousRank: null, track },
        { rank: 2, previousRank: 1, album },
      ],
    });
    expect(r.items.map((i) => i.rank)).toEqual([1]);
  });

  it("ro'yxat: {items,nextCursor} va massiv", () => {
    const s = clientListOf(trackSummarySchema);
    expect(s.parse({ items: [track], nextCursor: null })).toHaveLength(1);
    expect(s.parse([track])).toHaveLength(1);
  });
});
