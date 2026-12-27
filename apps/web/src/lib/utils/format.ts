/*
 * Brauzerlarning ko'pchiligi (Chrome'ning qisqartirilgan ICU'si) o'zbek tili uchun ma'lumotga ega emas:
 * "2026 M12 12", "2.5M" kabi chiqadi. Formatlash qoidalari `@zornavo/shared` da (barcha ilovalar uchun yagona);
 * bu fayl web'ning eski imzolarini saqlaydigan yupqa adapter.
 */
import {
  formatCompact as sharedCompact,
  formatDate as sharedDate,
  formatDuration as sharedDuration,
  formatNumber as sharedNumber,
} from '@zornavo/shared';

/** 222 → "3:42", 3725 → "1:02:05" */
export function formatDuration(totalSec: number): string {
  return sharedDuration(totalSec);
}

export function formatCompact(n: number, locale: string): string {
  return sharedCompact(n, locale);
}

export function formatNumber(n: number, locale: string): string {
  return sharedNumber(n, locale);
}

/**
 * Sana (Toshkent vaqti). O'zbekcha: "2026-yil 12-dekabr", vaqt bilan: "12-dekabr, 14:05".
 * ru/en — Intl (timeZone: Asia/Tashkent).
 */
export function formatDate(
  iso: string | null | undefined,
  locale: string,
  opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric' },
): string {
  if (!iso) return '';
  const out = sharedDate(iso, locale, {
    day: !!opts.day,
    month:
      opts.month === 'long'
        ? 'long'
        : opts.month === 'numeric' || opts.month === '2-digit'
          ? 'numeric'
          : opts.month
            ? 'short'
            : false,
    year: !!opts.year,
    time: !!opts.hour,
    weekday: !!opts.weekday,
    yearFirst: true,
  });
  return out === '—' ? '' : out;
}

export const yearOf = (iso: string | null | undefined) => (iso ? iso.slice(0, 4) : '');
