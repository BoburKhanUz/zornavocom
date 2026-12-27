import type { BillingPeriod } from '@prisma/client';

const DAY = 86_400_000;
/** Asia/Tashkent = UTC+5, DST yo'q. */
export const TASHKENT_OFFSET_MS = 5 * 3_600_000;

/** Davr qo'shish (UTC). Oy/yil: kun oxirgi kunga qisiladi (31-yanvar + 1 oy = 28/29-fevral). */
export function addPeriod(from: Date, period: BillingPeriod, count = 1): Date {
  switch (period) {
    case 'day':
      return new Date(from.getTime() + count * DAY);
    case 'week':
      return new Date(from.getTime() + count * 7 * DAY);
    case 'month':
      return addMonths(from, count);
    case 'year':
      return addMonths(from, 12 * count);
  }
}

function addMonths(from: Date, months: number): Date {
  const d = new Date(from.getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d;
}

export const addDays = (from: Date, days: number) => new Date(from.getTime() + days * DAY);
export const addHours = (from: Date, hours: number) => new Date(from.getTime() + hours * 3_600_000);

/**
 * [start, end) oraliqni Toshkent kalendar oylariga bo'ladi: har oy uchun {monthStart (sana, UTC yarim tun), ms}.
 * Daromadni tan olish (revenue_recognitions) uchun.
 */
export function splitByTashkentMonths(start: Date, end: Date): { month: Date; ms: number }[] {
  const out: { month: Date; ms: number }[] = [];
  let cur = start.getTime();
  const stop = end.getTime();
  while (cur < stop) {
    const local = new Date(cur + TASHKENT_OFFSET_MS);
    const y = local.getUTCFullYear();
    const m = local.getUTCMonth();
    const nextMonthStartUtc = Date.UTC(y, m + 1, 1) - TASHKENT_OFFSET_MS;
    const segEnd = Math.min(stop, nextMonthStartUtc);
    out.push({ month: new Date(Date.UTC(y, m, 1)), ms: segEnd - cur });
    cur = segEnd;
  }
  return out;
}

export const addMinutes = (from: Date, minutes: number) =>
  new Date(from.getTime() + minutes * 60_000);
