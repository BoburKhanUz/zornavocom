import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  DISCOVERY_CACHE_TAGS,
  type AlbumDetail,
  type AlbumSummary,
  type ArtistDetail,
  type ArtistSummary,
  type TrackDetail,
  type TrackSummary,
} from '@zornavo/shared';
import { AppConfig } from '../config/app-config.service';
import { Errors } from '../common/errors/app-exception';
import { publicMediaUrl } from '../common/http/media-url';
import { DiscoveryCacheService } from '../discovery/common/discovery-cache.service';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Trek/albom/artist sahifalarining shaxsiy bo'lmagan qismi keshi (s). Kalit va teg — obyekt ID'si
 * (`track:<id>` …): takedown/tahrir/go-live `CatalogInvalidationService` orqali darhol bekor qiladi, TTL faqat
 * ilgaksiz o'zgarishlar (ijro soni, obunachilar) uchun. Ijro (`/tracks/:id/stream`) har doim keshsiz
 * tekshiriladi. Yuk sinovida bu sahifalar har biri 8–12 ta Prisma so'rovi edi (docs/LOAD-TESTING.md).
 */
const DETAIL_TTL_SEC = 120;

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Slug'lar har doim kichik harfda saqlanadi (CHECK), shuning uchun oddiy tenglik indeksdan foydalanadi. */
export const idOrSlug = (v: string) => (UUID_RE.test(v) ? { id: v } : { slug: v.toLowerCase() });

/** Trekning asosiy relizi: e'lon qilingan eng birinchi albom (trek bir nechta relizda bo'lishi mumkin). */
const PRIMARY_RELEASE = {
  where: { album: { status: 'published', deletedAt: null } },
  orderBy: [{ album: { releaseDate: 'asc' } }, { albumId: 'asc' }],
  take: 1,
  select: {
    album: {
      select: { id: true, title: true, releaseDate: true, cover: { select: { storageKey: true } } },
    },
  },
} satisfies Prisma.Track$releaseTracksArgs;

export const ARTIST_SELECT = {
  id: true,
  name: true,
  slug: true,
  verifiedAt: true,
  isAi: true,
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

  /**
   * Slug → ID (kesh kaliti va tegi doim ID bo'yicha, aks holda slug orqali olingan sahifani obyekt tegi bilan
   * bekor qilib bo'lmasdi). Ko'rinishdan qat'i nazar: ko'rinish keshlangan yuklovchida tekshiriladi.
   */
  private async resolveId(kind: 'track' | 'album' | 'artist', v: string): Promise<string | null> {
    if (UUID_RE.test(v)) return v.toLowerCase();
    const where = { slug: v.toLowerCase().slice(0, 160), deletedAt: null };
    const select = { id: true } as const;
    const row =
      kind === 'track'
        ? await this.prisma.track.findFirst({ where, select })
        : kind === 'album'
          ? await this.prisma.album.findFirst({ where, select })
          : await this.prisma.artist.findFirst({ where, select });
    return row?.id ?? null;
  }

  /** `liked` belgisi (faqat kirgan foydalanuvchi uchun; anonimga maydon qo'shilmaydi — avvalgi javob shakli). */
  private async markLiked<T extends TrackSummary>(
    userId: string | undefined,
    tracks: T[],
  ): Promise<T[]> {
    const liked = await this.likedSet(
      userId,
      tracks.map((t) => t.id),
    );
    return liked ? tracks.map((t) => ({ ...t, liked: liked.has(t.id) })) : tracks;
  }

  private url(key: string | null | undefined) {
    return publicMediaUrl(this.config.get('CDN_PUBLIC_URL'), key);
  }

  async hideExplicitFor(userId?: string): Promise<boolean> {
    if (!userId) return false;
    const u = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { hideExplicit: true },
    });
    return u?.hideExplicit ?? false;
  }

  async likedSet(userId: string | undefined, trackIds: string[]): Promise<Set<string> | null> {
    if (!userId || !trackIds.length) return null;
    const rows = await this.prisma.trackLike.findMany({
      where: { userId, trackId: { in: trackIds } },
      select: { trackId: true },
    });
    return new Set(rows.map((r) => r.trackId));
  }

  toArtist(a: ArtistRow): ArtistSummary {
    return {
      id: a.id,
      name: a.name,
      slug: a.slug,
      avatarUrl: this.url(a.avatar?.storageKey),
      verified: Boolean(a.verifiedAt),
      ai: a.isAi,
    };
  }

  toTrack(t: TrackRow, liked?: Set<string> | null): TrackSummary {
    const album = t.releaseTracks[0]?.album;
    return {
      id: t.id,
      title: t.version ? `${t.title} (${t.version})` : t.title,
      durationSec: Math.round(t.durationMs / 1000),
      explicit: t.explicit,
      ai: t.isAi || t.artists.some((x) => x.artist.isAi),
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
    const id = await this.resolveId('track', idOrSlugValue);
    if (!id) throw Errors.notFound('Trek topilmadi');
    const [hide, base] = await Promise.all([
      this.hideExplicitFor(userId),
      this.cache.wrap(
        `cat:track:${id}`,
        [DISCOVERY_CACHE_TAGS.catalog, DISCOVERY_CACHE_TAGS.track(id)],
        DETAIL_TTL_SEC,
        () => this.loadTrack(id),
      ),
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
      genre: t.genre
        ? { id: t.genre.id, slug: t.genre.slug, name: names['uz-Latn'] ?? t.genre.slug }
        : null,
      releaseDate:
        t.releaseTracks[0]?.album.releaseDate?.toISOString().slice(0, 10) ??
        t.publishedAt?.toISOString().slice(0, 10) ??
        null,
      hasLyrics: t.lyrics.length > 0,
      credits: t.credits.map((c) => ({ role: c.role, name: c.name, artistId: c.artistId })),
    };
  }

  async album(idOrSlugValue: string, userId?: string): Promise<AlbumDetail> {
    const [hide, id] = await Promise.all([
      this.hideExplicitFor(userId),
      this.resolveId('album', idOrSlugValue),
    ]);
    if (!id) throw Errors.notFound('Albom topilmadi');
    const base = await this.cache.wrap(
      `cat:album:${id}:${hide ? 1 : 0}`,
      [DISCOVERY_CACHE_TAGS.catalog, DISCOVERY_CACHE_TAGS.album(id)],
      DETAIL_TTL_SEC,
      () => this.loadAlbum(id, hide),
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
    const [hide, id] = await Promise.all([
      this.hideExplicitFor(userId),
      this.resolveId('artist', idOrSlugValue),
    ]);
    if (!id) throw Errors.notFound('Artist topilmadi');
    const base = await this.cache.wrap(
      `cat:artist:${id}:${hide ? 1 : 0}`,
      [DISCOVERY_CACHE_TAGS.catalog, DISCOVERY_CACHE_TAGS.artist(id)],
      DETAIL_TTL_SEC,
      () => this.loadArtist(id, hide),
    );
    if (!base) throw Errors.notFound('Artist topilmadi');
    return { ...base, topTracks: await this.markLiked(userId, base.topTracks) };
  }

  private async loadArtist(idOrSlugValue: string, hide: boolean): Promise<ArtistDetail | null> {
    const a = await this.prisma.artist.findFirst({
      where: { ...idOrSlug(idOrSlugValue), deletedAt: null, status: 'active' },
      include: {
        avatar: { select: { storageKey: true } },
        banner: { select: { storageKey: true } },
      },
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
