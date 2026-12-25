/**
 * Raqam, pul va sana formatlash — barcha klientlar (web, mobil, studio, admin) va worker uchun yagona qoidalar.
 *
 * Brauzer/Hermes ICU'larining ko'pida `uz` ma'lumoti yo'q yoki to'liq emas ("2026 M12 12", "2.5M"), shuning uchun
 * o'zbek (lotin/kirill) uchun formatlash qo'lda: minglik ajratuvchi — bo'shliq (NBSP), kasr — vergul, oy nomlari jadvaldan.
 * Sana/vaqt doim Toshkent vaqti (UTC+5) bo'yicha.
 */

export const UZ_TIMEZONE = 'Asia/Tashkent';
/** Bo'linmas bo'shliq: "25 000 so'm" qatorga bo'linib ketmasin. */
export const NBSP = '\u00a0';

type AnyLocale = string;
type UzScript = 'uz-Latn' | 'uz-Cyrl';

export const UZ_MONTHS: Record<UzScript, { long: readonly string[]; short: readonly string[] }> = {
  'uz-Latn': {
    long: [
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
    short: ['yan', 'fev', 'mar', 'apr', 'may', 'iyn', 'iyl', 'avg', 'sen', 'okt', 'noy', 'dek'],
  },
  'uz-Cyrl': {
    long: [
      'январ',
      'феврал',
      'март',
      'апрел',
      'май',
      'июн',
      'июл',
      'август',
      'сентябр',
      'октябр',
      'ноябр',
      'декабр',
    ],
    short: ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'],
  },
};

const UZ_YEAR: Record<UzScript, string> = { 'uz-Latn': 'yil', 'uz-Cyrl': 'йил' };

export const UZ_WEEKDAYS: Record<UzScript, readonly string[]> = {
  // 0 = yakshanba (Date#getDay bilan mos)
  'uz-Latn': ['yakshanba', 'dushanba', 'seshanba', 'chorshanba', 'payshanba', 'juma', 'shanba'],
  'uz-Cyrl': ['якшанба', 'душанба', 'сешанба', 'чоршанба', 'пайшанба', 'жума', 'шанба'],
};

const UNITS = {
  'uz-Latn': { k: 'ming', m: 'mln', b: 'mlrd', sum: 'soʻm' },
  'uz-Cyrl': { k: 'минг', m: 'млн', b: 'млрд', sum: 'сўм' },
  ru: { k: 'тыс.', m: 'млн', b: 'млрд', sum: 'сум' },
  en: { k: 'K', m: 'M', b: 'B', sum: 'UZS' },
} as const;

/** Intl uchun BCP-47 teg. */
export function intlLocale(locale: AnyLocale): string {
  return locale === 'uz-Latn'
    ? 'uz-Latn-UZ'
    : locale === 'uz-Cyrl'
      ? 'uz-Cyrl-UZ'
      : locale === 'ru'
        ? 'ru-RU'
        : locale === 'en'
          ? 'en-GB'
          : locale;
}

export const isUzLocale = (l: AnyLocale): l is UzScript => l === 'uz-Latn' || l === 'uz-Cyrl';
/** Bo'shliq bilan guruhlanadigan tillar (o'zbek, rus). */
const spaceGrouped = (l: AnyLocale) => isUzLocale(l) || l === 'ru' || l.startsWith('ru-');

function units(locale: AnyLocale) {
  return UNITS[(locale in UNITS ? locale : 'en') as keyof typeof UNITS];
}

export interface NumberOptions {
  /** Kasr qismidagi eng ko'p raqamlar (standart 0; ortiqcha nollar olib tashlanadi). */
  maxFraction?: number;
  /** Kasr qismidagi eng kam raqamlar (masalan, pul uchun 2). */
  minFraction?: number;
  /** Musbat son oldiga "+" (o'zgarish ko'rsatkichlari uchun). */
  signed?: boolean;
}

/** 1234567.5 → "1 234 567,5" (uz/ru), "1,234,567.5" (en). */
export function formatNumber(value: number, locale: AnyLocale, opts: NumberOptions = {}): string {
  if (!Number.isFinite(value)) return '—';
  const { maxFraction = 0, minFraction = 0, signed = false } = opts;
  if (!spaceGrouped(locale)) {
    const s = new Intl.NumberFormat(intlLocale(locale), {
      maximumFractionDigits: maxFraction,
      minimumFractionDigits: minFraction,
    }).format(value);
    return signed && value > 0 ? `+${s}` : s;
  }
  const neg = value < 0;
  const fixed = Math.abs(value).toFixed(Math.max(maxFraction, minFraction));
  const [int, rawFrac = ''] = fixed.split('.');
  let frac = rawFrac;
  frac = frac.replace(/0+$/, '');
  while (frac.length < minFraction) frac += '0';
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
  const body = frac ? `${grouped},${frac}` : grouped;
  return neg && /[1-9]/.test(body) ? `-${body}` : signed && value > 0 ? `+${body}` : body;
}

/** Ixcham yozuv: 12 500 → "12,5 ming" / "12,5 тыс." / "12.5K"; 10 000 dan kichik sonlar to'liq. */
export function formatCompact(value: number, locale: AnyLocale): string {
  const abs = Math.abs(value);
  if (abs < 10_000) return formatNumber(value, locale);
  const u = units(locale);
  const [div, unit] = abs >= 1e9 ? [1e9, u.b] : abs >= 1e6 ? [1e6, u.m] : [1e3, u.k];
  const n = formatNumber(value / div, locale, { maxFraction: 1 });
  return locale === 'en' ? `${n}${unit}` : `${n}${NBSP}${unit}`;
}

/** So'm (butun so'm, tiyinsiz): "25 000 so'm", "25 000 сўм", "25 000 сум", "25,000 UZS". */
export function formatUzs(
  amount: number,
  locale: AnyLocale,
  opts: { fraction?: boolean } = {},
): string {
  const n = formatNumber(
    opts.fraction ? amount : Math.round(amount),
    locale,
    opts.fraction ? { maxFraction: 2 } : {},
  );
  return `${n}${NBSP}${units(locale).sum}`;
}

/** Tiyin (minor) → so'm matni. */
export function formatUzsMinor(
  minor: number,
  locale: AnyLocale,
  opts: { fraction?: boolean } = {},
): string {
  return formatUzs(minor / 100, locale, opts);
}

/** 0.125 → "12,5%" (uz/ru), "12.5%" (en). */
export function formatPercent(
  ratio: number,
  locale: AnyLocale,
  digits = 1,
  opts: { signed?: boolean } = {},
): string {
  const s = formatNumber(ratio * 100, locale, { maxFraction: digits, signed: opts.signed });
  return locale === 'ru' ? `${s}${NBSP}%` : `${s}%`;
}

export interface TashkentParts {
  year: number;
  month: number; // 1–12
  day: number;
  hour: number;
  minute: number;
  weekday: number; // 0 = yakshanba
}

/** Sanani Toshkent vaqti bo'yicha qismlarga ajratadi (Intl'ning raqamli qismi barcha muhitlarda bor). */
export function tashkentParts(d: Date): TashkentParts {
  // Toshkent: doimiy UTC+5, yozgi vaqt yo'q — Intl timeZone ma'lumoti bo'lmagan muhitlarda ham to'g'ri.
  const t = new Date(d.getTime() + 5 * 3_600_000);
  return {
    year: t.getUTCFullYear(),
    month: t.getUTCMonth() + 1,
    day: t.getUTCDate(),
    hour: t.getUTCHours(),
    minute: t.getUTCMinutes(),
    weekday: t.getUTCDay(),
  };
}

export type DateInput = string | number | Date | null | undefined;

export function toDate(v: DateInput): Date | null {
  if (v === null || v === undefined || v === '') return null;
  // "2026-12-12" — kalendar sanasi: Toshkent yarim tuni sifatida talqin qilinadi
  const d =
    typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
      ? new Date(`${v}T00:00:00+05:00`)
      : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

export interface DateOptions {
  /** 'long' — "12-dekabr", 'short' — "12-dek", 'numeric' — "12.12.2026", false — oysiz. Standart 'long'. */
  month?: 'long' | 'short' | 'numeric' | false;
  /** Kun ko'rsatilsinmi (standart true). */
  day?: boolean;
  /** Yil ko'rsatilsinmi (standart true). */
  year?: boolean;
  /** Vaqt (HH:mm) qo'shilsinmi. */
  time?: boolean;
  /** Hafta kuni nomi qo'shilsinmi. */
  weekday?: boolean;
  /** O'zbekcha rasmiy uzun shakl: "2026-yil 12-dekabr" (faqat uz-Latn/uz-Cyrl, oy nomi bilan). */
  yearFirst?: boolean;
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Sana (Toshkent vaqti):
 *  - uz-Latn: "12-dekabr, 2026", "12-dek, 2026, 14:05", raqamli: "12.12.2026"
 *  - uz-Cyrl: "12-декабр, 2026"
 *  - ru/en: Intl (timeZone: Asia/Tashkent)
 */
export function formatDate(value: DateInput, locale: AnyLocale, opts: DateOptions = {}): string {
  const d = toDate(value);
  if (!d) return '—';
  const {
    month = 'long',
    day = true,
    year = true,
    time = false,
    weekday = false,
    yearFirst = false,
  } = opts;
  if (isUzLocale(locale)) {
    const p = tashkentParts(d);
    let out: string;
    if (month === 'numeric') {
      out = [day ? pad(p.day) : null, pad(p.month), year ? p.year : null]
        .filter((x) => x !== null)
        .join('.');
    } else {
      const m = month ? UZ_MONTHS[locale][month][p.month - 1] : '';
      out = day && m ? `${p.day}-${m}` : m || (day ? String(p.day) : '');
      if (year && yearFirst && m) out = `${p.year}-${UZ_YEAR[locale]} ${out}`;
      else if (year) out += `${out ? (day ? ', ' : ' ') : ''}${p.year}`;
    }
    if (weekday) out = `${UZ_WEEKDAYS[locale][p.weekday]}, ${out}`;
    if (time) out += `${out ? ', ' : ''}${pad(p.hour)}:${pad(p.minute)}`;
    return out;
  }
  const o: Intl.DateTimeFormatOptions = { timeZone: UZ_TIMEZONE };
  if (day) o.day = month === 'numeric' ? '2-digit' : 'numeric';
  if (month) o.month = month === 'numeric' ? '2-digit' : month;
  if (year) o.year = 'numeric';
  if (weekday) o.weekday = 'long';
  if (time) Object.assign(o, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return new Intl.DateTimeFormat(intlLocale(locale), o).format(d).replace(/\s*г\.$/, '');
}

export function formatDateTime(
  value: DateInput,
  locale: AnyLocale,
  opts: Omit<DateOptions, 'time'> = { month: 'short' },
): string {
  return formatDate(value, locale, { ...opts, time: true });
}

/** Faqat vaqt: "14:05" (Toshkent). */
export function formatTime(value: DateInput): string {
  const d = toDate(value);
  if (!d) return '—';
  const p = tashkentParts(d);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

/** Oy va yil: "dekabr 2026" / "декабр 2026" / "декабрь 2026" / "December 2026" (royalti davrlari, hisobotlar). */
export function formatMonth(value: DateInput, locale: AnyLocale, short = false): string {
  const d = toDate(value);
  if (!d) return '—';
  if (isUzLocale(locale)) {
    const p = tashkentParts(d);
    return `${UZ_MONTHS[locale][short ? 'short' : 'long'][p.month - 1]} ${p.year}`;
  }
  return new Intl.DateTimeFormat(intlLocale(locale), {
    timeZone: UZ_TIMEZONE,
    month: short ? 'short' : 'long',
    year: 'numeric',
  })
    .format(d)
    .replace(/\s*г\.$/, '');
}

const REL = {
  'uz-Latn': { now: 'hozirgina', m: '{n} daq. oldin', h: '{n} soat oldin', d: '{n} kun oldin' },
  'uz-Cyrl': { now: 'ҳозиргина', m: '{n} дақ. олдин', h: '{n} соат олдин', d: '{n} кун олдин' },
  ru: { now: 'только что', m: '{n} мин назад', h: '{n} ч назад', d: '{n} дн назад' },
  en: { now: 'just now', m: '{n} min ago', h: '{n} h ago', d: '{n} d ago' },
} as const;

/** Nisbiy vaqt ("5 daq. oldin"); 7 kundan eski bo'lsa — qisqa sana. */
export function formatRelative(
  value: DateInput,
  locale: AnyLocale,
  now: number = Date.now(),
): string {
  const d = toDate(value);
  if (!d) return '—';
  const min = Math.round((now - d.getTime()) / 60_000);
  const s = REL[(locale in REL ? locale : 'en') as keyof typeof REL];
  if (min < 1) return s.now;
  if (min < 60) return s.m.replace('{n}', String(min));
  if (min < 60 * 24) return s.h.replace('{n}', String(Math.floor(min / 60)));
  if (min < 60 * 24 * 7) return s.d.replace('{n}', String(Math.floor(min / 1440)));
  return formatDate(d, locale, { month: 'short' });
}

/** 222 → "3:42", 3725 → "1:02:05" */
export function formatDuration(totalSec: number): string {
  if (!Number.isFinite(totalSec) || totalSec < 0) return '0:00';
  const s = Math.floor(totalSec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}
