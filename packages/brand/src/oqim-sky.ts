/**
 * "Mening to‘lqinim" (oqim) — "Kayfiyat osmoni" palitralari. Har bir mashg‘ulot uchun 3 rang (asosiy yorug‘lik,
 * ikkilamchi to‘lqin, urg‘u) + qorong‘i fon. Web (WebGL osmon) va mobil (gradient qatlamlari) bir xil qiymatlardan
 * foydalanadi. Ijroda palitra joriy trek muqovasining dominant ranglari bilan aralashtiriladi (`blendSkyPalette`).
 */
export type Rgb = readonly [number, number, number];

export interface SkyPalette {
  /** Asosiy yorug‘lik (oltinga yaqinlashtiriladi). */
  glow: string;
  /** Ikkilamchi keng to‘lqin. */
  wave: string;
  /** Urg‘u (yupqa yorqin chiziqlar). */
  accent: string;
  /** Eng qorong‘i fon tusi. */
  base: string;
}

export const OQIM_SKY_KEYS = [
  'default',
  'wake_up',
  'commute',
  'focus',
  'workout',
  'relax',
  'sleep',
  'celebration',
] as const;
export type OqimSkyKey = (typeof OQIM_SKY_KEYS)[number];

export const oqimSky: Record<OqimSkyKey, SkyPalette> = {
  default: { glow: '#facc15', wave: '#b45309', accent: '#fde68a', base: '#120c02' },
  wake_up: { glow: '#fb923c', wave: '#f472b6', accent: '#facc15', base: '#1c1206' },
  commute: { glow: '#f59e0b', wave: '#0ea5e9', accent: '#facc15', base: '#06121c' },
  focus: { glow: '#14b8a6', wave: '#0f766e', accent: '#facc15', base: '#031614' },
  workout: { glow: '#f97316', wave: '#ef4444', accent: '#facc15', base: '#1a0603' },
  relax: { glow: '#34d399', wave: '#a3e635', accent: '#facc15', base: '#04140c' },
  sleep: { glow: '#4338ca', wave: '#6366f1', accent: '#a5b4fc', base: '#07061a' },
  celebration: { glow: '#facc15', wave: '#be123c', accent: '#f59e0b', base: '#170207' },
};

export const skyKeyOf = (activity: string | null | undefined): OqimSkyKey =>
  activity && (OQIM_SKY_KEYS as readonly string[]).includes(activity)
    ? (activity as OqimSkyKey)
    : 'default';

export function hexToRgb(hex: string): Rgb {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.replace(/./g, (c) => c + c) : h, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function rgbToHex(c: Rgb): string {
  return `#${c
    .map((v) =>
      Math.round(Math.min(1, Math.max(0, v)) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

export const mixRgb = (a: Rgb, b: Rgb, k: number): Rgb => [
  a[0] + (b[0] - a[0]) * k,
  a[1] + (b[1] - a[1]) * k,
  a[2] + (b[2] - a[2]) * k,
];

const GOLD = hexToRgb('#facc15');

/** Shader/gradient uchun uch rang: [glow, wave, accent] (0..1). `cover` — muqova ranglari (1–3 ta), `k` — ulushi. */
export function blendSkyPalette(
  key: OqimSkyKey,
  cover: readonly Rgb[] | null = null,
  k = 0.45,
): [Rgb, Rgb, Rgb] {
  const p = oqimSky[key];
  const base: Rgb[] = [hexToRgb(p.glow), hexToRgb(p.wave), hexToRgb(p.accent)];
  const out = base.map((c, i) => {
    const cv = cover?.length ? cover[Math.min(i, cover.length - 1)]! : null;
    let x = cv ? mixRgb(c, cv, k) : c;
    if (i === 0) x = mixRgb(x, GOLD, 0.25); // brend oltini doim sezilib turadi
    return x;
  });
  return [out[0]!, out[1]!, out[2]!];
}

/**
 * RGBA piksel massividan (masalan, 24×24 kichraytirilgan muqova) 1–3 dominant rang. Juda qorong‘i/oqarib ketgan va
 * shaffof piksellar hisobga olinmaydi; to‘yingan ranglarga ko‘proq vazn beriladi. Rang topilmasa — bo‘sh massiv.
 */
export function dominantColors(data: ArrayLike<number>, max = 3): Rgb[] {
  const buckets = new Map<number, { n: number; r: number; g: number; b: number }>();
  for (let i = 0; i + 3 < data.length; i += 4) {
    const r = data[i]!,
      g = data[i + 1]!,
      b = data[i + 2]!,
      a = data[i + 3]!;
    if (a < 128) continue;
    const mx = Math.max(r, g, b),
      mn = Math.min(r, g, b);
    const l = (mx + mn) / 510;
    if (l < 0.08 || l > 0.94) continue;
    const sat = mx === 0 ? 0 : (mx - mn) / mx;
    const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    const w = 0.25 + sat * sat * 2;
    const e = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    e.n += w;
    e.r += r * w;
    e.g += g * w;
    e.b += b * w;
    buckets.set(key, e);
  }
  const sorted = [...buckets.values()].sort((x, y) => y.n - x.n);
  const out: Rgb[] = [];
  for (const e of sorted) {
    const c: Rgb = [e.r / e.n / 255, e.g / e.n / 255, e.b / e.n / 255];
    // bir-biriga juda yaqin ranglarni takrorlamaymiz
    if (
      out.some((o) => Math.abs(o[0] - c[0]) + Math.abs(o[1] - c[1]) + Math.abs(o[2] - c[2]) < 0.25)
    )
      continue;
    out.push(c);
    if (out.length >= max) break;
  }
  return out;
}
