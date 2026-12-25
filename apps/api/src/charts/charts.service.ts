import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  CHART_PERIODS,
  DISCOVERY_CACHE_TAGS,
  type Chart,
  type ChartItem,
  type ChartList,
  type ChartPeriod,
  type ChartQuery,
  type ChartType,
} from '@zornavo/shared';
import { Errors } from '../common/errors/app-exception';
import { CatalogReadService, pickI18n } from '../discovery/common/catalog-read.service';
import { DiscoveryCacheService } from '../discovery/common/discovery-cache.service';
import type { Viewer } from '../discovery/common/viewer';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import {
  isoDate,
  lastCompletePeriod,
  parseIsoDate,
  periodContaining,
  previousPeriod,
} from './chart-period';

type Ranked = { id: string; plays: number };

export interface ChartBuildResult {
  period: ChartPeriod;
  periodStart: string;
  periodEnd: string;
  charts: { genreId: string | null; country: string | null; entries: number }[];
}

/**
 * Chartlar `daily_track_stats` / `daily_artist_stats` agregatlaridan quriladi (xom play_events emas).
 * Trek chartlari `charts` + `chart_entries` ga snapshot sifatida yoziladi (umumiy, har mamlakat
 * `charts_config.countries`, har asosiy janr); albom/artist chartlari o'qishda hisoblanadi va keshlanadi
 * (sxemada chart_entries faqat trek uchun). Worker `discovery` navbatidan `charts.build` ni chaqiradi.
 */
@Injectable()
export class ChartsService {
  private readonly logger = new Logger(ChartsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly read: CatalogReadService,
    private readonly cache: DiscoveryCacheService,
    private readonly settings: SettingsService,
  ) {}

  // ---------- Qurish ----------
  private async rankTracks(
    start: Date,
    end: Date,
    size: number,
    genreId: string | null,
    country: string | null,
  ): Promise<Ranked[]> {
    const playsExpr = country
      ? Prisma.sql`COALESCE((s.by_country ->> ${country})::int, 0)`
      : Prisma.sql`s.plays`;
    const genreSql = genreId ? Prisma.sql`AND t.genre_id = ${genreId}::uuid` : Prisma.empty;
    const rows = await this.prisma.$queryRaw<{ id: string; plays: number }[]>`
      SELECT s.track_id AS id, SUM(${playsExpr})::int AS plays
      FROM daily_track_stats s JOIN tracks t ON t.id = s.track_id
      WHERE s.date BETWEEN ${start}::date AND ${end}::date
        AND t.status = 'published' AND t.deleted_at IS NULL ${genreSql}
      GROUP BY s.track_id
      HAVING SUM(${playsExpr}) > 0
      ORDER BY plays DESC, SUM(s.unique_listeners) DESC, s.track_id
      LIMIT ${size}`;
    return rows.map((r) => ({ id: r.id, plays: Number(r.plays) }));
  }

  /** Bitta davr uchun barcha trek chartlarini quradi (idempotent: qayta ishga tushirsa almashtiradi). */
  async build(period: ChartPeriod, date?: string): Promise<ChartBuildResult> {
    const { start, end } = date
      ? periodContaining(period, parseIsoDate(date))
      : lastCompletePeriod(period);
    const cfg = await this.settings.get('charts_config');
    const scopes: { genreId: string | null; country: string | null }[] = [
      { genreId: null, country: null },
    ];
    for (const c of cfg.countries) scopes.push({ genreId: null, country: c });
    if (cfg.genreCharts) {
      const genres = await this.prisma.genre.findMany({
        where: { isActive: true, parentId: null },
        select: { id: true },
      });
      for (const g of genres) scopes.push({ genreId: g.id, country: null });
    }
    const result: ChartBuildResult = {
      period,
      periodStart: isoDate(start),
      periodEnd: isoDate(end),
      charts: [],
    };
    for (const scope of scopes) {
      const ranked = await this.rankTracks(start, end, cfg.size, scope.genreId, scope.country);
      if (!ranked.length && (scope.genreId || scope.country)) continue;
      await this.saveSnapshot(period, start, end, scope.genreId, scope.country, ranked);
      result.charts.push({ ...scope, entries: ranked.length });
    }
    await this.cache.invalidate([DISCOVERY_CACHE_TAGS.charts, DISCOVERY_CACHE_TAGS.home]);
    this.logger.log(
      { period, start: result.periodStart, charts: result.charts.length },
      'Chartlar qurildi',
    );
    return result;
  }

