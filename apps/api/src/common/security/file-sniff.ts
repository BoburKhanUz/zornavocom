/**
 * Faylning HAQIQIY turini birinchi baytlaridan aniqlash (magic bytes). Klient yuborgan Content-Type'ga ishonilmaydi:
 * maxfiy hujjatlar (murojaat ilovalari) yuklash tugaganda e'lon qilingan tur bilan solishtiriladi.
 * Faqat platforma qabul qiladigan hujjat/rasm turlari: PDF, PNG, JPEG, WebP.
 */
export const SNIFF_BYTES = 16;

export type SniffedDocumentMime = 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp';

const startsWith = (buf: Uint8Array, sig: readonly number[], offset = 0) =>
  sig.every((b, i) => buf[offset + i] === b);

export function sniffDocumentMime(head: Uint8Array): SniffedDocumentMime | null {
  // %PDF-
  if (startsWith(head, [0x25, 0x50, 0x44, 0x46, 0x2d])) return 'application/pdf';
  // \x89PNG\r\n\x1a\n
  if (startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  // JPEG SOI + marker
  if (startsWith(head, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  // RIFF....WEBP
  if (startsWith(head, [0x52, 0x49, 0x46, 0x46]) && startsWith(head, [0x57, 0x45, 0x42, 0x50], 8))
    return 'image/webp';
  return null;
}

/** E'lon qilingan tur haqiqiy tarkibga mosmi (aniqlanmagan tarkib — mos emas). */
export function declaredMatchesContent(
  declared: string | null | undefined,
  head: Uint8Array,
): boolean {
  const sniffed = sniffDocumentMime(head);
  return Boolean(sniffed && declared && declared.toLowerCase() === sniffed);
}

const SNIFFABLE = new Set<string>(['application/pdf', 'image/png', 'image/jpeg', 'image/webp']);
/** Shu turlar uchun magic bytes tekshiruvi majburiy (matnli hujjatlar — masalan lyrics — tekshirilmaydi). */
export const isSniffableMime = (m: string | null | undefined): boolean =>
  Boolean(m && SNIFFABLE.has(m.toLowerCase()));
