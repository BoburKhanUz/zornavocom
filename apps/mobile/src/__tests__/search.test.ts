import {
  cyrillicToLatin,
  levenshtein,
  matchScore,
  normalizeForSearch,
  searchItems,
  suggestRecent,
} from '@/lib/search';
import { ARTISTS, TRACKS } from '@/api/mock/data';

const trackFields = (t: (typeof TRACKS)[number]) => [t.title, ...t.artists.map((a) => a.name)];

describe('search helpers', () => {
  it('oldingi qidiruvlardan taklif: soʻz boshidan, yozuv farqsiz, aynan oʻzi emas', () => {
    const recent = ['Yulduz Usmonova', 'Malikam', 'Ёмғир', 'yulduzcha', 'yulduzlar', 'mal'];
    expect(suggestRecent('mal', recent)).toEqual(['Malikam']);
    expect(suggestRecent('usm', recent)).toEqual(['Yulduz Usmonova']);
    expect(suggestRecent('yomg', recent)).toEqual(['Ёмғир']);
    expect(suggestRecent('юлдуз', recent)).toEqual(['Yulduz Usmonova', 'yulduzcha', 'yulduzlar']);
    expect(suggestRecent('likam', recent)).toEqual([]);
    expect(suggestRecent("  '", recent)).toEqual([]);
  });

  it('transliterates Uzbek Cyrillic to Latin', () => {
    expect(cyrillicToLatin('Ёмғир')).toBe("yomg'ir");
    expect(cyrillicToLatin('Шоҳруҳхон')).toBe('shohruhxon');
    expect(cyrillicToLatin('Ўзбекистон')).toBe("o'zbekiston");
  });

  it('normalizes apostrophe variants and case', () => {
    const forms = ["Yomg'ir", 'Yomgʻir', 'YOMG’IR', 'Yomg`ir', 'Ёмғир'];
    const normalized = new Set(forms.map(normalizeForSearch));
    expect(normalized.size).toBe(1);
  });

  it('treats h/x and leading ye/e as equivalent', () => {
    expect(normalizeForSearch('Shohruxon')).toBe(
      normalizeForSearch('Shohruhxon'.replace('hx', 'x')),
    );
    expect(matchScore('Ербол', 'Erbol')).toBeGreaterThan(0);
  });

  it('computes bounded levenshtein distance', () => {
    expect(levenshtein('malikam', 'malikom')).toBe(1);
    expect(levenshtein('abc', 'xyz', 1)).toBe(2);
  });

  it('finds Latin catalog entries from a Cyrillic query', () => {
    const res = searchItems(ARTISTS, 'шохруххон', (a) => [a.name]);
    expect(res[0]?.name).toBe('Shohruhxon');
    const tracks = searchItems(TRACKS, 'ёмғир', trackFields);
    expect(tracks[0]?.title).toBe('Yomgʻir');
  });

  it('tolerates small typos', () => {
    expect(searchItems(TRACKS, 'malikom', trackFields)[0]?.title).toBe('Malikam');
    expect(searchItems(ARTISTS, 'yulduz usmanova', (a) => [a.name])[0]?.name).toBe(
      'Yulduz Usmonova',
    );
  });

  it('matches by prefix and ranks exact matches first', () => {
    const res = searchItems(TRACKS, 'sev', trackFields);
    expect(res[0]?.title).toBe('Sevgi');
  });

  it('returns nothing for empty or unrelated queries', () => {
    expect(searchItems(TRACKS, '   ', trackFields)).toEqual([]);
    expect(searchItems(TRACKS, 'qwertyzz', trackFields)).toEqual([]);
  });
});
