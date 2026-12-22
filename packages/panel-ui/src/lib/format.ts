import type { Locale } from '@zornavo/shared';

const INTL_LOCALE: Record<Locale, string> = { 'uz-Latn': 'uz-Latn-UZ', 'uz-Cyrl': 'uz-Cyrl-UZ', ru: 'ru-RU', en: 'en-GB' };

export function intlLocale(locale: Locale): string {
  return INTL_LOCALE[locale] ?? 'uz-Latn-UZ';
}

const isUz = (l: Locale) => l === 'uz-Latn' || l === 'uz-Cyrl';

/** O'zbekcha: raqamlar bo'sh joy bilan guruhlanadi, kasr — vergul (brauzerlarda uz ICU ma'lumoti bo'lmasligi mumkin). */
export function formatNumber(value: number, locale: Locale, opts?: Intl.NumberFormatOptions) {
  return new Intl.NumberFormat(isUz(locale) ? 'ru-RU' : intlLocale(locale), opts).format(value);
}

const UZ_UNITS = { 'uz-Latn': ['ming', 'mln', 'mlrd'], 'uz-Cyrl': ['минг', 'млн', 'млрд'] } as const;

export function formatCompact(value: number, locale: Locale) {
  if (Math.abs(value) < 10000) return formatNumber(value, locale);
  if (isUz(locale)) {
    const units = UZ_UNITS[locale as 'uz-Latn'];
    const abs = Math.abs(value);
    const [div, unit] = abs >= 1e9 ? [1e9, units[2]] : abs >= 1e6 ? [1e6, units[1]] : [1e3, units[0]];
    return `${formatNumber(value / div, locale, { maximumFractionDigits: 1 })} ${unit}`;
  }
  return new Intl.NumberFormat(intlLocale(locale), { notation: 'compact', maximumFractionDigits: 1 }).format(value);
}

export function formatUzs(value: number, locale: Locale) {
  return `${formatNumber(Math.round(value), locale)} ${locale === 'ru' ? 'сум' : locale === 'uz-Cyrl' ? 'сўм' : locale === 'en' ? 'UZS' : "so'm"}`;
}

export function formatPercent(value: number, locale: Locale, digits = 1) {
  return new Intl.NumberFormat(isUz(locale) ? 'ru-RU' : intlLocale(locale), { style: 'percent', maximumFractionDigits: digits }).format(value);
}

const UZ_MONTHS = {
  'uz-Latn': { short: ['yan', 'fev', 'mar', 'apr', 'may', 'iyn', 'iyl', 'avg', 'sen', 'okt', 'noy', 'dek'], long: ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'] },
  'uz-Cyrl': { short: ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'], long: ['январ', 'феврал', 'март', 'апрел', 'май', 'июн', 'июл', 'август', 'сентябр', 'октябр', 'ноябр', 'декабр'] },
} as const;

/** O'zbekcha sana: "12-dek, 2026" uslubida (ICU ma'lumotiga bog'liq emas). */
function formatUzDate(d: Date, locale: 'uz-Latn' | 'uz-Cyrl', opts: Intl.DateTimeFormatOptions) {
  const m = UZ_MONTHS[locale];
  const parts: string[] = [];
  const month = opts.month === 'long' ? m.long[d.getMonth()] : opts.month ? m.short[d.getMonth()] : '';
  if (opts.day && month) parts.push(`${d.getDate()}-${month}`);
  else if (month) parts.push(month);
  else if (opts.day) parts.push(String(d.getDate()));
  let out = parts.join(' ');
  if (opts.year) out += `${out ? ', ' : ''}${opts.year === '2-digit' ? String(d.getFullYear()).slice(2) : d.getFullYear()}`;
  if (opts.hour) out += `${out ? ', ' : ''}${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return out;
}

export function formatDate(iso: string | Date | null | undefined, locale: Locale, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }) {
  if (!iso) return '—';
  const d = typeof iso === 'string' ? new Date(iso.length === 10 ? `${iso}T00:00:00` : iso) : iso;
  if (Number.isNaN(d.getTime())) return '—';
  if (isUz(locale)) return formatUzDate(d, locale as 'uz-Latn', opts);
  return new Intl.DateTimeFormat(intlLocale(locale), opts).format(d);
}

export function formatDateTime(iso: string | Date | null | undefined, locale: Locale) {
  return formatDate(iso, locale, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function formatDuration(totalSec: number) {
  const s = Math.max(0, Math.round(totalSec));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = bytes / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(v >= 10 ? 0 : 1)} ${units[i]}`;
}

/** Nisbiy o'zgarish (0.12 = +12%). Oldingi qiymat 0 bo'lsa null. */
export function delta(current: number, previous: number): number | null {
  if (!previous) return null;
  return (current - previous) / previous;
}

const REL: Record<Locale, { now: string; m: string; h: string; d: string }> = {
  'uz-Latn': { now: 'hozirgina', m: '{n} daq. oldin', h: '{n} soat oldin', d: '{n} kun oldin' },
  'uz-Cyrl': { now: 'ҳозиргина', m: '{n} дақ. олдин', h: '{n} соат олдин', d: '{n} кун олдин' },
  ru: { now: 'только что', m: '{n} мин назад', h: '{n} ч назад', d: '{n} дн назад' },
  en: { now: 'just now', m: '{n} min ago', h: '{n} h ago', d: '{n} d ago' },
};

/** Nisbiy vaqt ("5 daq. oldin"); 7 kundan eski bo'lsa — sana. */
export function formatRelative(iso: string | Date, locale: Locale, now: number = Date.now()) {
  const t = typeof iso === 'string' ? Date.parse(iso) : iso.getTime();
  const min = Math.round((now - t) / 60_000);
  const s = REL[locale];
  if (min < 1) return s.now;
  if (min < 60) return s.m.replace('{n}', String(min));
  if (min < 60 * 24) return s.h.replace('{n}', String(Math.floor(min / 60)));
  if (min < 60 * 24 * 7) return s.d.replace('{n}', String(Math.floor(min / 1440)));
  return formatDate(new Date(t), locale);
}
