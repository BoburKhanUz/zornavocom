import { Injectable } from '@nestjs/common';
import {
  DISCOVERY_CACHE_TAGS,
  type DiscoveryGenre,
  type GenreDetail,
  type MoodDetail,
} from '@zornavo/shared';
import { Errors } from '../../common/errors/app-exception';
import { PrismaService } from '../../prisma/prisma.service';
import { PopularityService } from '../../recommendations/popularity.service';
import {
  ARTIST_SELECT,
  CatalogReadService,
  idOrSlugWhere,
  PLAYLIST_INCLUDE,
} from '../common/catalog-read.service';
import { DiscoveryCacheService } from '../common/discovery-cache.service';
import type { Viewer } from '../common/viewer';

type GenreRow = {
  id: string;
  slug: string;
  nameI18n: unknown;
  color: string | null;
  iconAssetId: string | null;
};

/** Janrlar va kayfiyatlar: ro'yxat, janr sahifasi (top treklar, yangi relizlar, artistlar, pleylistlar), kayfiyat pleylistlari. */
@Injectable()
export class GenresService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly read: CatalogReadService,
    private readonly cache: DiscoveryCacheService,
    private readonly popularity: PopularityService,
  ) {}

  private async withIcons(rows: GenreRow[], viewer: Viewer): Promise<DiscoveryGenre[]> {
    const iconIds = rows.flatMap((r) => (r.iconAssetId ? [r.iconAssetId] : []));
    const icons = iconIds.length
      ? new Map(
          (
            await this.prisma.mediaAsset.findMany({
              where: { id: { in: iconIds } },
              select: { id: true, storageKey: true },
            })
          ).map((a) => [a.id, a]),
        )
      : new Map<string, { storageKey: string }>();
    return rows.map((g) =>
      this.read.toGenre(
        { ...g, icon: g.iconAssetId ? (icons.get(g.iconAssetId) ?? null) : null },
        viewer.locale,
      ),
    );
  }

  private readonly genreSelect = {
    id: true,
    slug: true,
    nameI18n: true,
    color: true,
    iconAssetId: true,
  } as const;

  async genres(viewer: Viewer, ids?: string[]): Promise<DiscoveryGenre[]> {
    return this.cache.wrap(
      `genres:list:${viewer.locale}:${ids?.join(',') ?? '*'}`,
      [DISCOVERY_CACHE_TAGS.genres],
      3600,
      async () => {
        const rows = await this.prisma.genre.findMany({
          where: { isActive: true, ...(ids ? { id: { in: ids } } : {}) },
          orderBy: [{ sortOrder: 'asc' }, { slug: 'asc' }],
          select: this.genreSelect,
        });
        const ordered = ids ? ids.flatMap((id) => rows.filter((r) => r.id === id)) : rows;
        return this.withIcons(ordered, viewer);
      },
    );
  }

  async moods(viewer: Viewer, ids?: string[]): Promise<DiscoveryGenre[]> {
    return this.cache.wrap(
      `moods:list:${viewer.locale}:${ids?.join(',') ?? '*'}`,
      [DISCOVERY_CACHE_TAGS.genres],
      3600,
      async () => {
        const rows = await this.prisma.mood.findMany({
          where: { isActive: true, ...(ids ? { id: { in: ids } } : {}) },
          orderBy: [{ sortOrder: 'asc' }, { slug: 'asc' }],
          select: this.genreSelect,
        });
        const ordered = ids ? ids.flatMap((id) => rows.filter((r) => r.id === id)) : rows;
        return this.withIcons(ordered, viewer);
      },
    );
  }

  async genre(idOrSlug: string, viewer: Viewer): Promise<GenreDetail> {
    const g = await this.prisma.genre.findFirst({
      where: { ...idOrSlugWhere(idOrSlug), isActive: true },
      select: this.genreSelect,
    });
    if (!g) throw Errors.notFound('Janr topilmadi', 'GENRE_NOT_FOUND');
    const key = `genre:${g.id}:${viewer.locale}:${viewer.country}:${viewer.hideExplicit ? 1 : 0}`;
    const detail = await this.cache.wrap(
      key,
      [
        DISCOVERY_CACHE_TAGS.genres,
        DISCOVERY_CACHE_TAGS.catalog,
        DISCOVERY_CACHE_TAGS.collections,
        DISCOVERY_CACHE_TAGS.genre(g.id),
      ],
      300,
      async () => {
        const anon = { ...viewer, userId: undefined };
        // Janr va uning bevosita ichki janrlari.
        const childIds = (
          await this.prisma.genre.findMany({
            where: { parentId: g.id, isActive: true },
            select: { id: true },
          })
        ).map((c) => c.id);
        const genreIds = [g.id, ...childIds];
        const [[base], topTracks, newReleases, artistRows, playlistRows] = await Promise.all([
          this.withIcons([g], viewer),
          this.popularityByGenres(genreIds, anon),
          this.read.albums({ genreId: { in: genreIds } }, anon, { take: 12 }),
          this.prisma.artist.findMany({
            where: {
              ...this.read.visibleArtistWhere(),
              trackArtists: {
                some: {
                  role: 'primary',
                  track: { genreId: { in: genreIds }, status: 'published', deletedAt: null },
                },
              },
            },
            orderBy: [{ monthlyListeners: 'desc' }, { followerCount: 'desc' }, { id: 'asc' }],
            take: 12,
            select: ARTIST_SELECT,
          }),
          this.prisma.playlist.findMany({
            where: { AND: [this.read.editorialCollectionWhere(), { genreId: { in: genreIds } }] },
            orderBy: [{ isFeatured: 'desc' }, { sortOrder: 'asc' }, { likeCount: 'desc' }],
            take: 12,
            include: PLAYLIST_INCLUDE,
          }),
        ]);
        return {
          ...base,
          topTracks,
          newReleases,
          albums: newReleases,
          artists: artistRows.map((a) => this.read.toArtist(a)),
          playlists: playlistRows.map((p) => this.read.toCollection(p, viewer.locale)),
        };
      },
    );
    detail.topTracks = await this.read.annotateLiked(detail.topTracks, viewer.userId);
    return detail;
  }

  private async popularityByGenres(genreIds: string[], viewer: Viewer) {
    const lists = await Promise.all(
      genreIds.map((genreId) => this.popularity.popularTrackIds({ days: 28, limit: 50, genreId })),
    );
    // Asosiy janr birinchi, keyin ichki janrlar aralash; takrorlarsiz.
    const ids = [...new Set(lists.flat())].slice(0, 60);
    return (await this.read.tracksByIds(ids, viewer)).slice(0, 20);
  }

  async mood(idOrSlug: string, viewer: Viewer): Promise<MoodDetail> {
    const m = await this.prisma.mood.findFirst({
      where: { ...idOrSlugWhere(idOrSlug), isActive: true },
      select: this.genreSelect,
    });
    if (!m) throw Errors.notFound('Kayfiyat topilmadi', 'MOOD_NOT_FOUND');
    const key = `mood:${m.id}:${viewer.locale}:${viewer.country}:${viewer.hideExplicit ? 1 : 0}`;
    const detail = await this.cache.wrap(
      key,
      [
        DISCOVERY_CACHE_TAGS.genres,
        DISCOVERY_CACHE_TAGS.catalog,
        DISCOVERY_CACHE_TAGS.collections,
        DISCOVERY_CACHE_TAGS.mood(m.id),
      ],
      300,
      async () => {
        const anon = { ...viewer, userId: undefined };
        const [[base], playlists, tracks] = await Promise.all([
          this.withIcons([m], viewer),
          this.prisma.playlist.findMany({
            where: { AND: [this.read.editorialCollectionWhere(), { moodId: m.id }] },
            orderBy: [{ isFeatured: 'desc' }, { sortOrder: 'asc' }, { likeCount: 'desc' }],
            take: 20,
            include: PLAYLIST_INCLUDE,
          }),
          this.popularity.popularTracks({ days: 28, limit: 30, moodId: m.id }, anon),
        ]);
        return {
          ...base,
          playlists: playlists.map((p) => this.read.toCollection(p, viewer.locale)),
          tracks,
        };
      },
    );
    detail.tracks = await this.read.annotateLiked(detail.tracks, viewer.userId);
    return detail;
  }
}
