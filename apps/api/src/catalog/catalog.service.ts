import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { DISCOVERY_CACHE_TAGS, type AlbumDetail, type AlbumSummary, type ArtistDetail, type ArtistSummary, type TrackDetail, type TrackSummary } from '@zornavo/shared';
import { AppConfig } from '../config/app-config.service';
import { Errors } from '../common/errors/app-exception';
import { publicMediaUrl } from '../common/http/media-url';
import { DiscoveryCacheService } from '../discovery/common/discovery-cache.service';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Trek/albom/artist sahifalarining shaxsiy bo'lmagan qismi keshi (s). Qisqa: moderatsiya (olib tashlash) ko'pi
 * bilan shuncha kechikib ko'rinadi; ijro esa (`/tracks/:id/stream`) keshsiz tekshiriladi. Yuk sinovida bu
 * sahifalar har biri 8–12 ta Prisma so'rovi edi (docs/LOAD-TESTING.md).
 */
const DETAIL_TTL_SEC = 30;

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
    private readonly cache: DiscoveryCacheService,
  ) {}

  /** `liked` belgisi (faqat kirgan foydalanuvchi uchun; anonimga maydon qo'shilmaydi — avvalgi javob shakli). */
  private async markLiked<T extends TrackSummary>(userId: string | undefined, tracks: T[]): Promise<T[]> {
    const liked = await this.likedSet(userId, tracks.map((t) => t.id));
    return liked ? tracks.map((t) => ({ ...t, liked: liked.has(t.id) })) : tracks;
  }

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
    const [hide, base] = await Promise.all([
      this.hideExplicitFor(userId),
      this.cache.wrap(`cat:track:${idOrSlugValue.toLowerCase().slice(0, 160)}`, [DISCOVERY_CACHE_TAGS.catalog], DETAIL_TTL_SEC, () => this.loadTrack(idOrSlugValue)),
    ]);
    if (!base || (hide && base.explicit)) throw Errors.notFound('Trek topilmadi');
    const [marked] = await this.markLiked(userId, [base]);
    return marked;
  }

  private async loadTrack(idOrSlugValue: string): Promise<TrackDetail | null> {
    const t = await this.prisma.track.findFirst({
      where: { ...idOrSlug(idOrSlugValue), ...visibleTrack(false) },
      include: {
        ...TRACK_INCLUDE,
        genre: { select: { id: true, slug: true, nameI18n: true } },
        credits: { orderBy: { position: 'asc' } },
        lyrics: { where: { status: 'published', deletedAt: null }, select: { id: true } },
      },
    });
    if (!t) return null;
    const names = (t.genre?.nameI18n ?? {}) as Record<string, string>;
    return {
      ...this.toTrack(t),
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
    const base = await this.cache.wrap(
      `cat:album:${idOrSlugValue.toLowerCase().slice(0, 160)}:${hide ? 1 : 0}`,
      [DISCOVERY_CACHE_TAGS.catalog],
      DETAIL_TTL_SEC,
      () => this.loadAlbum(idOrSlugValue, hide),
    );
    if (!base) throw Errors.notFound('Albom topilmadi');
    return { ...base, tracks: await this.markLiked(userId, base.tracks) };
  }

  private async loadAlbum(idOrSlugValue: string, hide: boolean): Promise<AlbumDetail | null> {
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
    if (!a) return null;
    const tracks = a.releaseTracks.map((rt) => rt.track);
    return {
      ...this.toAlbum(a),
      description: a.description,
      trackCount: tracks.length,
      durationSec: Math.round(tracks.reduce((s, t) => s + t.durationMs, 0) / 1000),
      tracks: tracks.map((t) => this.toTrack(t)),
    };
  }

  async artist(idOrSlugValue: string, userId?: string): Promise<ArtistDetail> {
    const hide = await this.hideExplicitFor(userId);
    const base = await this.cache.wrap(
      `cat:artist:${idOrSlugValue.toLowerCase().slice(0, 160)}:${hide ? 1 : 0}`,
      [DISCOVERY_CACHE_TAGS.catalog],
      DETAIL_TTL_SEC,
      () => this.loadArtist(idOrSlugValue, hide),
    );
    if (!base) throw Errors.notFound('Artist topilmadi');
    return { ...base, topTracks: await this.markLiked(userId, base.topTracks) };
  }

  private async loadArtist(idOrSlugValue: string, hide: boolean): Promise<ArtistDetail | null> {
    const a = await this.prisma.artist.findFirst({
      where: { ...idOrSlug(idOrSlugValue), deletedAt: null, status: 'active' },
      include: { avatar: { select: { storageKey: true } }, banner: { select: { storageKey: true } } },
    });
    if (!a) return null;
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
    return {
      ...this.toArtist(a),
      bio: a.bio,
      bannerUrl: this.url(a.banner?.storageKey),
      followerCount: a.followerCount,
      monthlyListeners: a.monthlyListeners,
      topTracks: topTracks.map((t) => this.toTrack(t)),
      albums: albums.map((x) => this.toAlbum(x)),
    };
  }
}
