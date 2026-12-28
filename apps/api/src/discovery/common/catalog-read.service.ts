import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  DEFAULT_LOCALE,
  LOCALES,
  type AlbumSummary,
  type ArtistSummary,
  type CollectionSummary,
  type DiscoveryGenre,
  type Locale,
  type TrackSummary,
} from '@zornavo/shared';
import type { FastifyRequest } from 'fastify';
import { publicMediaUrl } from '../../common/http/media-url';
import type { AuthUser } from '../../common/security/auth-user';
import { AppConfig } from '../../config/app-config.service';
import { PrismaService } from '../../prisma/prisma.service';
import { SettingsService } from '../../settings/settings.service';
import {
  countryFromRequest,
  localeFromAcceptLanguage,
  platformFromRequest,
  type Viewer,
} from './viewer';

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const idOrSlugWhere = (v: string) =>
  UUID_RE.test(v) ? { id: v } : { slug: v.toLowerCase() };

/** Trekning asosiy relizi: e'lon qilingan eng birinchi albom. */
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

export const PLAYLIST_INCLUDE = {
  cover: { select: { storageKey: true } },
  owner: { select: { id: true, displayName: true } },
} satisfies Prisma.PlaylistInclude;

export type TrackRow = Prisma.TrackGetPayload<{ include: typeof TRACK_INCLUDE }>;
export type AlbumRow = Prisma.AlbumGetPayload<{ include: typeof ALBUM_INCLUDE }>;
export type ArtistRow = Prisma.ArtistGetPayload<{ select: typeof ARTIST_SELECT }>;
export type PlaylistRow = Prisma.PlaylistGetPayload<{ include: typeof PLAYLIST_INCLUDE }>;

/** Muqova/janr rangi uchun brend gradienti (qora + oltin) — rang berilmagan bo'lsa. */
const DEFAULT_GRADIENT: [string, string] = ['#facc15', '#09090b'];

