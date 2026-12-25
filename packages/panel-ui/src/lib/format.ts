/**
 * Panellar uchun formatlash — `@zornavo/shared` dagi yagona qoidalar ustidan yupqa adapter
 * (o'zbekcha: bo'shliq bilan guruhlash, "so'm", o'zbekcha oy nomlari ICU'siz, Toshkent vaqti).
 * Eski chaqiruvlar Intl.DateTimeFormatOptions uzatadi — ular shared `DateOptions` ga o'giriladi.
 */
import {
  formatCompact as sharedCompact,
  formatDate as sharedDate,
  formatNumber as sharedNumber,
  formatPercent as sharedPercent,
  formatRelative as sharedRelative,
  formatUzs as sharedUzs,
  intlLocale as sharedIntlLocale,
  type DateOptions,
  type Locale,
} from '@zornavo/shared';

export function intlLocale(locale: Locale): string {
  return sharedIntlLocale(locale);
}

export function formatNumber(value: number, locale: Locale, opts?: Intl.NumberFormatOptions) {
  return sharedNumber(value, locale, {
    maxFraction: opts?.maximumFractionDigits ?? 0,
    minFraction: opts?.minimumFractionDigits ?? 0,
  });
}

export function formatCompact(value: number, locale: Locale) {
  return sharedCompact(value, locale);
}

export function formatUzs(value: number, locale: Locale) {
  return sharedUzs(value, locale);
}

export function formatPercent(value: number, locale: Locale, digits = 1) {
  return sharedPercent(value, locale, digits);
}

function toDateOptions(o: Intl.DateTimeFormatOptions): DateOptions {
  return {
    day: !!o.day,
    month:
      o.month === 'long'
        ? 'long'
        : o.month === 'numeric' || o.month === '2-digit'
          ? 'numeric'
          : o.month
            ? 'short'
            : false,
    year: !!o.year,
    time: !!o.hour,
    weekday: !!o.weekday,
  };
}

export function formatDate(
  iso: string | Date | null | undefined,
  locale: Locale,
  opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' },
) {
  return sharedDate(iso, locale, toDateOptions(opts));
}

export function formatDateTime(iso: string | Date | null | undefined, locale: Locale) {
  return sharedDate(iso, locale, { month: 'short', time: true });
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

/** Nisbiy vaqt ("5 daq. oldin"); 7 kundan eski bo'lsa — sana. */
export function formatRelative(iso: string | Date, locale: Locale, now: number = Date.now()) {
  return sharedRelative(iso, locale, now);
}