  private async saveSnapshot(
    period: ChartPeriod,
    start: Date,
    end: Date,
    genreId: string | null,
    country: string | null,
    ranked: Ranked[],
  ) {
    const prevRange = previousPeriod(period, start);
    const prev = await this.prisma.chart.findFirst({
      where: { period, genreId, countryCode: country, periodStart: prevRange.start },
      include: { entries: true },
    });
    const prevByTrack = new Map(prev?.entries.map((e) => [e.trackId, e]) ?? []);
    await this.prisma.$transaction(async (tx) => {
      await tx.chart.deleteMany({
        where: { period, genreId, countryCode: country, periodStart: start },
      });
      await tx.chart.create({
        data: {
          period,
          genreId,
          countryCode: country,
          periodStart: start,
          periodEnd: end,
          publishedAt: new Date(),
          entries: {
            create: ranked.map((r, i) => {
              const p = prevByTrack.get(r.id);
              const position = i + 1;
              return {
                position,
                trackId: r.id,
                plays: r.plays,
                previousPosition: p?.position ?? null,
                peakPosition: Math.min(position, p?.peakPosition ?? position),
                weeksOnChart: (p?.weeksOnChart ?? 0) + 1,
              };
            }),
          },
        },
      });
    });
  }

  // ---------- O'qish ----------
  private async genreBySlug(slug?: string) {
    if (!slug) return null;
    const g = await this.prisma.genre.findFirst({
      where: { slug, isActive: true },
      select: { id: true, slug: true, nameI18n: true },
    });
    if (!g) throw Errors.notFound('Janr topilmadi', 'GENRE_NOT_FOUND');
    return g;
  }

  async get(period: ChartPeriod, q: ChartQuery, viewer: Viewer): Promise<Chart> {
    const genre = await this.genreBySlug(q.genre);
    const key = `chart:${period}:${q.type}:${genre?.id ?? '-'}:${q.country ?? '-'}:${q.date ?? 'latest'}:${q.limit}:${viewer.country}:${viewer.hideExplicit ? 1 : 0}:${viewer.locale}`;
    const chart = await this.cache.wrap(
      key,
      [DISCOVERY_CACHE_TAGS.charts, DISCOVERY_CACHE_TAGS.catalog],
      600,
      () =>
        q.type === 'tracks'
          ? this.trackChart(period, q, genre, viewer)
          : this.aggregateChart(period, q.type, q, genre, viewer),
    );
    if (viewer.userId && q.type === 'tracks') {
      const tracks = await this.read.annotateLiked(
        chart.items.map((i) => i.track!),
        viewer.userId,
      );
      chart.items = chart.items.map((it, idx) => ({ ...it, track: tracks[idx] }));
    }
    return chart;
  }

  private genreOut(genre: { id: string; slug: string; nameI18n: unknown } | null, viewer: Viewer) {
    return genre
      ? {
          id: genre.id,
          slug: genre.slug,
          name: pickI18n(genre.nameI18n, viewer.locale, genre.slug),
        }
      : null;
  }

