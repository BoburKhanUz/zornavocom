import { Injectable } from '@nestjs/common';
import { Prisma, type ChartPeriod } from '@prisma/client';
import { PrismaService } from '../../../api/src/prisma/prisma.service';
import { utcDay } from './stats';

const TOP_OVERALL = 100;
const TOP_GENRE = 50;
/** Mamlakat chartlari (daily_track_stats.by_country). */
const CHART_COUNTRIES = ['UZ'];

/** Davr chegaralari (UTC sanalar, ikkalasi ham kiradi). Haftalik — dushanba..yakshanba, oylik — kalendar oy. */
export function chartWindow(period: ChartPeriod, date?: string): { start: string; end: string; prevStart: string } {
  const { start: d } = utcDay(date);
  const iso = (x: Date) => x.toISOString().slice(0, 10);
  if (period === 'daily') return { start: iso(d), end: iso(d), prevStart: iso(new Date(d.getTime() - 86400_000)) };
  if (period === 'weekly') {
    const dow = (d.getUTCDay() + 6) % 7; // 0 = dushanba
    const end = new Date(d.getTime() + (6 - dow) * 86400_000);
    const start = new Date(end.getTime() - 6 * 86400_000);
    // Davr hali tugamagan bo'lsa (masalan chorshanba) — oldingi to'liq hafta.
    if (end > d && dow !== 6) {
      const e2 = new Date(start.getTime() - 86400_000);
      return { start: iso(new Date(e2.getTime() - 6 * 86400_000)), end: iso(e2), prevStart: iso(new Date(e2.getTime() - 13 * 86400_000)) };
    }
    return { start: iso(start), end: iso(end), prevStart: iso(new Date(start.getTime() - 7 * 86400_000)) };
  }
  const start = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
  const end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0));
  const prev = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1));
  return { start: iso(start), end: iso(end), prevStart: iso(prev) };
}

/**
 * Chart snapshot: daily_track_stats yig'indisi bo'yicha umumiy (top 100), janr (top 50) va mamlakat chartlari.
 * Oldingi davrga nisbatan pozitsiya, eng yuqori pozitsiya va chartdagi davrlar soni. Idempotent (davr qayta
 * hisoblansa yozuvlar almashtiriladi). Faqat nashr etilgan treklar.
 */
@Injectable()
export class ChartBuilder {
  constructor(private readonly prisma: PrismaService) {}

  async snapshot(period: ChartPeriod, date?: string): Promise<{ charts: number; start: string; end: string }> {
    const w = chartWindow(period, date);
    let charts = 0;
    const overall = await this.top(w.start, w.end, null, null, TOP_OVERALL);
    if (await this.write(period, null, null, w, overall)) charts++;
    const genres = await this.prisma.genre.findMany({ select: { id: true } });
    for (const g of genres) {
      const rows = await this.top(w.start, w.end, g.id, null, TOP_GENRE);
      if (rows.length && (await this.write(period, g.id, null, w, rows))) charts++;
    }
    for (const c of CHART_COUNTRIES) {
      const rows = await this.top(w.start, w.end, null, c, TOP_OVERALL);
      if (rows.length && (await this.write(period, null, c, w, rows))) charts++;
    }
    return { charts, start: w.start, end: w.end };
  }

  private top(start: string, end: string, genreId: string | null, country: string | null, limit: number): Promise<{ track_id: string; plays: number }[]> {
    const playsExpr = country ? Prisma.sql`sum(coalesce((s.by_country->>${country})::int, 0))` : Prisma.sql`sum(s.plays)`;
    return this.prisma.$queryRaw<{ track_id: string; plays: number }[]>(Prisma.sql`
      SELECT s.track_id, (${playsExpr})::int AS plays
      FROM daily_track_stats s JOIN tracks t ON t.id = s.track_id
      WHERE s.date BETWEEN ${start}::date AND ${end}::date AND t.status = 'published' AND t.deleted_at IS NULL
        ${genreId ? Prisma.sql`AND t.genre_id = ${genreId}::uuid` : Prisma.empty}
      GROUP BY s.track_id HAVING (${playsExpr}) > 0
      ORDER BY plays DESC, s.track_id LIMIT ${limit}`);
  }

  private async write(period: ChartPeriod, genreId: string | null, countryCode: string | null, w: { start: string; end: string; prevStart: string }, rows: { track_id: string; plays: number }[]): Promise<boolean> {
    const periodStart = new Date(`${w.start}T00:00:00Z`);
    const prev = await this.prisma.chart.findFirst({
      where: { period, genreId, countryCode, periodStart: new Date(`${w.prevStart}T00:00:00Z`) },
      select: { entries: { select: { trackId: true, position: true, peakPosition: true, weeksOnChart: true } } },
    });
    const prevMap = new Map((prev?.entries ?? []).map((e) => [e.trackId, e]));
    await this.prisma.$transaction(async (tx) => {
      let chart = await tx.chart.findFirst({ where: { period, genreId, countryCode, periodStart }, select: { id: true } });
      if (!chart) {
        chart = await tx.chart.create({
          data: { period, genreId, countryCode, periodStart, periodEnd: new Date(`${w.end}T00:00:00Z`), publishedAt: new Date() },
          select: { id: true },
        });
      } else {
        await tx.chartEntry.deleteMany({ where: { chartId: chart.id } });
        await tx.chart.update({ where: { id: chart.id }, data: { publishedAt: new Date() } });
      }
      await tx.chartEntry.createMany({
        data: rows.map((r, i) => {
          const p = prevMap.get(r.track_id);
          const position = i + 1;
          return {
            chartId: chart!.id,
            position,
            trackId: r.track_id,
            plays: r.plays,
            previousPosition: p?.position ?? null,
            peakPosition: Math.min(position, p?.peakPosition ?? position),
            weeksOnChart: (p?.weeksOnChart ?? 0) + 1,
          };
        }),
      });
    });
    return true;
  }
}
