import { ALBUMS, ARTISTS, COLLECTIONS, ids } from './seed';

/**
 * Mock katalog uchun abstrakt rasmli muqovalar (`public/mock-covers/cNN.jpg`, protsedurali —
 * apps/mobile/assets/source/gen-mock-covers.py; mualliflik huquqi muammosi yo'q). Faqat mock rejim.
 */
export const MOCK_COVER_COUNT = 40;

/** FNV-1a — ID'dan barqaror indeks (mobil mock bilan bir xil). */
export function coverHash(key: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Xesh bo'yicha taqsimlash; band bo'lsa keyingisi. Tartib qat'iy — natija deterministik, takrorsiz. */
export function assignCovers(
  keys: readonly string[],
  count = MOCK_COVER_COUNT,
): Map<string, number> {
  const used = new Set<number>();
  const out = new Map<string, number>();
  for (const k of keys) {
    let i = coverHash(k) % count;
    for (let step = 0; used.has(i) && step < count; step++) i = (i + 1) % count;
    used.add(i);
    out.set(k, i);
  }
  return out;
}

const fileOf = (i: number) => `/mock-covers/c${String(i + 1).padStart(2, '0')}.jpg`;

const ASSIGNED = assignCovers([
  ...ALBUMS.map((a) => ids.album(a.n)),
  ...COLLECTIONS.map((c) => ids.playlist(c.n)),
  ...ARTISTS.map((a) => ids.artist(a.n)),
]);

/** Katalog ID'si (albom/to'plam/artist) → muqova yo'li. Noma'lum ID — xesh bo'yicha. */
export function mockCover(id: string): string {
  return fileOf(ASSIGNED.get(id) ?? coverHash(id) % MOCK_COVER_COUNT);
}
