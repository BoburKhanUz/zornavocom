/**
 * Retensiya (kogorta) issiqlik xaritasi kataklari: bitta brend rangi (oltin `#facc15`) `#09090b` fon ustida
 * aralashtirilgan, yorqinlik qiymatga mos. WCAG talablari (testlanadi):
 * - katak (ma'lumot belgisi) fon bilan **3:1** (1.4.11 Non-text Contrast) — eng past qiymatda ham, sahifa foni
 *   `#09090b` va karta foni `#121214` ustida;
 * - katakdagi foiz matni **4.5:1** (1.4.3) — oq yoki qora matn, qaysi biri kontrastliroq bo'lsa.
 * Rang shaffof emas (rgba emas), shuning uchun kontrast fon qatlamiga bog'liq emas.
 */
import { colors } from '@zornavo/brand';

type Rgb = readonly [number, number, number];

const hexRgb = (hex: string): Rgb => {
  const n = Number.parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const toHex = (c: Rgb) => `#${c.map((x) => Math.round(x).toString(16).padStart(2, '0')).join('')}`;

/** Nisbiy yorqinlik (WCAG 2.x), sRGB 0–255. */
export function luminance([r, g, b]: Rgb): number {
  const c = (x: number) => ((x /= 255) <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
  return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b);
}

export function contrastRatio(a: string, b: string): number {
  const la = luminance(hexRgb(a));
  const lb = luminance(hexRgb(b));
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

export const HEAT_PAGE_BG = colors.bg.primary; // #09090b
export const HEAT_CARD_BG = colors.bg.secondary; // #121214 (Card)
const GOLD = hexRgb(colors.accent.DEFAULT);
const BASE = hexRgb(HEAT_PAGE_BG);
export const HEAT_TEXT_DARK = colors.accent.onAccent; // #09090b
export const HEAT_TEXT_LIGHT = colors.text.primary; // #ffffff

export const NON_TEXT_MIN = 3;
export const TEXT_MIN = 4.5;

/** Oltinni `#09090b` bilan aralashtirish (alpha 0..1) — opaque hex. */
export const goldMix = (alpha: number) =>
  toHex(GOLD.map((ch, i) => ch * alpha + BASE[i]! * (1 - alpha)) as unknown as Rgb);

const minAgainstBgs = (hex: string) =>
  Math.min(contrastRatio(hex, HEAT_PAGE_BG), contrastRatio(hex, HEAT_CARD_BG));
const textOn = (hex: string) => {
  const dark = contrastRatio(hex, HEAT_TEXT_DARK);
  const light = contrastRatio(hex, HEAT_TEXT_LIGHT);
  return dark >= light
    ? { color: HEAT_TEXT_DARK, ratio: dark }
    : { color: HEAT_TEXT_LIGHT, ratio: light };
};

/** Eng past alpha: katak ikkala fon bilan ham >= 3:1 (ikkilik qidiruv, modul yuklanganda bir marta). */
const ALPHA_MIN = (() => {
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (minAgainstBgs(goldMix(mid)) >= NON_TEXT_MIN) hi = mid;
    else lo = mid;
  }
  return Math.min(1, hi + 0.005);
})();
const ALPHA_MAX = 0.92;

/**
 * O'rta yorqinlikda oq ham, qora ham 4.5:1 bermaydigan alpha oralig'i (`[lo, hi)`) — shkala uni sakrab o'tadi,
 * shuning uchun qiymat oshgani sari katak doim ochroq bo'ladi (monoton) va matn doim o'qiladi.
 */
const GAP = (() => {
  const step = 0.001;
  let lo: number | null = null;
  let hi: number | null = null;
  for (let a = ALPHA_MIN; a <= 1; a += step) {
    const bad = textOn(goldMix(a)).ratio < TEXT_MIN;
    if (bad && lo === null) lo = a;
    if (!bad && lo !== null) {
      hi = a + step;
      break;
    }
  }
  return lo === null || hi === null ? null : { lo, hi };
})();

/** Retensiya qiymati (0..1) → katak foni va matn rangi. */
export function heatCell(v: number): { backgroundColor: string; color: string } {
  const t = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
  const gapWidth = GAP ? GAP.hi - GAP.lo : 0;
  let alpha = ALPHA_MIN + t * (ALPHA_MAX - ALPHA_MIN - gapWidth);
  if (GAP && alpha >= GAP.lo) alpha += gapWidth;
  const backgroundColor = goldMix(alpha);
  return { backgroundColor, color: textOn(backgroundColor).color };
}
