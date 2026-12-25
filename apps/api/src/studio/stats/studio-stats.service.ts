import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  PLAY_SOURCES,
  type ItemStats,
  type PlaySource,
  type StatsOverview,
  type StatsQuery,
} from '@zornavo/shared';
import { Errors } from '../../common/errors/app-exception';
import type { AuthUser } from '../../common/security/auth-user';
import { PolicyService } from '../../policy/policy.service';
import type Redis from 'ioredis';
import { PrismaService } from '../../prisma/prisma.service';
import { REDIS } from '../../redis/redis.module';
import { StudioUploadsService } from '../uploads/studio-uploads.service';

const RANGE_DAYS: Record<StatsQuery['range'], number> = {
  '7d': 7,
  '28d': 28,
  '90d': 90,
  '365d': 365,
};
const DAY = 86400_000;
const day = (d: Date) => d.toISOString().slice(0, 10);
const startOfUtcDay = (d: Date) =>
  new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
/** Davr bo'yicha noyob tinglovchilar keshi (soniya): xom hodisalardan hisoblash qimmat, statistika daqiqalab o'zgarmaydi. */
export const LISTENERS_CACHE_TTL_SEC = 600;

export interface Window {
  from: Date;
  to: Date;
  prevFrom: Date;
}

/**
 * Kabinet statistikasi — kunlik agregat jadvallaridan (daily_track_stats, daily_artist_stats); xom tinglash
 * hodisalari o'qilmaydi. Shahar kaliti `by_city` da "CC:Shahar" ko'rinishida (worker agregati shu formatda yozadi).
 *
 * I-3: "Tinglovchilar" — davr (va grafik bo'lagi) bo'yicha NOYOB tinglovchilar: `play_events` dan
 * `count(DISTINCT user_id)` (hisoblangan, firibgarliksiz — agregat bilan bir xil ta'rif), `(track_id, occurred_at)`
 * indeksi va oylik partitsiyalar bo'yicha; natija Redis'da 10 daqiqa keshlanadi. Kunlik agregatlarni yig'ish
 * (1 tinglovchi 2 trekda = 2) ishlatilmaydi. Xom hodisalar saqlanmagan davr uchun (`play_events_hot_months` dan
 * eski) pastki chegara — kun/trek bo'yicha eng katta `unique_listeners`. Batafsil: docs/STATS.md.
 */
