/**
 * API'dan kelgan URL'larni xavfsiz qiladi: faqat http(s) yoki ilova ichidagi nisbiy yo'l.
 * `javascript:`, `data:` va boshqa sxemalar rad etiladi.
 */
export function safeUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  const v = value.trim();
  if (v.startsWith('/') && !v.startsWith('//')) return v;
  try {
    const u = new URL(v);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Tashqi havola uchun xavfsiz atributlar. */
export const externalLinkProps = { target: '_blank', rel: 'noopener noreferrer' } as const;
