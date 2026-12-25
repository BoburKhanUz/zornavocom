import { Asset } from 'expo-asset';
import { registerCoverColor } from '@/lib/coverColor';
import { MOCK_COVER_COLORS } from './coverPalette';
import { COVER_MODULES } from './coverAssets';

/**
 * Mock muqovalar: SADO shablonidagi gradientlardan yasalgan SVG data-URI'lar.
 * Tashqi tarmoqsiz ishlaydi va expo-image (iOS/Android/web) SVG'ni ko'rsata oladi.
 */
export function gradientCover(from: string, to: string, label = ''): string {
  const text = label
    ? `<text x='24' y='276' font-family='Inter,Arial' font-weight='800' font-size='30' fill='rgba(255,255,255,0.92)'>${escapeXml(label)}</text>`
    : '';
  const svg =
    `<svg xmlns='http://www.w3.org/2000/svg' width='300' height='300' viewBox='0 0 300 300'>` +
    `<defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'>` +
    `<stop offset='0' stop-color='${from}'/><stop offset='1' stop-color='${to}'/></linearGradient>` +
    `<radialGradient id='r' cx='0.75' cy='0.25' r='0.7'><stop offset='0' stop-color='rgba(255,255,255,0.18)'/><stop offset='1' stop-color='rgba(255,255,255,0)'/></radialGradient></defs>` +
    `<rect width='300' height='300' fill='url(#g)'/><rect width='300' height='300' fill='url(#r)'/>` +
    `<circle cx='150' cy='130' r='62' fill='none' stroke='rgba(255,255,255,0.14)' stroke-width='18'/>` +
    `<circle cx='150' cy='130' r='12' fill='rgba(255,255,255,0.22)'/>` +
    text +
    `</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function escapeXml(s: string): string {
  return s.replace(
    /[<>&'"]/g,
    (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]!,
  );
}

/** Mock muqovalar soni (assets/mock-covers/c01..c40.jpg; rasmlar `coverAssets.ts` da — faqat mock bundle'da). */
export const MOCK_COVER_COUNT = 40;

/** FNV-1a — ID'dan barqaror indeks. */
export function coverHash(key: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * ID'larga muqova indekslarini taqsimlaydi: xesh bo'yicha, band bo'lsa keyingisi (ro'yxat tartibi qat'iy — natija
 * deterministik, katalogda bir xil muqova ikki marta chiqmaydi, toki ID'lar soni muqovalardan oshmaguncha).
 */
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

const urls = new Map<number, string>();
/** `index` → to'liq URL (veb eksportda nisbiy yo'l to'liq qilinadi — sxema `url()` talab qiladi). */
export function mockCoverUrl(index: number): string {
  const i = ((index % MOCK_COVER_COUNT) + MOCK_COVER_COUNT) % MOCK_COVER_COUNT;
  const cached = urls.get(i);
  if (cached) return cached;
  let uri: string;
  try {
    const mod = COVER_MODULES[i];
    if (mod === undefined) throw new Error('mock covers not bundled'); // mock'siz build (coverAssets.stub.ts)
    uri = Asset.fromModule(mod).uri;
    if (uri.startsWith('/') && typeof location !== 'undefined')
      uri = new URL(uri, location.origin).toString();
    if (!/^[a-z][a-z0-9+.-]*:/i.test(uri)) throw new Error('not absolute'); // testdagi asset stub va h.k.
  } catch {
    uri = `https://zornavo.com/mock-covers/c${String(i + 1).padStart(2, '0')}.jpg`;
  }
  // Pleyer foni va skeleton rangi: URL'dan rang chiqarib bo'lmaydi — oldindan hisoblangan asosiy rang.
  registerCoverColor(uri, MOCK_COVER_COLORS[i]!);
  urls.set(i, uri);
  return uri;
}
