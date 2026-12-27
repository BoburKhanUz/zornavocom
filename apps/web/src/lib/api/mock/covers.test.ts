import { describe, expect, it } from 'vitest';
import { assignCovers, coverHash, mockCover, MOCK_COVER_COUNT } from './covers';
import { ALBUMS, ARTISTS, COLLECTIONS, ids } from './seed';

describe('mock rasmli muqovalar', () => {
  it('deterministik va katalogda takrorlanmaydi', () => {
    const all = [
      ...ALBUMS.map((a) => ids.album(a.n)),
      ...COLLECTIONS.map((c) => ids.playlist(c.n)),
      ...ARTISTS.map((a) => ids.artist(a.n)),
    ];
    const urls = all.map(mockCover);
    expect(new Set(urls).size).toBe(Math.min(all.length, MOCK_COVER_COUNT));
    expect(urls.every((u) => /^\/mock-covers\/c\d{2}\.jpg$/.test(u))).toBe(true);
    expect(mockCover(ids.album(1))).toBe(mockCover(ids.album(1)));
  });

  it("band indeks — keyingisi; noma'lum ID — xesh bo'yicha", () => {
    const m = assignCovers(['x', 'x2', 'x3'], 1);
    expect([...m.values()]).toEqual([0, 0, 0]);
    const n = assignCovers(['a', 'b', 'c', 'd'], 4);
    expect(new Set(n.values()).size).toBe(4);
    expect(mockCover('unknown-id')).toBe(
      `/mock-covers/c${String((coverHash('unknown-id') % MOCK_COVER_COUNT) + 1).padStart(2, '0')}.jpg`,
    );
  });
});
