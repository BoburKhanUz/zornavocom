const UNSAFE_PATH_CHARS = /[\u0000-\u001f\u007f-\u009f\\]/;
const PLACEHOLDER_ORIGIN = 'https://zornavo.invalid';

/** Foiz bilan kodlangan qiymatni (ikki marta kodlanganini ham) ochadi; noto'g'ri kodlashda null. */
function fullyDecode(value: string): string | null {
  let out = value;
  try {
    for (let i = 0; i < 3; i++) {
      const d = decodeURIComponent(out);
      if (d === out) break;
      out = d;
    }
  } catch {
    return null;
  }
  return out;
}

/**
 * Ilova ichidagi yo'lni xavfsiz qaytaradi (open redirect'ga qarshi), aks holda `fallback`.
 * Brauzerlar URL'dagi tab/qator ko'chirishni olib tashlaydi va `\` ni `/` deb o'qiydi, shuning uchun
 * `/%09/evil.com`, `/\n/evil.com`, `/\evil.com` tashqi saytga olib ketishi mumkin. Qoida:
 *  - boshqaruv belgilari (kodlangan ham) yoki `\` — rad;
 *  - `new URL(next, origin)` bilan hal qilinadi, origin bir xil bo'lishi shart;
 *  - faqat `pathname + search + hash` qaytadi.
 */
export function safeNextPath(
  next: string | null | undefined,
  fallback = '/',
  origin = PLACEHOLDER_ORIGIN,
): string {
  if (!next || next.length > 2048 || !next.startsWith('/')) return fallback;
  const decoded = fullyDecode(next);
  if (decoded === null) return fallback;
  if (UNSAFE_PATH_CHARS.test(next) || UNSAFE_PATH_CHARS.test(decoded)) return fallback;
  if (next.startsWith('//') || decoded.startsWith('//')) return fallback;
  let base: URL;
  let url: URL;
  try {
    base = new URL(origin);
    url = new URL(next, base);
  } catch {
    return fallback;
  }
  if (url.origin !== base.origin) return fallback;
  const out = `${url.pathname}${url.search}${url.hash}`;
  return out.startsWith('/') && !out.startsWith('//') ? out : fallback;
}

/**
 * API'dan kelgan URL'larni xavfsiz qiladi: faqat http(s) yoki ilova ichidagi nisbiy yo'l.
 * `javascript:`, `data:` va boshqa sxemalar, shuningdek `/\host` kabi protokolga nisbiy hiylalar rad etiladi.
 */
export function safeUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  const v = value.trim();
  if (v.startsWith('/')) return safeNextPath(v, '') || null;
  if (UNSAFE_PATH_CHARS.test(v)) return null;
  try {
    const u = new URL(v);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Tashqi havola uchun xavfsiz atributlar. */
export const externalLinkProps = { target: '_blank', rel: 'noopener noreferrer' } as const;
