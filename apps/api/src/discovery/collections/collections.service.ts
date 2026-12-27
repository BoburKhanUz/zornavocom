import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  DISCOVERY_CACHE_TAGS,
  type CollectionDetail,
  type CollectionSummary,
} from '@zornavo/shared';
import { Errors } from '../../common/errors/app-exception';
import { PrismaService } from '../../prisma/prisma.service';
import {
  CatalogReadService,
  idOrSlugWhere,
  PLAYLIST_INCLUDE,
  UUID_RE,
} from '../common/catalog-read.service';
import { DiscoveryCacheService } from '../common/discovery-cache.service';
import type { Viewer } from '../common/viewer';

const MAX_TRACKS = 500;

export interface CollectionListQuery {
  genre?: string;
  mood?: string;
  limit: number;
  offset: number;
}

/**
 * To'plamlar: tahririy va tizim pleylistlari (ommaviy), ochiq foydalanuvchi pleylistlari, va egasiga —
 * shaxsiy tizim pleylistlari (Discover Weekly). Boshqa foydalanuvchining shaxsiy pleylisti — 404 (IDOR).
 * Havola orqali ulashilgan (unlisted) pleylistlar faqat `shareToken` bilan (kutubxona moduli) ochiladi.
 */
@Injectable()
export class CollectionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly read: CatalogReadService,
    private readonly cache: DiscoveryCacheService,
  ) {}

  async detail(id: string, viewer: Viewer): Promise<CollectionDetail> {
    if (!UUID_RE.test(id)) throw Errors.notFound("To'plam topilmadi", 'COLLECTION_NOT_FOUND');
    const access: Prisma.PlaylistWhereInput[] = [this.read.publicCollectionWhere()];
    if (viewer.userId) access.push({ ownerUserId: viewer.userId, deletedAt: null });
    const p = await this.prisma.playlist.findFirst({
      where: { id, OR: access },
      include: PLAYLIST_INCLUDE,
    });
    if (!p) throw Errors.notFound("To'plam topilmadi", 'COLLECTION_NOT_FOUND');
    const items = await this.prisma.playlistTrack.findMany({
      where: { playlistId: p.id },
      orderBy: { rank: 'asc' },
      take: MAX_TRACKS,
      select: { trackId: true },
    });
    const tracks = await this.read.tracksByIds(
      items.map((i) => i.trackId),
      viewer,
    );
    const durations = await this.prisma.track.findMany({
      where: { id: { in: tracks.map((t) => t.id) } },
      select: { durationMs: true },
    });
    return {
      ...this.read.toCollection(p, viewer.locale),
      trackCount: tracks.length,
      tracks,
      totalDurationSec: Math.round(durations.reduce((s, t) => s + t.durationMs, 0) / 1000),
    };
  }

  /** Tahririy to'plamlar ro'yxati (janr/kayfiyat bo'yicha filtr bilan). */
  async list(
    q: CollectionListQuery,
    viewer: Viewer,
  ): Promise<{ items: CollectionSummary[]; nextCursor: string | null }> {
    return this.cache.wrap(
      `collections:${q.genre ?? '-'}:${q.mood ?? '-'}:${q.limit}:${q.offset}:${viewer.locale}`,
      [DISCOVERY_CACHE_TAGS.collections],
      300,
      async () => {
        const filters: Prisma.PlaylistWhereInput[] = [this.read.editorialCollectionWhere()];
        if (q.genre) {
          const g = await this.prisma.genre.findFirst({
            where: idOrSlugWhere(q.genre),
            select: { id: true },
          });
          if (!g) throw Errors.notFound('Janr topilmadi', 'GENRE_NOT_FOUND');
          filters.push({ genreId: g.id });
        }
        if (q.mood) {
          const m = await this.prisma.mood.findFirst({
            where: idOrSlugWhere(q.mood),
            select: { id: true },
          });
          if (!m) throw Errors.notFound('Kayfiyat topilmadi', 'MOOD_NOT_FOUND');
          filters.push({ moodId: m.id });
        }
        const rows = await this.prisma.playlist.findMany({
          where: { AND: filters },
          orderBy: [
            { isFeatured: 'desc' },
            { sortOrder: 'asc' },
            { likeCount: 'desc' },
            { id: 'asc' },
          ],
          take: q.limit + 1,
          skip: q.offset,
          include: PLAYLIST_INCLUDE,
        });
        const items = rows.slice(0, q.limit).map((p) => this.read.toCollection(p, viewer.locale));
        return {
          items,
          nextCursor:
            rows.length > q.limit
              ? Buffer.from(JSON.stringify({ o: q.offset + q.limit })).toString('base64url')
              : null,
        };
      },
    );
  }
}