  private async trackChart(
    period: ChartPeriod,
    q: ChartQuery,
    genre: { id: string; slug: string; nameI18n: unknown } | null,
    viewer: Viewer,
  ): Promise<Chart> {
    const where: Prisma.ChartWhereInput = {
      period,
      genreId: genre?.id ?? null,
      countryCode: q.country ?? null,
      publishedAt: { not: null },
    };
    if (q.date) where.periodStart = periodContaining(period, parseIsoDate(q.date)).start;
    const chart = await this.prisma.chart.findFirst({
      where,
      orderBy: { periodStart: 'desc' },
      include: { entries: { orderBy: { position: 'asc' }, take: q.limit } },
    });
    const range = chart
      ? { start: chart.periodStart, end: chart.periodEnd }
      : q.date
        ? periodContaining(period, parseIsoDate(q.date))
        : lastCompletePeriod(period);
    const tracks = chart
      ? await this.read.tracksByIds(
          chart.entries.map((e) => e.trackId),
          { ...viewer, userId: undefined },
        )
      : [];
    const byId = new Map(tracks.map((t) => [t.id, t]));
    const items: ChartItem[] = (chart?.entries ?? []).flatMap((e) => {
      const track = byId.get(e.trackId);
      return track
        ? [
            {
              rank: e.position,
              previousRank: e.previousPosition,
              peakRank: e.peakPosition,
              periodsOnChart: e.weeksOnChart,
              plays: e.plays,
              track,
            },
          ]
        : [];
    });
    return {
      period,
      type: 'tracks',
      periodStart: isoDate(range.start),
      periodEnd: isoDate(range.end),
      genre: this.genreOut(genre, viewer),
      country: q.country ?? null,
      updatedAt: (chart?.publishedAt ?? chart?.createdAt ?? new Date(0)).toISOString(),
      items,
    };
  }

  /** Albom/artist chartlari: davr agregatlari o'qishda (keshlanadi), oldingi davr bilan solishtiriladi. */
  private async rankAggregate(
    type: 'albums' | 'artists',
    start: Date,
    end: Date,
    limit: number,
    genreId: string | null,
    country: string | null,
  ): Promise<Ranked[]> {
    if (type === 'artists') {
      const playsExpr = country
        ? Prisma.sql`COALESCE((s.by_country ->> ${country})::int, 0)`
        : Prisma.sql`s.plays`;
      const genreSql = genreId
        ? Prisma.sql`AND EXISTS (SELECT 1 FROM track_artists ta JOIN tracks t ON t.id = ta.track_id WHERE ta.artist_id = a.id AND t.genre_id = ${genreId}::uuid)`
        : Prisma.empty;
      return (
        await this.prisma.$queryRaw<{ id: string; plays: number }[]>`
          SELECT s.artist_id AS id, SUM(${playsExpr})::int AS plays
          FROM daily_artist_stats s JOIN artists a ON a.id = s.artist_id
          WHERE s.date BETWEEN ${start}::date AND ${end}::date AND a.deleted_at IS NULL AND a.status = 'active' ${genreSql}
          GROUP BY s.artist_id HAVING SUM(${playsExpr}) > 0
          ORDER BY plays DESC, s.artist_id LIMIT ${limit}`
      ).map((r) => ({ id: r.id, plays: Number(r.plays) }));
    }
    const playsExpr = country
      ? Prisma.sql`COALESCE((s.by_country ->> ${country})::int, 0)`
      : Prisma.sql`s.plays`;
    const genreSql = genreId ? Prisma.sql`AND al.genre_id = ${genreId}::uuid` : Prisma.empty;
    return (
      await this.prisma.$queryRaw<{ id: string; plays: number }[]>`
        SELECT rt.album_id AS id, SUM(${playsExpr})::int AS plays
        FROM daily_track_stats s
        JOIN release_tracks rt ON rt.track_id = s.track_id
        JOIN albums al ON al.id = rt.album_id
        WHERE s.date BETWEEN ${start}::date AND ${end}::date AND al.status = 'published' AND al.deleted_at IS NULL ${genreSql}
        GROUP BY rt.album_id HAVING SUM(${playsExpr}) > 0
        ORDER BY plays DESC, rt.album_id LIMIT ${limit}`
    ).map((r) => ({ id: r.id, plays: Number(r.plays) }));
  }

