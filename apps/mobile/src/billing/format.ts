/** Tiyin → "25 000" (en: "25,000"). */
export function formatMoney(minor: number, locale: string): string {
  const whole = Math.trunc(minor / 100);
  const frac = Math.abs(minor % 100);
  const sep = locale === 'en' ? ',' : '\u00a0';
  const grouped = String(Math.abs(whole)).replace(/\B(?=(\d{3})+(?!\d))/g, sep);
  return `${minor < 0 ? '-' : ''}${grouped}${frac ? `${locale === 'en' ? '.' : ','}${String(frac).padStart(2, '0')}` : ''}`;
}

/** ISO → "09.01.2027" (Toshkent vaqti). */
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const t = new Date(new Date(iso).getTime() + 5 * 3_600_000);
  return `${String(t.getUTCDate()).padStart(2, '0')}.${String(t.getUTCMonth() + 1).padStart(2, '0')}.${t.getUTCFullYear()}`;
}
