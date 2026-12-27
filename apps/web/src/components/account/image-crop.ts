/**
 * Rasmni klientda tekshirish, kvadrat qilib kesish va kichraytirish (avatar, pleylist muqovasi).
 * API baribir tur/hajmni imzoda tekshiradi; bu yerda — tezkor xato va trafikni tejash (512 px JPEG).
 */

export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
/** API qoidasi (`UPLOAD_RULES.avatar|playlist_cover`) — 10 MB. */
export const IMAGE_MAX_BYTES = 10 * 1024 * 1024;
export const IMAGE_OUTPUT_PX = 512;

export function validateImage(
  file: { type: string; size: number },
  maxBytes = IMAGE_MAX_BYTES,
): 'type' | 'size' | null {
  if (!(IMAGE_TYPES as readonly string[]).includes(file.type)) return 'type';
  if (file.size > maxBytes) return 'size';
  return null;
}

export interface CropState {
  /** 1 = rasmning qisqa tomoni kvadratni to'liq egallaydi; 3 gacha. */
  zoom: number;
  /** Markazning siljishi: -1..1 (har bir o'qda mavjud bo'sh joy ulushi). */
  x: number;
  y: number;
}

export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** Manba rasmdagi kvadrat kesim (piksel): zoom va siljish chegaralangan. */
export function cropRect(
  width: number,
  height: number,
  s: CropState,
): { sx: number; sy: number; size: number } {
  const zoom = clamp(s.zoom, 1, 3);
  const size = Math.min(width, height) / zoom;
  const freeX = width - size;
  const freeY = height - size;
  const sx = (freeX / 2) * (1 + clamp(s.x, -1, 1));
  const sy = (freeY / 2) * (1 + clamp(s.y, -1, 1));
  return { sx: Math.round(sx), sy: Math.round(sy), size: Math.round(size) };
}

/** Sichqoncha/barmoq siljishini (ekran pikseli) siljish ulushiga aylantiradi. */
export function panBy(
  s: CropState,
  dxPx: number,
  dyPx: number,
  viewportPx: number,
  width: number,
  height: number,
): CropState {
  const { size } = cropRect(width, height, s);
  const scale = size / viewportPx; // ekran pikseli → manba pikseli
  const freeX = width - size;
  const freeY = height - size;
  // Rasmni o'ngga sudrash — kesim chapga siljiydi.
  const x = freeX > 0 ? s.x - (2 * dxPx * scale) / freeX : 0;
  const y = freeY > 0 ? s.y - (2 * dyPx * scale) / freeY : 0;
  return { ...s, x: clamp(x, -1, 1), y: clamp(y, -1, 1) };
}

/** Kesilgan kvadratni `IMAGE_OUTPUT_PX` o'lchamli JPEG qilib qaytaradi. */
export async function renderCrop(
  img: HTMLImageElement,
  s: CropState,
  out = IMAGE_OUTPUT_PX,
): Promise<Blob> {
  const { sx, sy, size } = cropRect(img.naturalWidth, img.naturalHeight, s);
  const target = Math.min(out, size);
  const canvas = document.createElement('canvas');
  canvas.width = target;
  canvas.height = target;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, size, size, 0, 0, target, target);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encode'))), 'image/jpeg', 0.9),
  );
}

/**
 * Rasm manzili: http(s)/nisbiy yo'l (`safeUrl`) yoki faqat mock rejimdagi `data:image/(jpeg|png|webp)` (lokal yuklangan rasm).
 * `<img src>` uchun; `javascript:` va boshqa sxemalar rad etiladi.
 */
export function imageSrc(
  url: string | null | undefined,
  safe: (v: string | null | undefined) => string | null,
): string | null {
  if (!url) return null;
  if (/^data:image\/(jpeg|png|webp);base64,[a-z0-9+/=]+$/i.test(url)) return url;
  return safe(url);
}
