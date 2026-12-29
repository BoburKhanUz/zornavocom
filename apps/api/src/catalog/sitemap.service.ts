import { Injectable } from '@nestjs/common';
import {
  DISCOVERY_CACHE_TAGS,
  SITEMAP_PAGE_SIZE,
  type SitemapIndex,
  type SitemapPage,
  type SitemapType,
} from '@zornavo/shared';
import type { Prisma } from '@prisma/client';
import { DiscoveryCacheService } from '../discovery/common/discovery-cache.service';
import { PLAYABLE_VIDEO_WHERE } from '../media-extras/video-lifecycle';
import { PrismaService } from '../prisma/prisma.service';
import { visibleAlbum, visibleTrack } from './catalog.service';

/** Nashr/takedown teglar orqali darhol bekor qiladi; TTL — oxirgi o'zgarish vaqti va janr/pleylist tahriri uchun. */
const TTL_SEC = 600;

/**
 * Qidiruv tizimlari uchun katalog ro'yxati. Ko'rinish qoidalari tafsilot sahifalari bilan bir xil (mehmon);
 * bo'sh sahifalar (qo'shig'i yo'q artist, janr, pleylist) kiritilmaydi — ular `noindex`.
 */
@Injectable()
export class SitemapService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: DiscoveryCacheService,
  ) {}

  index(): Promise<SitemapIndex> {
    return this.cache.wrap('sitemap:index', this.tags(), TTL_SEC, async () => {
      const w = this.where();
      const [track, album, artist, playlist, genre, video] = await Promise.all([
        this.prisma.track.count({ where: w.track }),
        this.prisma.album.count({ where: w.album }),
        this.prisma.artist.count({ where: w.artist }),
        this.prisma.playlist.count({ where: w.playlist }),
        this.prisma.genre.count({ where: w.genre }),
        this.prisma.video.count({ where: w.video }),
      ]);
      return {
        pageSize: SITEMAP_PAGE_SIZE,
        counts: { track, album, artist, playlist, genre, video },
      };
    });
  }

  page(type: SitemapType, page: number): Promise<SitemapPage> {
    return this.cache.wrap(`sitemap:${type}:${page}`, this.tags(), TTL_SEC, async () => {
      const rows = await this.rows(type, {
        orderBy: { id: 'asc' as const },
        skip: (page - 1) * SITEMAP_PAGE_SIZE,
        take: SITEMAP_PAGE_SIZE,
      });
      return {
        items: rows.map((r) => ({ ref: r.slug ?? r.id, updatedAt: r.updatedAt.toISOString() })),
      };
    });
  }

  private rows(
    type: SitemapType,
    p: { orderBy: { id: 'asc' }; skip: number; take: number },
  ): Promise<Array<{ id: string; updatedAt: Date; slug?: string }>> {
    const w = this.where();
    const select = { id: true, updatedAt: true } as const;
    switch (type) {
      case 'track':
        return this.prisma.track.findMany({ where: w.track, select, ...p });
      case 'album':
        return this.prisma.album.findMany({ where: w.album, select, ...p });
      case 'artist':
        return this.prisma.artist.findMany({ where: w.artist, select, ...p });
      case 'playlist':
        return this.prisma.playlist.findMany({ where: w.playlist, select, ...p });
      case 'genre':
        return this.prisma.genre.findMany({ where: w.genre, select, ...p });
      case 'video':
        return this.prisma.video.findMany({
          where: w.video,
          select: { ...select, slug: true },
          ...p,
        });
    }
  }

  /** `home` — har qanday ko'rinish o'zgarishida (nashr, takedown, go-live) bekor qilinadigan teg. */
  private tags(): string[] {
    return [DISCOVERY_CACHE_TAGS.catalog, DISCOVERY_CACHE_TAGS.home];
  }

  private where() {
    const now = new Date();
    const track = visibleTrack(false);
    return {
      track,
      album: { ...visibleAlbum(false), releaseTracks: { some: { track } } },
      artist: {
        deletedAt: null,
        status: 'active',
        trackArtists: { some: { track } },
      },
      playlist: {
        kind: 'editorial',
        visibility: 'public',
        deletedAt: null,
        editorialStatus: 'published',
        tracks: { some: { track } },
        AND: [
          { OR: [{ publishAt: null }, { publishAt: { lte: now } }] },
          { OR: [{ unpublishAt: null }, { unpublishAt: { gt: now } }] },
        ],
      },
      genre: { isActive: true, tracks: { some: track } },
      video: {
        status: 'published',
        deletedAt: null,
        AND: [PLAYABLE_VIDEO_WHERE],
        OR: [{ releaseAt: null }, { releaseAt: { lte: now } }],
      },
    } satisfies {
      track: Prisma.TrackWhereInput;
      album: Prisma.AlbumWhereInput;
      artist: Prisma.ArtistWhereInput;
      playlist: Prisma.PlaylistWhereInput;
      genre: Prisma.GenreWhereInput;
      video: Prisma.VideoWhereInput;
    };
  }
}