  private async aggregateChart(
    period: ChartPeriod,
    type: Exclude<ChartType, 'tracks'>,
    q: ChartQuery,
    genre: { id: string; slug: string; nameI18n: unknown } | null,
    viewer: Viewer,
  ): Promise<Chart> {
    const range = q.date
      ? periodContaining(period, parseIsoDate(q.date))
      : lastCompletePeriod(period);
    const prevRange = previousPeriod(period, range.start);
    const [cur, prev] = await Promise.all([
      this.rankAggregate(
        type,
        range.start,
        range.end,
        q.limit,
        genre?.id ?? null,
        q.country ?? null,
      ),
      this.rankAggregate(
        type,
        prevRange.start,
        prevRange.end,
        200,
        genre?.id ?? null,
        q.country ?? null,
      ),
    ]);
    const prevRank = new Map(prev.map((r, i) => [r.id, i + 1]));
    const ids = cur.map((r) => r.id);
    const items: ChartItem[] = [];
    if (type === 'albums') {
      const albums = new Map((await this.read.albumsByIds(ids, viewer)).map((a) => [a.id, a]));
      cur.forEach((r, i) => {
        const album = albums.get(r.id);
        if (album)
          items.push({
            rank: i + 1,
            previousRank: prevRank.get(r.id) ?? null,
            peakRank: null,
            periodsOnChart: null,
            plays: r.plays,
            album,
          });
      });
    } else {
      const artists = new Map((await this.read.artistsByIds(ids)).map((a) => [a.id, a]));
      cur.forEach((r, i) => {
        const artist = artists.get(r.id);
        if (artist)
          items.push({
            rank: i + 1,
            previousRank: prevRank.get(r.id) ?? null,
            peakRank: null,
            periodsOnChart: null,
            plays: r.plays,
            artist,
          });
      });
    }
    return {
      period,
      type,
      periodStart: isoDate(range.start),
      periodEnd: isoDate(range.end),
      genre: this.genreOut(genre, viewer),
      country: q.country ?? null,
      updatedAt: new Date().toISOString(),
      items,
    };
  }

  /** `GET /charts`: har davrning oxirgi umumiy, mamlakat va janr trek chartlari (top-3 bilan). */
  async list(viewer: Viewer): Promise<ChartList> {
    return this.cache.wrap(
      `charts:list:${viewer.country}:${viewer.hideExplicit ? 1 : 0}:${viewer.locale}`,
      [DISCOVERY_CACHE_TAGS.charts],
      600,
      async () => {
        const out: ChartList['charts'] = [];
        for (const period of CHART_PERIODS) {
          const latest = await this.prisma.chart.findFirst({
            where: { period, publishedAt: { not: null } },
            orderBy: { periodStart: 'desc' },
            select: { periodStart: true },
          });
          if (!latest) continue;
          const charts = await this.prisma.chart.findMany({
            where: { period, periodStart: latest.periodStart, publishedAt: { not: null } },
            include: { entries: { orderBy: { position: 'asc' }, take: 10 } },
            orderBy: [
              { countryCode: { sort: 'asc', nulls: 'first' } },
              { genreId: { sort: 'asc', nulls: 'first' } },
            ],
          });
          const genres = await this.prisma.genre.findMany({
            where: { id: { in: charts.flatMap((c) => (c.genreId ? [c.genreId] : [])) } },
            select: { id: true, slug: true, nameI18n: true },
          });
          const gMap = new Map(genres.map((g) => [g.id, g]));
          for (const c of charts) {
            const top = (
              await this.read.tracksByIds(
                c.entries.map((e) => e.trackId),
                { ...viewer, userId: undefined },
              )
            ).slice(0, 3);
            out.push({
              period,
              type: 'tracks',
              genre: c.genreId ? this.genreOut(gMap.get(c.genreId) ?? null, viewer) : null,
              country: c.countryCode,
              periodStart: isoDate(c.periodStart),
              periodEnd: isoDate(c.periodEnd),
              top,
            });
          }
        }
        return { charts: out };
      },
    );
  }
}
