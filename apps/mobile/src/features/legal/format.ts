const UZ_MONTHS: Record<string, string[]> = {
  'uz-Latn': ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'],
  'uz-Cyrl': ['январ', 'феврал', 'март', 'апрел', 'май', 'июн', 'июл', 'август', 'сентабр', 'октабр', 'ноябр', 'декабр'],
};

/** Kuchga kirish sanasi (Toshkent, UTC+5 — yozgi vaqt yo'q). Hermes'da `uz` ICU yo'q — o'zbek oylari o'zimizda. */
export function formatLegalDate(iso: string, locale: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const tz = new Date(d.getTime() + 5 * 3600_000);
  const months = UZ_MONTHS[locale];
  if (months) return `${tz.getUTCDate()}-${months[tz.getUTCMonth()]}, ${tz.getUTCFullYear()}`;
  const dd = String(tz.getUTCDate()).padStart(2, '0');
  const mm = String(tz.getUTCMonth() + 1).padStart(2, '0');
  return `${dd}.${mm}.${tz.getUTCFullYear()}`;
}
