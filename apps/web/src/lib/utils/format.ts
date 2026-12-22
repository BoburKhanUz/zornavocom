/** 222 → "3:42", 3725 → "1:02:05" */
export function formatDuration(totalSec: number): string {
  if (!Number.isFinite(totalSec) || totalSec < 0) return '0:00';
  const s = Math.floor(totalSec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/*
 * Brauzerlarning ko'pchiligi (Chrome'ning qisqartirilgan ICU'si) o'zbek tili uchun ma'lumotga ega emas:
 * "2026 M12 12", "2.5M" kabi chiqadi. Shu sababli uz-Latn/uz-Cyrl uchun formatlash qo'lda qilinadi.
 */
const UZ_MONTHS = {
  'uz-Latn': [
    'yanvar',
    'fevral',
    'mart',
    'aprel',
    'may',
    'iyun',
    'iyul',
    'avgust',
    'sentabr',
    'oktabr',
    'noyabr',
    'dekabr',
  ],
  'uz-Cyrl': [
    'январ',
    'феврал',
    'март',
    'апрел',
    'май',
    'июн',
    'июл',
    'август',
    'сентабр',
    'октабр',
    'ноябр',
    'декабр',
  ],
} as const;
const UZ_UNITS = {
  'uz-Latn': { k: 'ming', m: 'mln', b: 'mlrd', year: 'yil' },
  'uz-Cyrl': { k: 'минг', m: 'млн', b: 'млрд', year: 'йил' },
} as const;
type UzLocale = keyof typeof UZ_MONTHS;
const asUz = (locale: string): UzLocale | null =>
  locale === 'uz-Latn' || locale === 'uz-Cyrl' ? locale : null;

/** O'zbek me'yori: minglik ajratuvchi — bo'shliq, kasr — vergul. */
function uzNumber(n: number, maxFraction = 0): string {
  const fixed = n.toFixed(maxFraction).replace(/\.?0+$/, (m) => (m.startsWith('.') ? '' : m));
  const [int, frac] = (maxFraction > 0 ? String(Number(fixed)) : String(Math.round(n))).split('.');
  const grouped = int!.replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
  return frac ? `${grouped},${frac}` : grouped;
}

export function formatCompact(n: number, locale: string): string {
  const uz = asUz(locale);
  if (!uz)
    return new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(
      n,
    );
  const u = UZ_UNITS[uz];
  const abs = Math.abs(n);
  if (abs >= 1e9) return `${uzNumber(n / 1e9, 1)}\u00a0${u.b}`;
  if (abs >= 1e6) return `${uzNumber(n / 1e6, 1)}\u00a0${u.m}`;
  if (abs >= 1e4) return `${uzNumber(n / 1e3, 0)}\u00a0${u.k}`;
  return uzNumber(n);
}

export function formatNumber(n: number, locale: string): string {
  return asUz(locale) ? uzNumber(n) : new Intl.NumberFormat(locale).format(n);
}

/** Toshkent vaqti bo'yicha sana qismlari (Intl'ning raqamli qismi barcha brauzerlarda bor). */
function tashkentParts(d: Date) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Tashkent',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(d);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return { y: get('year'), m: get('month'), d: get('day'), hh: get('hour'), mm: get('minute') };
}

export function formatDate(
  iso: string | null | undefined,
  locale: string,
  opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric' },
): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const uz = asUz(locale);
  if (!uz)
    return new Intl.DateTimeFormat(locale, { timeZone: 'Asia/Tashkent', ...opts }).format(date);
  // "2026-yil 12-dekabr", vaqt bilan: "12-dekabr, 14:05"
  const p = tashkentParts(date);
  let out = `${p.d}-${UZ_MONTHS[uz][p.m - 1]}`;
  if (opts.year) out = `${p.y}-${UZ_UNITS[uz].year} ${out}`;
  if (opts.hour) out += `, ${String(p.hh).padStart(2, '0')}:${String(p.mm).padStart(2, '0')}`;
  return out;
}

export const yearOf = (iso: string | null | undefined) => (iso ? iso.slice(0, 4) : '');
