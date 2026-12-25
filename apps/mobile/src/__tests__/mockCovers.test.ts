import { ALBUMS, ARTISTS, COLLECTIONS, TRACKS } from '@/api/mock/data';
import { assignCovers, MOCK_COVER_COUNT } from '@/api/mock/covers';
import { MOCK_COVER_COLORS } from '@/api/mock/coverPalette';
import { getCoverColor, registerCoverColor } from '@/lib/coverColor';

describe('mock rasmli muqovalar', () => {
  it("albom/to'plam/artist — takrorsiz rasmli muqova; trek albom muqovasini oladi", () => {
    const urls = [
      ...ALBUMS.map((a) => a.coverUrl),
      ...COLLECTIONS.map((c) => c.coverUrl),
      ...ARTISTS.map((a) => a.avatarUrl),
    ];
    expect(
      urls.every((u) => typeof u === 'string' && /mock-covers|c\d{2}\.jpg|^https?:/.test(u!)),
    ).toBe(true);
    expect(new Set(urls).size).toBe(urls.length);
    expect(TRACKS[0]!.coverUrl).toBe(ALBUMS.find((a) => a.id === TRACKS[0]!.album!.id)!.coverUrl);
    expect(MOCK_COVER_COLORS).toHaveLength(MOCK_COVER_COUNT);
  });

  it('pleyer foni: rasmli muqova uchun oldindan hisoblangan rang (URL xeshi emas)', () => {
    const url = ALBUMS[0]!.coverUrl!;
    expect(MOCK_COVER_COLORS as readonly string[]).toContain(getCoverColor(url));
    registerCoverColor('https://cdn.example/x.jpg', '#123456');
    expect(getCoverColor('https://cdn.example/x.jpg')).toBe('#123456');
    registerCoverColor('https://cdn.example/y.jpg', 'red');
    expect(getCoverColor('https://cdn.example/y.jpg')).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it("assignCovers: deterministik, band bo'lsa keyingisi", () => {
    const a = assignCovers(['p', 'q', 'r'], 3);
    expect(assignCovers(['p', 'q', 'r'], 3)).toEqual(a);
    expect(new Set(a.values()).size).toBe(3);
  });
});