@Injectable()
export class StudioStatsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: PolicyService,
    private readonly uploads: StudioUploadsService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  private async cached<T>(parts: unknown[], fn: () => Promise<T>): Promise<T> {
    const key = `studio:listeners:${createHash('sha1').update(JSON.stringify(parts)).digest('hex')}`;
    const hit = await this.redis.get(key).catch(() => null);
    if (hit) return JSON.parse(hit) as T;
    const v = await fn();
    await this.redis
      .set(key, JSON.stringify(v), 'EX', LISTENERS_CACHE_TTL_SEC)
      .catch(() => undefined);
    return v;
  }

  /** Davr bo'yicha noyob tinglovchilar (treklar to'plami bo'yicha), kesh bilan. */
  async distinctListeners(trackIds: string[], from: Date, to: Date): Promise<number> {
    if (!trackIds.length) return 0;
    const ids = [...trackIds].sort();
    return this.cached(['total', ids, from.toISOString(), to.toISOString()], async () => {
      const [raw] = await this.prisma.$queryRaw<{ n: bigint }[]>`
        SELECT count(DISTINCT user_id)::bigint AS n FROM play_events
        WHERE track_id = ANY(${ids}::uuid[]) AND occurred_at >= ${from} AND occurred_at < ${to} AND counted AND NOT fraud_flagged`;
      const floor = await this.prisma.dailyTrackStats.aggregate({
        where: { trackId: { in: ids }, date: { gte: from, lt: to } },
        _max: { uniqueListeners: true },
      });
      return Math.max(Number(raw?.n ?? 0), floor._max.uniqueListeners ?? 0);
    });
  }

  /** Grafik bo'laklari (kun/hafta/oy) bo'yicha noyob tinglovchilar. */
  private async distinctListenersByBucket(
    trackIds: string[],
    w: Window,
    granularity: StatsQuery['granularity'],
  ): Promise<Map<string, number>> {
    if (!trackIds.length) return new Map();
    const ids = [...trackIds].sort();
    const bucket = Prisma.raw(
      granularity === 'day' ? `'day'` : granularity === 'week' ? `'week'` : `'month'`,
    );
    const rows = await this.cached(
      ['series', ids, w.from.toISOString(), w.to.toISOString(), granularity],
      async () => {
        const r = await this.prisma.$queryRaw<{ d: Date; n: bigint }[]>`
        SELECT date_trunc(${bucket}, occurred_at AT TIME ZONE 'UTC')::date AS d, count(DISTINCT user_id)::bigint AS n
        FROM play_events
        WHERE track_id = ANY(${ids}::uuid[]) AND occurred_at >= ${w.from} AND occurred_at < ${w.to} AND counted AND NOT fraud_flagged
        GROUP BY 1`;
        return r.map((x) => [day(x.d), Number(x.n)] as const);
      },
    );
    return new Map(rows);
  }

  /** Har trek uchun davr bo'yicha noyob tinglovchilar (top treklar). */
  private async distinctListenersPerTrack(
    trackIds: string[],
    from: Date,
    to: Date,
  ): Promise<Map<string, number>> {
    if (!trackIds.length) return new Map();
    const ids = [...trackIds].sort();
    const rows = await this.cached(
      ['per-track', ids, from.toISOString(), to.toISOString()],
      async () => {
        const r = await this.prisma.$queryRaw<{ track_id: string; n: bigint }[]>`
        SELECT track_id::text AS track_id, count(DISTINCT user_id)::bigint AS n FROM play_events
        WHERE track_id = ANY(${ids}::uuid[]) AND occurred_at >= ${from} AND occurred_at < ${to} AND counted AND NOT fraud_flagged
        GROUP BY 1`;
        return r.map((x) => [x.track_id, Number(x.n)] as const);
      },
    );
    return new Map(rows);
  }

  window(range: StatsQuery['range'], now = new Date()): Window {
    const to = new Date(startOfUtcDay(now).getTime() + DAY); // bugun ham kiradi
    const days = RANGE_DAYS[range];
    const from = new Date(to.getTime() - days * DAY);
    return { from, to, prevFrom: new Date(from.getTime() - days * DAY) };
  }

  /** Artist treklari (asosiy ijrochi) publisher filtri bilan: all | independent | <labelId>. */
  async artistTrackIds(
    user: AuthUser,
    artistId: string,
    publisher: string | undefined,
  ): Promise<string[]> {
    const where: Prisma.TrackWhereInput = {
      deletedAt: null,
      artists: { some: { artistId, role: 'primary' } },
    };
    if (publisher && publisher !== 'all') {
      if (publisher === 'independent') where.rightsHolderType = 'artist';
      else {
        if (!/^[0-9a-f-]{36}$/i.test(publisher))
          throw Errors.badRequest('VALIDATION_FAILED', 'publisher: all | independent | labelId');
        // Leybl filtri: artist shu leybl bilan bog'langan (hozir yoki avval) bo'lishi kerak.
        if (!(await this.prisma.labelArtist.count({ where: { artistId, labelId: publisher } })))
          throw Errors.notFound('Leybl topilmadi');
        where.rightsHolderType = 'label';
        where.ownerLabelId = publisher;
      }
    }
    const rows = await this.prisma.track.findMany({ where, select: { id: true }, take: 5000 });
    return rows.map((r) => r.id);
  }

  async labelTrackIds(labelId: string, artistId?: string): Promise<string[]> {
    const rows = await this.prisma.track.findMany({
      where: {
        deletedAt: null,
        rightsHolderType: 'label',
        ownerLabelId: labelId,
        ...(artistId ? { artists: { some: { artistId, role: 'primary' } } } : {}),
      },
      select: { id: true },
      take: 5000,
    });
    return rows.map((r) => r.id);
  }

  private async sums(trackIds: string[], from: Date, to: Date) {
    if (!trackIds.length) return { plays: 0, listeners: 0, likes: 0, playlistAdds: 0 };
    const s = await this.prisma.dailyTrackStats.aggregate({
      where: { trackId: { in: trackIds }, date: { gte: from, lt: to } },
      _sum: { plays: true, likes: true, playlistAdds: true },
    });
    const listeners = await this.distinctListeners(trackIds, from, to);
    return {
      plays: s._sum.plays ?? 0,
      listeners,
      likes: s._sum.likes ?? 0,
      playlistAdds: s._sum.playlistAdds ?? 0,
    };
  }

  private async breakdown(
    trackIds: string[],
    column: 'by_source' | 'by_country' | 'by_city' | 'by_platform',
    from: Date,
    to: Date,
  ): Promise<{ key: string; value: number }[]> {
    if (!trackIds.length) return [];
    const col = Prisma.raw(`"${column}"`);
    const rows = await this.prisma.$queryRaw<{ key: string; value: bigint }[]>`
      SELECT e.key AS key, SUM((e.value)::bigint) AS value
      FROM daily_track_stats s, LATERAL jsonb_each_text(COALESCE(s.${col}, '{}'::jsonb)) e
      WHERE s.track_id = ANY(${trackIds}::uuid[]) AND s.date >= ${from}::date AND s.date < ${to}::date AND e.value ~ '^[0-9]+$'
      GROUP BY e.key ORDER BY value DESC LIMIT 50`;
    return rows.map((r) => ({ key: r.key, value: Number(r.value) }));
  }

  private async series(
    trackIds: string[],
    w: Window,
    granularity: StatsQuery['granularity'],
    artistIds: string[],
  ) {
    const bucket = Prisma.raw(
      granularity === 'day' ? `'day'` : granularity === 'week' ? `'week'` : `'month'`,
    );
    const tracks = trackIds.length
      ? await this.prisma.$queryRaw<{ d: Date; plays: bigint; listeners: bigint; likes: bigint }[]>`
          SELECT date_trunc(${bucket}, s.date)::date AS d, SUM(s.plays) AS plays, MAX(s.unique_listeners) AS listeners, SUM(s.likes) AS likes
          FROM daily_track_stats s WHERE s.track_id = ANY(${trackIds}::uuid[]) AND s.date >= ${w.from}::date AND s.date < ${w.to}::date
          GROUP BY 1 ORDER BY 1`
      : [];
    const distinct = await this.distinctListenersByBucket(trackIds, w, granularity);
    const followers = artistIds.length
      ? await this.prisma.$queryRaw<{ d: Date; f: bigint }[]>`
          SELECT date_trunc(${bucket}, a.date)::date AS d, SUM(a.new_followers - a.lost_followers) AS f
          FROM daily_artist_stats a WHERE a.artist_id = ANY(${artistIds}::uuid[]) AND a.date >= ${w.from}::date AND a.date < ${w.to}::date
          GROUP BY 1 ORDER BY 1`
      : [];
    const map = new Map<
      string,
      { date: string; streams: number; listeners: number; followers: number; likes: number }
    >();
    // Bo'sh kunlar ham grafikda (kunlik granulyarlikda).
    if (granularity === 'day')
      for (let t = w.from.getTime(); t < w.to.getTime(); t += DAY)
        map.set(day(new Date(t)), {
          date: day(new Date(t)),
          streams: 0,
          listeners: 0,
          followers: 0,
          likes: 0,
        });
    for (const r of tracks) {
      const k = day(r.d);
      const p = map.get(k) ?? { date: k, streams: 0, listeners: 0, followers: 0, likes: 0 };
      // Noyob (xom hodisalar); xom yo'q bo'lsa pastki chegara — bo'lakdagi eng katta kunlik trek tinglovchilari.
      Object.assign(p, {
        streams: Number(r.plays),
        listeners: Math.max(distinct.get(k) ?? 0, Number(r.listeners)),
        likes: Number(r.likes),
      });
      map.set(k, p);
    }
    for (const r of followers) {
      const k = day(r.d);
      const p = map.get(k) ?? { date: k, streams: 0, listeners: 0, followers: 0, likes: 0 };
      p.followers = Number(r.f);
      map.set(k, p);
    }
    return [...map.values()].sort((a, b) => a.date.localeCompare(b.date));
  }

  private async followerDelta(artistIds: string[], from: Date, to: Date) {
    if (!artistIds.length) return 0;
    const s = await this.prisma.dailyArtistStats.aggregate({
      where: { artistId: { in: artistIds }, date: { gte: from, lt: to } },
      _sum: { newFollowers: true, lostFollowers: true },
    });
    return (s._sum.newFollowers ?? 0) - (s._sum.lostFollowers ?? 0);
  }

  async overview(trackIds: string[], artistIds: string[], q: StatsQuery): Promise<StatsOverview> {
    const w = this.window(q.range);
    const [cur, prev, fCur, followersTotal] = await Promise.all([
      this.sums(trackIds, w.from, w.to),
      this.sums(trackIds, w.prevFrom, w.from),
      this.followerDelta(artistIds, w.from, w.to),
      artistIds.length
        ? this.prisma.artist.aggregate({
            where: { id: { in: artistIds } },
            _sum: { followerCount: true },
          })
        : null,
    ]);
    const totalFollowers = followersTotal?._sum.followerCount ?? 0;
    const [series, sources, cities, countries, platforms, top] = await Promise.all([
      this.series(trackIds, w, q.granularity, artistIds),
      this.breakdown(trackIds, 'by_source', w.from, w.to),
      this.breakdown(trackIds, 'by_city', w.from, w.to),
      this.breakdown(trackIds, 'by_country', w.from, w.to),
      this.breakdown(trackIds, 'by_platform', w.from, w.to),
      this.topTracks(trackIds, w),
    ]);
    const platformTotal = platforms.reduce((a, p) => a + p.value, 0);
    const deviceOf = (k: string): 'android' | 'ios' | 'web' | null =>
      k === 'android' || k === 'ios' || k === 'web' ? k : null;
    const devices = (['android', 'ios', 'web'] as const).map((d) => ({
      device: d,
      share: platformTotal
        ? Math.round(
            (platforms.filter((p) => deviceOf(p.key) === d).reduce((a, p) => a + p.value, 0) /
              platformTotal) *
              1000,
          ) / 1000
        : 0,
    }));
    const geography = cities.length
      ? cities.slice(0, 20).map((c) => {
          const [country, ...rest] = c.key.includes(':') ? c.key.split(':') : ['UZ', c.key];
          return { country, city: rest.join(':'), listeners: 0, streams: c.value };
        })
      : countries
          .slice(0, 20)
          .map((c) => ({ country: c.key, city: '', listeners: 0, streams: c.value }));
    return {
      totals: {
        streams: { value: cur.plays, previous: prev.plays },
        listeners: { value: cur.listeners, previous: prev.listeners },
        followers: { value: totalFollowers, previous: totalFollowers - fCur },
        likes: { value: cur.likes, previous: prev.likes },
      },
      series,
      topTracks: top,
      sources: sources
        .map((s) => ({
          source: (PLAY_SOURCES as readonly string[]).includes(s.key)
            ? (s.key as PlaySource)
            : 'other',
          streams: s.value,
        }))
        .reduce<{ source: PlaySource; streams: number }[]>((acc, s) => {
          const e = acc.find((a) => a.source === s.source);
          if (e) e.streams += s.streams;
          else acc.push({ ...s });
          return acc;
        }, []),
      geography,
      devices,
    };
  }

  private async topTracks(trackIds: string[], w: Window) {
    if (!trackIds.length) return [];
    const g = await this.prisma.dailyTrackStats.groupBy({
      by: ['trackId'],
      where: { trackId: { in: trackIds }, date: { gte: w.from, lt: w.to } },
      _sum: { plays: true, likes: true },
      orderBy: { _sum: { plays: 'desc' } },
      take: 10,
    });
    const [floors, distinct] = await Promise.all([
      this.prisma.dailyTrackStats.groupBy({
        by: ['trackId'],
        where: { trackId: { in: g.map((x) => x.trackId) }, date: { gte: w.from, lt: w.to } },
        _max: { uniqueListeners: true },
      }),
      this.distinctListenersPerTrack(
        g.map((x) => x.trackId),
        w.from,
        w.to,
      ),
    ]);
    const tracks = await this.prisma.track.findMany({
      where: { id: { in: g.map((x) => x.trackId) } },
      select: {
        id: true,
        title: true,
        cover: { select: { bucket: true, storageKey: true, status: true } },
        artists: {
          where: { role: 'primary' },
          orderBy: { position: 'asc' },
          take: 1,
          select: { artist: { select: { name: true } } },
        },
      },
    });
    const out = [];
    for (const x of g) {
      const t = tracks.find((tt) => tt.id === x.trackId);
      if (!t) continue;
      out.push({
        id: t.id,
        title: t.title,
        artistName: t.artists[0]?.artist.name ?? '',
        coverUrl: await this.uploads.previewUrl(t.cover),
        streams: x._sum.plays ?? 0,
        listeners: Math.max(
          distinct.get(x.trackId) ?? 0,
          floors.find((f) => f.trackId === x.trackId)?._max.uniqueListeners ?? 0,
        ),
        saves: x._sum.likes ?? 0,
      });
    }
    return out;
  }

  /** Bitta trek yoki reliz statistikasi (egalik: canContent view_stats). */
  async item(
    user: AuthUser,
    kind: 'track' | 'album',
    id: string,
    range: StatsQuery['range'],
  ): Promise<ItemStats> {
    await this.policy.assertContent(user, kind, id, 'view_stats');
    let title: string;
    let trackIds: string[];
    if (kind === 'track') {
      const t = await this.prisma.track.findUniqueOrThrow({
        where: { id },
        select: { title: true },
      });
      title = t.title;
      trackIds = [id];
    } else {
      const a = await this.prisma.album.findUniqueOrThrow({
        where: { id },
        select: { title: true, releaseTracks: { select: { trackId: true } } },
      });
      title = a.title;
      trackIds = a.releaseTracks.map((r) => r.trackId);
    }
    const w = this.window(range);
    const [s, series, sources, cities, countries] = await Promise.all([
      this.sums(trackIds, w.from, w.to),
      this.series(trackIds, w, 'day', []),
      this.breakdown(trackIds, 'by_source', w.from, w.to),
      this.breakdown(trackIds, 'by_city', w.from, w.to),
      this.breakdown(trackIds, 'by_country', w.from, w.to),
    ]);
    return {
      id,
      title,
      totals: {
        streams: s.plays,
        listeners: s.listeners,
        likes: s.likes,
        playlistAdds: s.playlistAdds,
      },
      series: series.map((p) => ({ date: p.date, streams: p.streams, listeners: p.listeners })),
      sources: sources.map((x) => ({ source: x.key, streams: x.value })),
      cities: cities.map((x) => ({
        city: x.key.includes(':') ? x.key.split(':').slice(1).join(':') : x.key,
        streams: x.value,
      })),
      countries: countries.map((x) => ({ country: x.key, streams: x.value })),
    };
  }

  /** CSV: kunlik qatorlar (sana, oqimlar, tinglovchilar, obunachilar, layklar). */
  toCsv(o: StatsOverview): string {
    const lines = [
      'date,streams,listeners,followers,likes',
      ...o.series.map((p) => `${p.date},${p.streams},${p.listeners},${p.followers},${p.likes}`),
    ];
    return lines.join('\n') + '\n';
  }
}
