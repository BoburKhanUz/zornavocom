/**
 * Muqova/avatar variantlari. Worker har rasm uchun `<baza>/<px>.webp` nusxalarini CDN'ga qo'yadi, API esa bitta
 * `<baza>/display.jpg` havolasini beradi (`apps/worker/src/media/media.processor.ts`). Boshqa ko'rinishdagi manzil
 * (mock, tashqi rasm) — `null`: asl rasm ishlatiladi.
 */
const DISPLAY_RE = /^(https?:\/\/[^?#]+\/img\/[^/?#]+\/[^/?#]+)\/display\.jpg$/;
const WIDTHS = [300, 640] as const;

export function coverVariant(url: string | null | undefined, width: (typeof WIDTHS)[number]) {
  const base = url ? DISPLAY_RE.exec(url)?.[1] : undefined;
  return base ? `${base}/${width}.webp` : null;
}

export function coverSrcSet(url: string | null | undefined): string | null {
  return coverVariant(url, 300)
    ? WIDTHS.map((w) => `${coverVariant(url, w)} ${w}w`).join(', ')
    : null;
}
