import { formatDate, isUzLocale, tashkentParts } from '@zornavo/shared';

/** Kuchga kirish sanasi (Toshkent, UTC+5 — yozgi vaqt yo'q). O'zbek oylari — @zornavo/shared (Hermes'da `uz` ICU yo'q). */
export function formatLegalDate(iso: string, locale: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  if (isUzLocale(locale)) return formatDate(d, locale);
  const p = tashkentParts(d);
  return `${String(p.day).padStart(2, '0')}.${String(p.month).padStart(2, '0')}.${p.year}`;
}
