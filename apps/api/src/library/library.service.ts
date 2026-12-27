import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { LibrarySummary, ListQuery, ToggleResult } from '@zornavo/shared';
import {
  ALBUM_INCLUDE,
  ARTIST_SELECT,
  CatalogService,
  TRACK_INCLUDE,
  visibleAlbum,
  visibleTrack,
} from '../catalog/catalog.service';
import { Errors } from '../common/errors/app-exception';
import { PrismaService } from '../prisma/prisma.service';
import { decodeCursor, pageOf } from './cursor';

const now = () => new Date();

/**
 * Kutubxona: trek/albom layklari, artist/pleylist obunalari.
 * Hisoblagichlar (tracks.like_count, albums.like_count, artists.follower_count, playlists.like_count) layk yozuvi
 * bilan BIR tranzaksiyada `createMany(skipDuplicates)`/`deleteMany` natijasiga qarab o'zgaradi — takroriy
 * PUT/DELETE yoki parallel so'rovlar hisoblagichni buzmaydi.
 */
/**
 * Like/obuna + hisoblagich — bitta SQL bayonot (atomar). Avval interaktiv tranzaksiya edi (2–3 aylanma yo'l JS orqali):
 * mashhur trekda qator qulfi JS kechikishi davomida ushlanib, ulanishlar "idle in transaction" bo'lib pulni to'ldirardi
 * (docs/LOAD-TESTING.md). Jadval/ustun nomlari — faqat quyidagi konstantalar (foydalanuvchi kiritmasi emas).
 */
const TOGGLES = {
  track: { link: 'track_likes', key: 'track_id', target: 'tracks', counter: 'like_count' },
  album: { link: 'album_likes', key: 'album_id', target: 'albums', counter: 'like_count' },
  artist: {
    link: 'artist_follows',
    key: 'artist_id',
    target: 'artists',
    counter: 'follower_count',
  },
  playlist: {
    link: 'playlist_likes',
    key: 'playlist_id',
    target: 'playlists',
    counter: 'like_count',
  },
} as const;

