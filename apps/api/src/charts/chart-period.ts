import type { ChartPeriod } from '@zornavo/shared';

/** UTC sana (vaqtsiz) — `daily_*_stats.date` va `charts.period_start` bilan bir xil. */
export const utcDay = (d: Date) =>
  new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
export const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);
export const isoDate = (d: Date) => d.toISOString().slice(0, 10);

export function parseIsoDate(s: string): Date {
  const d = new Date(`${s}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime()) || isoDate(d) !== s) throw new Error(`Noto'g'ri sana: ${s}`);
  return d;
}

/** Sana tushadigan davr: kun; ISO hafta (dushanba–yakshanba); kalendar oyi. Chegaralar qo'shilgan (inclusive). */
export function periodContaining(period: ChartPeriod, date: Date): { start: Date; end: Date } {
  const d = utcDay(date);
  if (period === 'daily') return { start: d, end: d };
  if (period === 'weekly') {
    const dow = (d.getUTCDay() + 6) % 7; // dushanba = 0
    const start = addDays(d, -dow);
    return { start, end: addDays(start, 6) };
  }
  const start = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
  const end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0));
  return { start, end };
}

/** Oxirgi to'liq tugagan davr (`now` ga nisbatan): kecha / o'tgan hafta / o'tgan oy. */
export function lastCompletePeriod(
  period: ChartPeriod,
  now = new Date(),
): { start: Date; end: Date } {
  const today = utcDay(now);
  if (period === 'daily') return periodContaining('daily', addDays(today, -1));
  if (period === 'weekly')
    return periodContaining('weekly', addDays(periodContaining('weekly', today).start, -1));
  return periodContaining('monthly', addDays(periodContaining('monthly', today).start, -1));
}

/** Oldingi davr (pozitsiya o'zgarishi, cho'qqi, davrlar soni uchun). */
export function previousPeriod(period: ChartPeriod, start: Date): { start: Date; end: Date } {
  return periodContaining(period, addDays(start, -1));
}
