import { Injectable } from '@nestjs/common';
import {
  DISCOVERY_CACHE_TAGS,
  type AlbumSummary,
  type ArtistDiscography,
  type ArtistSummary,
  type TrackSummary,
} from '@zornavo/shared';
import { Errors } from '../../common/errors/app-exception';
import { PrismaService } from '../../prisma/prisma.service';
import { NeighboursStore } from '../../recommendations/neighbours.store';
import { PopularityService } from '../../recommendations/popularity.service';
import {
  ALBUM_INCLUDE,
  ARTIST_SELECT,
  CatalogReadService,
  idOrSlugWhere,
} from '../common/catalog-read.service';
import { DiscoveryCacheService } from '../common/discovery-cache.service';
import type { Viewer } from '../common/viewer';

/**
 * Artist sahifasi qo'shimchalari: top treklar (28 kunlik tinglashlar), diskografiya reliz turi bo'yicha
 * (release_tracks/album_artists), "ishtirok etgan" relizlar, o'xshash artistlar (co-occurrence → zaxira:
 * birga ijro etganlar va janrdoshlar), oylik tinglovchilar (`artists.monthly_listeners`, har kecha).
 */
@Injectable()
export class ArtistExtrasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly read: CatalogReadService,
    private readonly cache: DiscoveryCacheService,
    private readonly neighbours: NeighboursStore,
    private readonly popularity: PopularityService,
  ) {}

  private async artist(idOrSlug: string) {
    const a = await this.prisma.artist.findFirst({
      where: { ...idOrSlugWhere(idOrSlug), ...this.read.visibleArtistWhere() },
      select: { id: true, monthlyListeners: true },
    });
    if (!a) throw Errors.notFound('Artist topilmadi');
    return a;
  }

  async topTracks(
    idOrSlug: string,
    viewer: Viewer,
  ): Promise<{ monthlyListeners: number; tracks: TrackSummary[] }> {
    const a = await this.artist(idOrSlug);
    const tracks = await this.cache.wrap(
      `artist:top:${a.id}:${viewer.country}:${viewer.hideExplicit ? 1 : 0}`,
      [DISCOVERY_CACHE_TAGS.artist(a.id), DISCOVERY_CACHE_TAGS.catalog],
      600,
      () =>
        this.popularity.popularTracks(
          { days: 28, limit: 10, artistIds: [a.id] },
          { ...viewer, userId: undefined },
        ),
    );
    return {
      monthlyListeners: a.monthlyListeners,
      tracks: await this.read.annotateLiked(tracks, viewer.userId),
    };
  }

  async discography(idOrSlug: string, viewer: Viewer): Promise<ArtistDiscography> {
    const a = await this.artist(idOrSlug);
    return this.cache.wrap(
      `artist:disco:${a.id}:${viewer.country}:${viewer.hideExplicit ? 1 : 0}`,
      [DISCOVERY_CACHE_TAGS.artist(a.id), DISCOVERY_CACHE_TAGS.catalog],
      600,
      async () => {
        const order = [
          { releaseDate: { sort: 'desc' as const, nulls: 'last' as const } },
          { publishedAt: 'desc' as const },
          { id: 'asc' as const },
        ];
        const own = await this.read.albums(
          { artists: { some: { artistId: a.id, role: 'primary' } } },
          viewer,
          { take: 200, orderBy: order },
        );
        const ownIds = new Set(own.map((x) => x.id));
        // Ishtirok: albomda featured/remixer sifatida yoki boshqa artist relizidagi trekda ijrochi.
        const appearsRows = await this.prisma.album.findMany({
          where: {
            AND: [
              this.read.visibleAlbumWhere(viewer),
              { id: { notIn: [...ownIds] } },
              {
                OR: [
                  { artists: { some: { artistId: a.id, role: { not: 'primary' } } } },
                  {
                    releaseTracks: {
                      some: {
                        track: {
                          artists: { some: { artistId: a.id } },
                          status: 'published',
                          deletedAt: null,
                        },
                      },
                    },
                  },
                ],
              },
            ],
          },
          orderBy: order,
          take: 50,
          include: ALBUM_INCLUDE,
        });
        const byType = (t: AlbumSummary['type']) => own.filter((x) => x.type === t);
        return {
          albums: byType('album'),
          singles: byType('single'),
          eps: byType('ep'),
          compilations: byType('compilation'),
          appearsOn: appearsRows.map((r) => this.read.toAlbum(r)),
        };
      },
    );
  }

  async related(idOrSlug: string, limit = 12): Promise<{ artists: ArtistSummary[] }> {
    const a = await this.artist(idOrSlug);
    return this.cache.wrap(
      `artist:related:${a.id}:${limit}`,
      [DISCOVERY_CACHE_TAGS.artist(a.id), DISCOVERY_CACHE_TAGS.catalog],
      3600,
      async () => {
        const fromNb = (await this.neighbours.artistNeighbours(a.id, limit * 2)).map((n) => n.id);
        const ids = new Set(fromNb.filter((id) => id !== a.id));
        if (ids.size < limit) {
          // Zaxira 1: birga ijro etgan artistlar (feat., remiks).
          const co = await this.prisma.$queryRaw<{ id: string }[]>`
          SELECT ta2.artist_id::text AS id, count(*) AS n
          FROM track_artists ta1 JOIN track_artists ta2 ON ta2.track_id = ta1.track_id AND ta2.artist_id <> ta1.artist_id
          JOIN tracks t ON t.id = ta1.track_id AND t.status = 'published' AND t.deleted_at IS NULL
          WHERE ta1.artist_id = ${a.id}::uuid GROUP BY ta2.artist_id ORDER BY n DESC LIMIT ${limit}`;
          co.forEach((r) => ids.add(r.id));
        }
        if (ids.size < limit) {
          // Zaxira 2: shu janrlardagi mashhur artistlar.
          const genres = await this.prisma.track.findMany({
            where: {
              artists: { some: { artistId: a.id } },
              genreId: { not: null },
              status: 'published',
            },
            select: { genreId: true },
            distinct: ['genreId'],
            take: 5,
          });
          const peers = await this.prisma.artist.findMany({
            where: {
              ...this.read.visibleArtistWhere(),
              id: { notIn: [a.id, ...ids] },
              trackArtists: {
                some: {
                  track: {
                    genreId: { in: genres.flatMap((g) => (g.genreId ? [g.genreId] : [])) },
                    status: 'published',
                  },
                },
              },
            },
            orderBy: [{ monthlyListeners: 'desc' }, { followerCount: 'desc' }],
            take: limit - ids.size,
            select: { id: true },
          });
          peers.forEach((p) => ids.add(p.id));
        }
        ids.delete(a.id);
        return { artists: (await this.read.artistsByIds([...ids])).slice(0, limit) };
      },
    );
  }

  /** Bosh sahifa "mashhur artistlar" uchun. */
  async popularArtists(limit: number, ids?: string[]): Promise<ArtistSummary[]> {
    if (ids?.length) return this.read.artistsByIds(ids);
    const rows = await this.prisma.artist.findMany({
      where: this.read.visibleArtistWhere(),
      orderBy: [{ monthlyListeners: 'desc' }, { followerCount: 'desc' }, { id: 'asc' }],
      take: limit,
      select: ARTIST_SELECT,
    });
    return rows.map((r) => this.read.toArtist(r));
  }
}
