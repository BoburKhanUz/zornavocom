import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DISCOVERY_CACHE_TAGS, type TrackSummary } from '@zornavo/shared';
import { CatalogReadService } from '../discovery/common/catalog-read.service';
import { DiscoveryCacheService } from '../discovery/common/discovery-cache.service';
import type { Viewer } from '../discovery/common/viewer';
import { PrismaService } from '../prisma/prisma.service';

export interface PopularOpts {
  days: number;
  limit: number;
  genreId?: string | null;
  moodId?: string | null;
  artistIds?: string[];
  excludeIds?: Iterable<string>;
}

/** Mashhurlik ro'yxati keshi (s). `daily_track_stats` kuniga bir marta yangilanadi — 10 daqiqa yetarli darajada yangi. */
const POPULAR_TTL_SEC = 600;
/** Keshlanadigan ro'yxat uzunligi qadami: so'ralgan limit + istisnolar shu qadamga yaxlitlanadi (kalitlar soni kam). */
const POOL_STEP = 100;

/**
 * Mashhurlik: oxirgi N kun `daily_track_stats.plays` yig'indisi (bo'lmasa umumiy `play_count`).
 * Trend, janr/kayfiyat sahifalari, tavsiyalar va radio zaxirasi uchun.
 *
 * Unumdorlik (docs/LOAD-TESTING.md): umumiy ro'yxat uchun so'rov ~1.5M `daily_track_stats` qatorini (28 kun ×
 * 200k trek) agregatsiya qiladi (~1.5 s) — shuning uchun natija (istisnolarsiz) Redis'da keshlanadi va istisnolar
 * (`excludeIds`) ilovada olib tashlanadi. Artist/kayfiyat bo'yicha cheklangan ro'yxatlar korrelyatsiyali
 * subso'rov bilan faqat o'sha treklarni (track_id, date) indeksi orqali hisoblaydi.
 */
@Injectable()
export class PopularityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly read: CatalogReadService,
    private readonly cache: DiscoveryCacheService,
  ) {}

  async popularTrackIds(opts: PopularOpts): Promise<string[]> {
    const exclude = new Set(opts.excludeIds ?? []);
    const pool = Math.ceil((opts.limit + exclude.size) / POOL_STEP) * POOL_STEP;
    const artists = [...new Set(opts.artistIds ?? [])].sort();
    const key = `pop:${opts.days}:${opts.genreId ?? '-'}:${opts.moodId ?? '-'}:${artists.join(',') || '-'}:${pool}`;
    const ids = await this.cache.wrap(
      key,
      [DISCOVERY_CACHE_TAGS.catalog, DISCOVERY_CACHE_TAGS.charts],
      POPULAR_TTL_SEC,
      () => this.queryPopular({ ...opts, artistIds: artists, limit: pool }),
    );
    return ids.filter((id) => !exclude.has(id)).slice(0, opts.limit);
  }

  private async queryPopular(opts: Omit<PopularOpts, 'excludeIds'>): Promise<string[]> {
    const genreSql = opts.genreId
      ? Prisma.sql`AND t.genre_id = ${opts.genreId}::uuid`
      : Prisma.empty;
    const moodSql = opts.moodId
      ? Prisma.sql`AND EXISTS (SELECT 1 FROM track_moods tm WHERE tm.track_id = t.id AND tm.mood_id = ${opts.moodId}::uuid)`
      : Prisma.empty;
    const artistSql = opts.artistIds?.length
      ? Prisma.sql`AND EXISTS (SELECT 1 FROM track_artists ta WHERE ta.track_id = t.id AND ta.artist_id = ANY(${opts.artistIds}::uuid[]))`
      : Prisma.empty;
    const baseWhere = Prisma.sql`t.status = 'published' AND t.deleted_at IS NULL AND (t.release_at IS NULL OR t.release_at <= now())`;
    if (opts.artistIds?.length || opts.moodId || opts.genreId) {
      // Kichik to'plam (janr ~5%, artist, kayfiyat): faqat shu treklar uchun (track_id, date) indeksi bo'yicha yig'indi.
      const rows = await this.prisma.$queryRaw<{ id: string }[]>`
        SELECT x.id::text AS id FROM (
          SELECT t.id, t.play_count, t.published_at,
                 (SELECT SUM(s.plays) FROM daily_track_stats s WHERE s.track_id = t.id AND s.date >= (current_date - ${opts.days}::int)) AS p
          FROM tracks t
          WHERE ${baseWhere} ${genreSql} ${moodSql} ${artistSql}
        ) x
        ORDER BY COALESCE(x.p, 0) DESC, x.play_count DESC, x.published_at DESC NULLS LAST, x.id
        LIMIT ${opts.limit}`;
      return rows.map((r) => r.id);
    }
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT t.id::text AS id
      FROM tracks t
      LEFT JOIN (
        SELECT track_id, SUM(plays) AS p FROM daily_track_stats
        WHERE date >= (current_date - ${opts.days}::int) GROUP BY track_id
      ) s ON s.track_id = t.id
      WHERE ${baseWhere}
      ORDER BY COALESCE(s.p, 0) DESC, t.play_count DESC, t.published_at DESC NULLS LAST, t.id
      LIMIT ${opts.limit}`;
    return rows.map((r) => r.id);
  }

  /** Ko'rinish (hudud/explicit) filtridan keyin ham `limit` ta bo'lishi uchun ortig'i bilan olinadi. */
  async popularTracks(opts: PopularOpts, viewer: Viewer): Promise<TrackSummary[]> {
    const ids = await this.popularTrackIds({ ...opts, limit: opts.limit * 2 + 10 });
    return (await this.read.tracksByIds(ids, viewer)).slice(0, opts.limit);
  }
}