@Injectable()
export class LibraryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: CatalogService,
  ) {}

  /** Keyset: (createdAt DESC, key DESC). */
  private keyset(cursor: string | undefined, key: string): Prisma.TrackLikeWhereInput | undefined {
    const c = decodeCursor(cursor);
    if (!c) return undefined;
    return { OR: [{ createdAt: { lt: c.t } }, { createdAt: c.t, [key]: { lt: c.id } }] } as never;
  }

  private async toggle(
    kind: keyof typeof TOGGLES,
    userId: string,
    targetId: string,
    on: boolean,
  ): Promise<number> {
    const t = TOGGLES[kind];
    const [link, key, target, counter] = [t.link, t.key, t.target, t.counter].map((x) =>
      Prisma.raw(`"${x}"`),
    );
    const change = on
      ? Prisma.sql`INSERT INTO ${link} (user_id, ${key}) VALUES (${userId}::uuid, ${targetId}::uuid) ON CONFLICT DO NOTHING RETURNING 1`
      : Prisma.sql`DELETE FROM ${link} WHERE user_id = ${userId}::uuid AND ${key} = ${targetId}::uuid RETURNING 1`;
    const rows = await this.prisma.$queryRaw<{ count: number }[]>`
      WITH c AS (${change}),
      u AS (
        UPDATE ${target} SET ${counter} = ${counter} + ${on ? 1 : -1} * (SELECT count(*) FROM c)::int
        WHERE id = ${targetId}::uuid AND EXISTS (SELECT 1 FROM c)
        RETURNING ${counter} AS n
      )
      SELECT COALESCE((SELECT n FROM u), (SELECT ${counter} FROM ${target} WHERE id = ${targetId}::uuid), 0)::int AS count`;
    return Math.max(0, rows[0]?.count ?? 0);
  }

  // ---------- Treklar ----------
  async likeTrack(userId: string, trackId: string, like: boolean): Promise<ToggleResult> {
    if (like) {
      const exists = await this.prisma.track.findFirst({
        where: { id: trackId, ...visibleTrack(false) },
        select: { id: true },
      });
      if (!exists) throw Errors.notFound('Trek topilmadi');
    }
    const count = await this.toggle('track', userId, trackId, like);
    return { active: like, count };
  }

  async likedTracks(userId: string, q: ListQuery) {
    const hide = await this.catalog.hideExplicitFor(userId);
    const rows = await this.prisma.trackLike.findMany({
      where: { userId, track: visibleTrack(hide), ...this.keyset(q.cursor, 'trackId') },
      orderBy: [{ createdAt: 'desc' }, { trackId: 'desc' }],
      take: q.limit + 1,
      include: { track: { include: TRACK_INCLUDE } },
    });
    const page = pageOf(rows, q.limit, (r) => ({ t: r.createdAt, id: r.trackId }));
    const liked = new Set(page.rows.map((r) => r.trackId));
    return {
      items: page.rows.map((r) => this.catalog.toTrack(r.track, liked)),
      nextCursor: page.nextCursor,
    };
  }

  async containsTracks(userId: string, ids: string[]): Promise<Record<string, boolean>> {
    const rows = await this.prisma.trackLike.findMany({
      where: { userId, trackId: { in: ids } },
      select: { trackId: true },
    });
    const set = new Set(rows.map((r) => r.trackId));
    return Object.fromEntries(ids.map((id) => [id, set.has(id)]));
  }

  // ---------- Albomlar (saqlangan albomlar = album_likes) ----------
  async likeAlbum(userId: string, albumId: string, like: boolean): Promise<ToggleResult> {
    if (like) {
      const exists = await this.prisma.album.findFirst({
        where: { id: albumId, ...visibleAlbum(false) },
        select: { id: true },
      });
      if (!exists) throw Errors.notFound('Albom topilmadi');
    }
    const count = await this.toggle('album', userId, albumId, like);
    return { active: like, count };
  }

  async savedAlbums(userId: string, q: ListQuery) {
    const hide = await this.catalog.hideExplicitFor(userId);
    const rows = await this.prisma.albumLike.findMany({
      where: {
        userId,
        album: visibleAlbum(hide),
        ...(this.keyset(q.cursor, 'albumId') as Prisma.AlbumLikeWhereInput),
      },
      orderBy: [{ createdAt: 'desc' }, { albumId: 'desc' }],
      take: q.limit + 1,
      include: { album: { include: ALBUM_INCLUDE } },
    });
    const page = pageOf(rows, q.limit, (r) => ({ t: r.createdAt, id: r.albumId }));
    return {
      items: page.rows.map((r) => this.catalog.toAlbum(r.album)),
      nextCursor: page.nextCursor,
    };
  }

  // ---------- Artistlar ----------
  async followArtist(userId: string, artistId: string, follow: boolean): Promise<ToggleResult> {
    if (follow) {
      const exists = await this.prisma.artist.findFirst({
        where: { id: artistId, deletedAt: null, status: 'active' },
        select: { id: true },
      });
      if (!exists) throw Errors.notFound('Artist topilmadi');
    }
    const count = await this.toggle('artist', userId, artistId, follow);
    return { active: follow, count };
  }

  async followedArtists(userId: string, q: ListQuery) {
    const rows = await this.prisma.artistFollow.findMany({
      where: {
        userId,
        artist: { deletedAt: null, status: 'active' },
        ...(this.keyset(q.cursor, 'artistId') as Prisma.ArtistFollowWhereInput),
      },
      orderBy: [{ createdAt: 'desc' }, { artistId: 'desc' }],
      take: q.limit + 1,
      include: { artist: { select: ARTIST_SELECT } },
    });
    const page = pageOf(rows, q.limit, (r) => ({ t: r.createdAt, id: r.artistId }));
    return {
      items: page.rows.map((r) => this.catalog.toArtist(r.artist)),
      nextCursor: page.nextCursor,
    };
  }

  async containsArtists(userId: string, ids: string[]): Promise<Record<string, boolean>> {
    const rows = await this.prisma.artistFollow.findMany({
      where: { userId, artistId: { in: ids } },
      select: { artistId: true },
    });
    const set = new Set(rows.map((r) => r.artistId));
    return Object.fromEntries(ids.map((id) => [id, set.has(id)]));
  }

  // ---------- Pleylistlar (obuna = playlist_likes) ----------
  /** Faqat boshqalarning ommaviy (yoki havolasi bor unlisted) pleylistlariga obuna bo'lish mumkin. */
  async followPlaylist(userId: string, playlistId: string, follow: boolean): Promise<ToggleResult> {
    if (follow) {
      const p = await this.prisma.playlist.findFirst({
        where: {
          id: playlistId,
          deletedAt: null,
          OR: [
            { visibility: { in: ['public', 'unlisted'] }, kind: 'user' },
            {
              kind: 'editorial',
              editorialStatus: 'published',
              OR: [{ publishAt: null }, { publishAt: { lte: now() } }],
            },
            { kind: 'system', ownerUserId: userId },
          ],
        },
        select: { id: true, ownerUserId: true, kind: true },
      });
      if (!p) throw Errors.notFound('Pleylist topilmadi');
      if (p.kind === 'user' && p.ownerUserId === userId)
        throw Errors.badRequest('PLAYLIST_OWN', "O'z pleylistingizga obuna bo'lib bo'lmaydi");
    }
    const count = await this.toggle('playlist', userId, playlistId, follow);
    return { active: follow, count };
  }

  async counts(userId: string): Promise<LibrarySummary['counts']> {
    const [likedTracks, savedAlbums, followedArtists, followedPlaylists, playlists, downloads] =
      await Promise.all([
        this.prisma.trackLike.count({ where: { userId, track: visibleTrack(false) } }),
        this.prisma.albumLike.count({ where: { userId, album: visibleAlbum(false) } }),
        this.prisma.artistFollow.count({ where: { userId, artist: { deletedAt: null } } }),
        this.prisma.playlistLike.count({ where: { userId, playlist: { deletedAt: null } } }),
        this.prisma.playlist.count({
          where: { ownerUserId: userId, deletedAt: null, kind: 'user' },
        }),
        this.prisma.download.count({ where: { userId, status: 'active' } }),
      ]);
    return { likedTracks, savedAlbums, followedArtists, followedPlaylists, playlists, downloads };
  }
}
