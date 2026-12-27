/**
 * Muqovadan asosiy rang. Mock SVG muqovalarda birinchi gradient rangini o'qiymiz; boshqa
 * havolalar uchun URL xeshidan barqaror rang tanlanadi. Real API `dominantColor` maydonini
 * qaytarganda (worker muqovani qayta ishlaganda hisoblaydi) shu funksiya o'rniga o'sha ishlatiladi.
 */
const PALETTE = [
  '#1d4ed8',
  '#7c3aed',
  '#be185d',
  '#b45309',
  '#047857',
  '#0e7490',
  '#9f1239',
  '#4338ca',
];

/** Oldindan ma'lum ranglar (faqat mock rejimidagi rasmli muqovalar ro'yxatdan o'tkazadi). */
const known = new Map<string, string>();
export function registerCoverColor(url: string, hex: string): void {
  if (/^#[0-9a-fA-F]{6}$/.test(hex)) known.set(url, hex);
}

export function getCoverColor(url: string | null | undefined): string {
  if (!url) return '#27272a';
  const k = known.get(url);
  if (k) return k;
  const decoded = url.startsWith('data:image/svg') ? safeDecode(url) : '';
  const m = decoded.match(/stop-color='(#[0-9a-fA-F]{6})'/);
  if (m?.[1]) return m[1];
  let h = 0;
  for (let i = 0; i < url.length; i++) h = (h * 31 + url.charCodeAt(i)) | 0;
  return PALETTE[Math.abs(h) % PALETTE.length]!;
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Rangni qoraga aralashtiradi (0..1) — fon uchun matn kontrasti saqlanadi. */
export function darken(hex: string, amount: number): string {
  const [r, g, b] = hexToRgb(hex);
  const k = 1 - amount;
  const to = (v: number) =>
    Math.round(v * k)
      .toString(16)
      .padStart(2, '0');
  return `#${to(r)}${to(g)}${to(b)}`;
}

export function withAlpha(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${alpha})`;
}
