import type { Prisma } from '@prisma/client';
import { nextMonth, tashkentMonth, tashkentMonthRange } from './royalty-rules';

/**
 * Platforma ulushini o'zgartirish qoidalari. Oylar — 'YYYY-MM-01' (Toshkent oyi).
 * Oshirish faqat e'londan kamida `noticeDays` kun keyin boshlanadigan oydan; ungacha avval e'lon qilingan ulush saqlanadi.
 */
export interface SharePoint {
  month: string;
  shareBps: number;
}
export interface ShareChange extends SharePoint {
  /** Shu oyda bundan oldin amal qilishi kerak bo'lgan ulush. */
  prevBps: number;
}

const DAY_MS = 86_400_000;
const TZ_MS = 5 * 3_600_000;

export const monthDate = (month: string) => new Date(`${month}T00:00:00Z`);
export const dateMonth = (d: Date) => d.toISOString().slice(0, 10);

/** Bugun e'lon qilingan oshirish eng erta qaysi oydan kuchga kiradi. */
export function earliestRaiseMonth(now: Date, noticeDays: number): string {
  // E'lon qilingan kun muddatga kirmaydi: sanoq ertasi kunning boshidan (Toshkent vaqti).
  const ready =
    Math.floor((now.getTime() + TZ_MS) / DAY_MS + 1) * DAY_MS - TZ_MS + noticeDays * DAY_MS;
  let m = nextMonth(tashkentMonth(now));
  while (tashkentMonthRange(m).start.getTime() < ready) m = nextMonth(m);
  return m;
}

/** `month` oyida amaldagi ulush (`points` — oy bo'yicha o'sish tartibida); hech biri boshlanmagan bo'lsa — null. */
export function rateAt(points: readonly SharePoint[], month: string): number | null {
  let v: number | null = null;
  for (const p of points) if (p.month <= month) v = p.shareBps;
  return v;
}

/**
 * Standart ulushni `target` ga o'tkazish: `earliest` dan boshlab — `target`; undan oldingi oylarda ulush faqat
 * kamayadi (avval e'lon qilingan oshirish o'z kuchida qoladi). Qaytaradi: yoziladigan yoki yangilanadigan oylar.
 */
export function planStandardChange(
  points: readonly SharePoint[],
  target: number,
  start: string,
  earliest: string,
): ShareChange[] {
  const existing = new Map(points.map((p) => [p.month, p.shareBps]));
  const months = [
    ...new Set([start, earliest, ...points.map((p) => p.month).filter((m) => m > start)]),
  ].sort();
  const out: ShareChange[] = [];
  let running = rateAt(
    points.filter((p) => p.month < start),
    start,
  );
  for (const month of months) {
    const old = rateAt(points, month) ?? target;
    const shareBps = month < earliest ? Math.min(target, old) : target;
    const own = existing.get(month);
    if (own === undefined ? shareBps !== (running ?? old) : own !== shareBps)
      out.push({ month, shareBps, prevBps: old });
    running = shareBps;
  }
  return out;
}

/** Ulush jadvallarini bir vaqtda faqat bitta tranzaksiya o'zgartiradi. */
export const lockShares = (tx: Prisma.TransactionClient) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('platform_share'))`;

/** Joriy oy hisoboti tasdiqlangan yoki yopilganmi (unda joriy oydan o'zgartirib bo'lmaydi). */
export const monthLocked = async (tx: Prisma.TransactionClient, month: string) =>
  (await tx.royaltyPeriod.count({
    where: { periodStart: monthDate(month), status: { notIn: ['open', 'calculated'] } },
  })) > 0;

/** Tarix boshi: birinchi o'zgarishgacha amal qilgan ulush shu oydan yoziladi (barcha o'tgan oylar uchun). */
const BASE_MONTH = '2020-01-01';

/** `platform_share_bps` yozilishidan OLDIN, shu tranzaksiyada chaqiriladi (`SettingsService.set`). */
export async function recordStandardShare(
  tx: Prisma.TransactionClient,
  o: { target: number; fallbackBps: number; noticeDays: number; actorUserId?: string; now?: Date },
): Promise<void> {
  await lockShares(tx);
  const now = o.now ?? new Date();
  const createdById = o.actorUserId ?? null;
  let rows = await tx.platformShareStandard.findMany({ orderBy: { validFrom: 'asc' } });
  if (!rows.length) {
    const old = await tx.setting.findUnique({ where: { key: 'platform_share_bps' } });
    const shareBps = typeof old?.value === 'number' ? old.value : o.fallbackBps;
    rows = [
      await tx.platformShareStandard.create({
        data: { shareBps, validFrom: monthDate(BASE_MONTH), notifiedAt: now, createdById },
      }),
    ];
  }
  const current = tashkentMonth(now);
  const plan = planStandardChange(
    rows.map((r) => ({ month: dateMonth(r.validFrom), shareBps: r.shareBps })),
    o.target,
    (await monthLocked(tx, current)) ? nextMonth(current) : current,
    earliestRaiseMonth(now, o.noticeDays),
  );
  for (const { month, shareBps, prevBps } of plan) {
    const validFrom = monthDate(month);
    // Xabari hali yuborilmagan yozuv tuzatilsa — sherik ko'rgan oxirgi qiymat saqlanadi.
    const unsent = rows.find((r) => dateMonth(r.validFrom) === month && !r.notifiedAt);
    const data = {
      shareBps,
      prevBps: unsent ? unsent.prevBps : prevBps,
      notifiedAt: null,
      createdById,
    };
    await tx.platformShareStandard.upsert({
      where: { validFrom },
      create: { ...data, validFrom },
      update: data,
    });
  }
}