/** `#aaa,#bbb`, `#aaa #bbb`, `linear-gradient(…#aaa…#bbb…)` yoki bitta rang → [from, to]. */
export function gradientFromColor(color: string | null | undefined): [string, string] {
  if (!color) return DEFAULT_GRADIENT;
  const found = color.match(/#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)/g) ?? [];
  const [from, to] = found;
  if (from && to) return [from, to];
  if (from) return [from, DEFAULT_GRADIENT[1]];
  return DEFAULT_GRADIENT;
}

/** i18n JSON dan til bo'yicha qiymat: locale → uz-Latn → birinchi mavjud → fallback. */
export function pickI18n(json: unknown, locale: Locale, fallback: string): string {
  if (!json || typeof json !== 'object') return fallback;
  const rec = json as Record<string, unknown>;
  for (const key of [locale, DEFAULT_LOCALE, ...LOCALES]) {
    const v = rec[key];
    if (typeof v === 'string' && v.trim()) return v;
  }
  return fallback;
}

export const activeWindow = (now: Date): Prisma.ReleaseAvailabilityWhereInput => ({
  AND: [
    { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
    { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
  ],
});

/**
 * Katalogni tinglovchi uchun o'qish: ko'rinish qoidalari (chiqarilgan, o'chirilmagan, reliz vaqti kelgan,
 * explicit filtri, hudud), xaritalash (Summary sxemalari) va so'rov konteksti (Viewer).
 */
@Injectable()
export class CatalogReadService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
    private readonly settings: SettingsService,
  ) {}

  url(key: string | null | undefined): string | null {
    return publicMediaUrl(this.config.get('CDN_PUBLIC_URL'), key);
  }

  /** So'rovdan Viewer: foydalanuvchi sozlamalari (til, hideExplicit), Accept-Language, hudud, platforma. */
  async viewer(req: FastifyRequest, user?: AuthUser, platformQuery?: string): Promise<Viewer> {
    const u = user
      ? await this.prisma.user.findUnique({
          where: { id: user.id },
          select: { locale: true, hideExplicit: true },
        })
      : null;
    const userLocale =
      u && (LOCALES as readonly string[]).includes(u.locale) ? (u.locale as Locale) : null;
    // Til tanlovi: foydalanuvchi profili (UI'da tanlangan) → Accept-Language → uz-Latn.
    const locale =
      userLocale ?? localeFromAcceptLanguage(req.headers['accept-language']) ?? DEFAULT_LOCALE;
    const country =
      countryFromRequest(
        req,
        this.config.get('TRUST_PROXY'),
        this.config.get('TRUSTED_PROXY_CIDRS'),
      ) ?? (await this.settings.get('default_territory'));
    return {
      userId: user?.id,
      locale,
      hideExplicit: u?.hideExplicit ?? false,
      country,
      platform: platformFromRequest(req, platformQuery),
    };
  }

  // ---------- Ko'rinish filtrlari ----------
  visibleTrackWhere(
    v: Pick<Viewer, 'hideExplicit' | 'country'>,
    now = new Date(),
  ): Prisma.TrackWhereInput {
    // Hudud (release_availability): exclude ro'yxatida bo'lmasin; include qoidasi bo'lsa — ro'yxatda bo'lsin.
    return {
      AND: [
        { status: 'published', deletedAt: null },
        { OR: [{ releaseAt: null }, { releaseAt: { lte: now } }] },
        v.hideExplicit ? { explicit: false } : {},
        {
          availability: {
            none: { mode: 'exclude', territories: { has: v.country }, ...activeWindow(now) },
          },
        },
        {
          OR: [
            { availability: { none: { mode: 'include', ...activeWindow(now) } } },
            {
              availability: {
                some: { mode: 'include', territories: { has: v.country }, ...activeWindow(now) },
              },
            },
          ],
        },
        // Relizlari bo'lsa, kamida bittasi shu hududda ochiq bo'lsin (albom darajasidagi cheklov).
        {
          OR: [
            { releaseTracks: { none: {} } },
            { releaseTracks: { some: { album: this.albumAvailability(v.country, now) } } },
          ],
        },
      ],
    };
  }

  private albumAvailability(country: string, now: Date): Prisma.AlbumWhereInput {
    return {
      status: 'published',
      deletedAt: null,
      availability: {
        none: { mode: 'exclude', territories: { has: country }, ...activeWindow(now) },
      },
      OR: [
        { availability: { none: { mode: 'include', ...activeWindow(now) } } },
        {
          availability: {
            some: { mode: 'include', territories: { has: country }, ...activeWindow(now) },
          },
        },
      ],
    };
  }

  visibleAlbumWhere(
    v: Pick<Viewer, 'hideExplicit' | 'country'>,
    now = new Date(),
  ): Prisma.AlbumWhereInput {
    return {
      AND: [
        this.albumAvailability(v.country, now),
        { OR: [{ releaseAt: null }, { releaseAt: { lte: now } }] },
        v.hideExplicit ? { explicit: false } : {},
      ],
    };
  }

  visibleArtistWhere(): Prisma.ArtistWhereInput {
    return { deletedAt: null, status: 'active' };
  }

  /** Ommaviy tahririy/tizim to'plamlari: e'lon qilingan va oynasi ochiq. */
  publicCollectionWhere(now = new Date()): Prisma.PlaylistWhereInput {
    return {
      AND: [
        { deletedAt: null, visibility: 'public' },
        {
          OR: [
            { kind: 'user' },
            { kind: 'system', ownerUserId: null },
            {
              kind: 'editorial',
              OR: [
                { editorialStatus: 'published' },
                { editorialStatus: 'scheduled', publishAt: { lte: now } },
              ],
            },
          ],
        },
        { OR: [{ publishAt: null }, { publishAt: { lte: now } }] },
        { OR: [{ unpublishAt: null }, { unpublishAt: { gt: now } }] },
      ],
    };
  }

  editorialCollectionWhere(now = new Date()): Prisma.PlaylistWhereInput {
    return {
      AND: [
        this.publicCollectionWhere(now),
        { kind: { in: ['editorial', 'system'] }, ownerUserId: null },
      ],
    };
  }

  // ---------- Xaritalash ----------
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

  toCollection(p: PlaylistRow, locale: Locale): CollectionSummary {
    const ownerName = p.owner?.displayName ?? 'ZoʻrNavo';
    return {
      id: p.id,
      title: pickI18n(p.titleI18n, locale, p.title),
      description:
        p.description || p.descriptionI18n
          ? pickI18n(p.descriptionI18n, locale, p.description ?? '') || null
          : null,
      coverUrl: this.url(p.cover?.storageKey),
      coverColor: p.coverColor,
      owner: { id: p.owner?.id ?? 'zornavo', displayName: ownerName },
      ownerName,
      trackCount: p.trackCount,
      isPublic: p.visibility === 'public',
      editorial: p.kind !== 'user',
      kind: p.kind,
    };
  }

  toGenre(
    g: {
      id: string;
      slug: string;
      nameI18n: unknown;
      color: string | null;
      icon?: { storageKey: string } | null;
    },
    locale: Locale,
  ): DiscoveryGenre {
    return {
      id: g.id,
      slug: g.slug,
      name: pickI18n(g.nameI18n, locale, g.slug),
      colors: gradientFromColor(g.color),
      iconUrl: this.url(g.icon?.storageKey),
    };
  }

  // ---------- ID bo'yicha (tartib saqlanadi, ko'rinmaslari tashlanadi) ----------
  async tracksByIds(ids: string[], v: Viewer): Promise<TrackSummary[]> {
    if (!ids.length) return [];
    const rows = await this.prisma.track.findMany({
      where: { AND: [{ id: { in: ids } }, this.visibleTrackWhere(v)] },
      include: TRACK_INCLUDE,
    });
    const byId = new Map(rows.map((r) => [r.id, r]));
    const liked = await this.likedSet(
      v.userId,
      rows.map((r) => r.id),
    );
    return ids.flatMap((id) => {
      const r = byId.get(id);
      return r ? [this.toTrack(r, liked)] : [];
    });
  }

  /** Tinglovchiga ko'rinadigan treklar soni, `max` gacha sanaladi (to'lqin qayta aylanishi uchun). */
  async countVisible(v: Viewer, excludeIds: readonly string[], max: number): Promise<number> {
    const rows = await this.prisma.track.findMany({
      where: { AND: [{ id: { notIn: excludeIds.slice(0, 2000) } }, this.visibleTrackWhere(v)] },
      select: { id: true },
      take: max,
    });
    return rows.length;
  }

  async trackRows(
    where: Prisma.TrackWhereInput,
    v: Viewer,
    opts: { orderBy?: Prisma.TrackOrderByWithRelationInput[]; take: number; skip?: number },
  ): Promise<TrackRow[]> {
    return this.prisma.track.findMany({
      where: { AND: [where, this.visibleTrackWhere(v)] },
      orderBy: opts.orderBy ?? [{ playCount: 'desc' }, { id: 'asc' }],
      take: opts.take,
      skip: opts.skip,
      include: TRACK_INCLUDE,
    });
  }

  async tracks(
    where: Prisma.TrackWhereInput,
    v: Viewer,
    opts: { orderBy?: Prisma.TrackOrderByWithRelationInput[]; take: number; skip?: number },
  ): Promise<TrackSummary[]> {
    const rows = await this.trackRows(where, v, opts);
    const liked = await this.likedSet(
      v.userId,
      rows.map((r) => r.id),
    );
    return rows.map((r) => this.toTrack(r, liked));
  }

  async albumsByIds(ids: string[], v: Viewer): Promise<AlbumSummary[]> {
    if (!ids.length) return [];
    const rows = await this.prisma.album.findMany({
      where: { AND: [{ id: { in: ids } }, this.visibleAlbumWhere(v)] },
      include: ALBUM_INCLUDE,
    });
    const byId = new Map(rows.map((r) => [r.id, r]));
    return ids.flatMap((id) => (byId.has(id) ? [this.toAlbum(byId.get(id)!)] : []));
  }

  async albums(
    where: Prisma.AlbumWhereInput,
    v: Viewer,
    opts: { orderBy?: Prisma.AlbumOrderByWithRelationInput[]; take: number; skip?: number },
  ): Promise<AlbumSummary[]> {
    const rows = await this.prisma.album.findMany({
      where: { AND: [where, this.visibleAlbumWhere(v)] },
      orderBy: opts.orderBy ?? [
        { releaseDate: { sort: 'desc', nulls: 'last' } },
        { publishedAt: 'desc' },
        { id: 'asc' },
      ],
      take: opts.take,
      skip: opts.skip,
      include: ALBUM_INCLUDE,
    });
    return rows.map((r) => this.toAlbum(r));
  }

  async artistsByIds(ids: string[]): Promise<ArtistSummary[]> {
    if (!ids.length) return [];
    const rows = await this.prisma.artist.findMany({
      where: { id: { in: ids }, ...this.visibleArtistWhere() },
      select: ARTIST_SELECT,
    });
    const byId = new Map(rows.map((r) => [r.id, r]));
    return ids.flatMap((id) => (byId.has(id) ? [this.toArtist(byId.get(id)!)] : []));
  }

  async collectionsByIds(ids: string[], locale: Locale): Promise<CollectionSummary[]> {
    if (!ids.length) return [];
    const rows = await this.prisma.playlist.findMany({
      where: { AND: [{ id: { in: ids } }, this.publicCollectionWhere()] },
      include: PLAYLIST_INCLUDE,
    });
    const byId = new Map(rows.map((r) => [r.id, r]));
    return ids.flatMap((id) => (byId.has(id) ? [this.toCollection(byId.get(id)!, locale)] : []));
  }

  async likedSet(userId: string | undefined, trackIds: string[]): Promise<Set<string> | null> {
    if (!userId || !trackIds.length) return null;
    const rows = await this.prisma.trackLike.findMany({
      where: { userId, trackId: { in: trackIds } },
      select: { trackId: true },
    });
    return new Set(rows.map((r) => r.trackId));
  }

  /** Keshdan olingan (shaxsiy bo'lmagan) treklar ro'yxatiga `liked` belgisini qo'shadi. */
  async annotateLiked(tracks: TrackSummary[], userId?: string): Promise<TrackSummary[]> {
    if (!userId || !tracks.length) return tracks;
    const liked = await this.likedSet(userId, [...new Set(tracks.map((t) => t.id))]);
    return tracks.map((t) => ({ ...t, liked: liked?.has(t.id) ?? false }));
  }
}
