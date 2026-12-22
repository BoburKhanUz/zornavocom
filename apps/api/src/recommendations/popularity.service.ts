import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { TrackSummary } from '@zornavo/shared';
import { CatalogReadService } from '../discovery/common/catalog-read.service';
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

/**
 * Mashhurlik: oxirgi N kun `daily_track_stats.plays` yig'indisi (bo'lmasa umumiy `play_count`).
 * Trend, janr/kayfiyat sahifalari, tavsiyalar va radio zaxirasi uchun.
 */
@Injectable()
export class PopularityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly read: CatalogReadService,
  ) {}

  async popularTrackIds(opts: PopularOpts): Promise<string[]> {
    const exclude = [...new Set(opts.excludeIds ?? [])];
    const genreSql = opts.genreId ? Prisma.sql`AND t.genre_id = ${opts.genreId}::uuid` : Prisma.empty;
    const moodSql = opts.moodId ? Prisma.sql`AND EXISTS (SELECT 1 FROM track_moods tm WHERE tm.track_id = t.id AND tm.mood_id = ${opts.moodId}::uuid)` : Prisma.empty;
    const artistSql = opts.artistIds?.length
      ? Prisma.sql`AND EXISTS (SELECT 1 FROM track_artists ta WHERE ta.track_id = t.id AND ta.artist_id = ANY(${opts.artistIds}::uuid[]))`
      : Prisma.empty;
    const excludeSql = exclude.length ? Prisma.sql`AND NOT (t.id = ANY(${exclude}::uuid[]))` : Prisma.empty;
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT t.id::text AS id
      FROM tracks t
      LEFT JOIN (
        SELECT track_id, SUM(plays) AS p FROM daily_track_stats
        WHERE date >= (current_date - ${opts.days}::int) GROUP BY track_id
      ) s ON s.track_id = t.id
      WHERE t.status = 'published' AND t.deleted_at IS NULL AND (t.release_at IS NULL OR t.release_at <= now())
        ${genreSql} ${moodSql} ${artistSql} ${excludeSql}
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
