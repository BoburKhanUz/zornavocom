import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { AlbumDetail, AlbumSummary, ArtistDetail, ArtistSummary, HomeResponse, TrackDetail, TrackSummary } from '@zornavo/shared';
import { AppConfig } from '../config/app-config.service';
import { Errors } from '../common/errors/app-exception';
import { publicMediaUrl } from '../common/http/media-url';
import { PrismaService } from '../prisma/prisma.service';

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Slug'lar har doim kichik harfda saqlanadi (CHECK), shuning uchun oddiy tenglik indeksdan foydalanadi. */
export const idOrSlug = (v: string) => (UUID_RE.test(v) ? { id: v } : { slug: v.toLowerCase() });

/** Trekning asosiy relizi: e'lon qilingan eng birinchi albom (trek bir nechta relizda bo'lishi mumkin). */
const PRIMARY_RELEASE = {
  where: { album: { status: 'published', deletedAt: null } },
  orderBy: [{ album: { releaseDate: 'asc' } }, { albumId: 'asc' }],
  take: 1,
  select: { album: { select: { id: true, title: true, releaseDate: true, cover: { select: { storageKey: true } } } } },
} satisfies Prisma.Track$releaseTracksArgs;

export const ARTIST_SELECT = {
  id: true,
  name: true,
  slug: true,
  verifiedAt: true,
  avatar: { select: { storageKey: true } },
} satisfies Prisma.ArtistSelect;

export const TRACK_INCLUDE = {
  cover: { select: { storageKey: true } },
  releaseTracks: PRIMARY_RELEASE,
  artists: { orderBy: { position: 'asc' }, include: { artist: { select: ARTIST_SELECT } } },
} satisfies Prisma.TrackInclude;

export const ALBUM_INCLUDE = {
  cover: { select: { storageKey: true } },
  artists: { orderBy: { position: 'asc' }, include: { artist: { select: ARTIST_SELECT } } },
} satisfies Prisma.AlbumInclude;

export type TrackRow = Prisma.TrackGetPayload<{ include: typeof TRACK_INCLUDE }>;
export type AlbumRow = Prisma.AlbumGetPayload<{ include: typeof ALBUM_INCLUDE }>;
export type ArtistRow = Prisma.ArtistGetPayload<{ select: typeof ARTIST_SELECT }>;

/** Faqat tinglovchilarga ko'rinadigan kontent: chiqarilgan, o'chirilmagan, reliz vaqti kelgan. */
export const visibleTrack = (hideExplicit: boolean): Prisma.TrackWhereInput => ({
  status: 'published',
  deletedAt: null,
  OR: [{ releaseAt: null }, { releaseAt: { lte: new Date() } }],
  ...(hideExplicit ? { explicit: false } : {}),
});
export const visibleAlbum = (hideExplicit: boolean): Prisma.AlbumWhereInput => ({
  status: 'published',
  deletedAt: null,
  OR: [{ releaseAt: null }, { releaseAt: { lte: new Date() } }],
  ...(hideExplicit ? { explicit: false } : {}),
});

/** Katalogni o'qish (minimal: frontendlar integratsiyasi uchun). */
@Injectable()
export class CatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
  ) {}

  private url(key: string | null | undefined) {
    return publicMediaUrl(this.config.get('CDN_PUBLIC_URL'), key);
  }

  async hideExplicitFor(userId?: string): Promise<boolean> {
    if (!userId) return false;
    const u = await this.prisma.user.findUnique({ where: { id: userId }, select: { hideExplicit: true } });
    return u?.hideExplicit ?? false;
  }

  async likedSet(userId: string | undefined, trackIds: string[]): Promise<Set<string> | null> {
    if (!userId || !trackIds.length) return null;
    const rows = await this.prisma.trackLike.findMany({ where: { userId, trackId: { in: trackIds } }, select: { trackId: true } });
    return new Set(rows.map((r) => r.trackId));
  }

  toArtist(a: ArtistRow): ArtistSummary {
    return { id: a.id, name: a.name, slug: a.slug, avatarUrl: this.url(a.avatar?.storageKey), verified: Boolean(a.verifiedAt) };
  }

  toTrack(t: TrackRow, liked?: Set<string> | null): TrackSummary {
    const album = t.releaseTracks[0]?.album;
    return {
      id: t.id,
      title: t.version ? `${t.title} (${t.version})` : t.title,
      durationSec: Math.round(t.durationMs / 1000),
      explicit: t.explicit,
      coverUrl: this.url(t.cover?.storageKey ?? album?.cover?.storageKey),
      artists: t.artists.map((x) => this.toArtist(x.artist)),
      album: album ? { id: album.id, title: album.title } : null,
      playCount: Number(t.playCount),
      ...(liked ? { liked: liked.has(t.id) } : {}),
    };
  }

  toAlbum(a: AlbumRow): AlbumSummary {
    return {
      id: a.id,
      title: a.title,
      type: a.type,
      coverUrl: this.url(a.cover?.storageKey),
      releaseDate: a.releaseDate ? a.releaseDate.toISOString().slice(0, 10) : null,
      artists: a.artists.map((x) => this.toArtist(x.artist)),
    };
  }

  async track(idOrSlugValue: string, userId?: string): Promise<TrackDetail> {
    const hide = await this.hideExplicitFor(userId);
    const t = await this.prisma.track.findFirst({
      where: { ...idOrSlug(idOrSlugValue), ...visibleTrack(false) },
      include: {
        ...TRACK_INCLUDE,
        genre: { select: { id: true, slug: true, nameI18n: true } },
        credits: { orderBy: { position: 'asc' } },
        lyrics: { where: { status: 'published', deletedAt: null }, select: { id: true } },
      },
    });
    if (!t || (hide && t.explicit)) throw Errors.notFound('Trek topilmadi');
    const liked = await this.likedSet(userId, [t.id]);
    const names = (t.genre?.nameI18n ?? {}) as Record<string, string>;
    return {
      ...this.toTrack(t, liked),
      language: t.language,
      genre: t.genre ? { id: t.genre.id, slug: t.genre.slug, name: names['uz-Latn'] ?? t.genre.slug } : null,
      releaseDate:
        t.releaseTracks[0]?.album.releaseDate?.toISOString().slice(0, 10) ?? t.publishedAt?.toISOString().slice(0, 10) ?? null,
      hasLyrics: t.lyrics.length > 0,
      credits: t.credits.map((c) => ({ role: c.role, name: c.name, artistId: c.artistId })),
    };
  }

  async album(idOrSlugValue: string, userId?: string): Promise<AlbumDetail> {
    const hide = await this.hideExplicitFor(userId);
    const a = await this.prisma.album.findFirst({
      where: { ...idOrSlug(idOrSlugValue), ...visibleAlbum(false) },
      include: {
        ...ALBUM_INCLUDE,
        releaseTracks: {
          where: { track: visibleTrack(hide) },
          orderBy: [{ discNumber: 'asc' }, { position: 'asc' }],
          include: { track: { include: TRACK_INCLUDE } },
        },
      },
    });
    if (!a) throw Errors.notFound('Albom topilmadi');
    const tracks = a.releaseTracks.map((rt) => rt.track);
    const liked = await this.likedSet(userId, tracks.map((t) => t.id));
    return {
      ...this.toAlbum(a),
      description: a.description,
      trackCount: tracks.length,
      durationSec: Math.round(tracks.reduce((s, t) => s + t.durationMs, 0) / 1000),
      tracks: tracks.map((t) => this.toTrack(t, liked)),
    };
  }

  async artist(idOrSlugValue: string, userId?: string): Promise<ArtistDetail> {
    const hide = await this.hideExplicitFor(userId);
    const a = await this.prisma.artist.findFirst({
      where: { ...idOrSlug(idOrSlugValue), deletedAt: null, status: 'active' },
      include: { avatar: { select: { storageKey: true } }, banner: { select: { storageKey: true } } },
    });
    if (!a) throw Errors.notFound('Artist topilmadi');
    const [topTracks, albums] = await Promise.all([
      this.prisma.track.findMany({
        where: { ...visibleTrack(hide), artists: { some: { artistId: a.id } } },
        orderBy: { playCount: 'desc' },
        take: 10,
        include: TRACK_INCLUDE,
      }),
      this.prisma.album.findMany({
        where: { ...visibleAlbum(hide), artists: { some: { artistId: a.id } } },
        orderBy: { releaseDate: 'desc' },
        take: 50,
        include: ALBUM_INCLUDE,
      }),
    ]);
    const liked = await this.likedSet(userId, topTracks.map((t) => t.id));
    return {
      ...this.toArtist(a),
      bio: a.bio,
      bannerUrl: this.url(a.banner?.storageKey),
      followerCount: a.followerCount,
      monthlyListeners: a.monthlyListeners,
      topTracks: topTracks.map((t) => this.toTrack(t, liked)),
      albums: albums.map((x) => this.toAlbum(x)),
    };
  }

  async home(userId?: string): Promise<HomeResponse> {
    const hide = await this.hideExplicitFor(userId);
    const [trending, fresh, newAlbums, artists] = await Promise.all([
      this.prisma.track.findMany({ where: visibleTrack(hide), orderBy: { playCount: 'desc' }, take: 20, include: TRACK_INCLUDE }),
      this.prisma.track.findMany({ where: visibleTrack(hide), orderBy: { publishedAt: 'desc' }, take: 20, include: TRACK_INCLUDE }),
      this.prisma.album.findMany({ where: visibleAlbum(hide), orderBy: [{ releaseDate: 'desc' }, { publishedAt: 'desc' }], take: 12, include: ALBUM_INCLUDE }),
      this.prisma.artist.findMany({ where: { deletedAt: null, status: 'active' }, orderBy: { followerCount: 'desc' }, take: 12, select: ARTIST_SELECT }),
    ]);
    const liked = await this.likedSet(userId, [...trending, ...fresh].map((t) => t.id));
    return {
      sections: [
        { key: 'trending', type: 'tracks', title: 'Trendlar', items: trending.map((t) => this.toTrack(t, liked)) },
        { key: 'new_releases', type: 'tracks', title: 'Yangi treklar', items: fresh.map((t) => this.toTrack(t, liked)) },
        { key: 'new_albums', type: 'albums', title: 'Yangi relizlar', items: newAlbums.map((a) => this.toAlbum(a)) },
        { key: 'popular_artists', type: 'artists', title: 'Mashhur artistlar', items: artists.map((a) => this.toArtist(a)) },
      ],
    };
  }
}
