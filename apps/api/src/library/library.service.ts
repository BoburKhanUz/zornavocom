import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { LibrarySummary, ListQuery, ToggleResult } from '@zornavo/shared';
import { ALBUM_INCLUDE, ARTIST_SELECT, CatalogService, TRACK_INCLUDE, visibleAlbum, visibleTrack } from '../catalog/catalog.service';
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

  // ---------- Treklar ----------
  async likeTrack(userId: string, trackId: string, like: boolean): Promise<ToggleResult> {
    if (like) {
      const exists = await this.prisma.track.findFirst({ where: { id: trackId, ...visibleTrack(false) }, select: { id: true } });
      if (!exists) throw Errors.notFound('Trek topilmadi');
    }
    const count = await this.prisma.$transaction(async (tx) => {
      const n = like
        ? (await tx.trackLike.createMany({ data: [{ userId, trackId }], skipDuplicates: true })).count
        : (await tx.trackLike.deleteMany({ where: { userId, trackId } })).count;
      if (n === 0) return (await tx.track.findUnique({ where: { id: trackId }, select: { likeCount: true } }))?.likeCount ?? 0;
      const t = await tx.track.update({ where: { id: trackId }, data: { likeCount: { increment: like ? n : -n } }, select: { likeCount: true } });
      return Math.max(0, t.likeCount);
    });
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
    return { items: page.rows.map((r) => this.catalog.toTrack(r.track, liked)), nextCursor: page.nextCursor };
  }

  async containsTracks(userId: string, ids: string[]): Promise<Record<string, boolean>> {
    const rows = await this.prisma.trackLike.findMany({ where: { userId, trackId: { in: ids } }, select: { trackId: true } });
    const set = new Set(rows.map((r) => r.trackId));
    return Object.fromEntries(ids.map((id) => [id, set.has(id)]));
  }

  // ---------- Albomlar (saqlangan albomlar = album_likes) ----------
  async likeAlbum(userId: string, albumId: string, like: boolean): Promise<ToggleResult> {
    if (like) {
      const exists = await this.prisma.album.findFirst({ where: { id: albumId, ...visibleAlbum(false) }, select: { id: true } });
      if (!exists) throw Errors.notFound('Albom topilmadi');
    }
    const count = await this.prisma.$transaction(async (tx) => {
      const n = like
        ? (await tx.albumLike.createMany({ data: [{ userId, albumId }], skipDuplicates: true })).count
        : (await tx.albumLike.deleteMany({ where: { userId, albumId } })).count;
      if (n === 0) return (await tx.album.findUnique({ where: { id: albumId }, select: { likeCount: true } }))?.likeCount ?? 0;
      const a = await tx.album.update({ where: { id: albumId }, data: { likeCount: { increment: like ? n : -n } }, select: { likeCount: true } });
      return Math.max(0, a.likeCount);
    });
    return { active: like, count };
  }

  async savedAlbums(userId: string, q: ListQuery) {
    const hide = await this.catalog.hideExplicitFor(userId);
    const rows = await this.prisma.albumLike.findMany({
      where: { userId, album: visibleAlbum(hide), ...(this.keyset(q.cursor, 'albumId') as Prisma.AlbumLikeWhereInput) },
      orderBy: [{ createdAt: 'desc' }, { albumId: 'desc' }],
      take: q.limit + 1,
      include: { album: { include: ALBUM_INCLUDE } },
    });
    const page = pageOf(rows, q.limit, (r) => ({ t: r.createdAt, id: r.albumId }));
    return { items: page.rows.map((r) => this.catalog.toAlbum(r.album)), nextCursor: page.nextCursor };
  }

  // ---------- Artistlar ----------
  async followArtist(userId: string, artistId: string, follow: boolean): Promise<ToggleResult> {
    if (follow) {
      const exists = await this.prisma.artist.findFirst({ where: { id: artistId, deletedAt: null, status: 'active' }, select: { id: true } });
      if (!exists) throw Errors.notFound('Artist topilmadi');
    }
    const count = await this.prisma.$transaction(async (tx) => {
      const n = follow
        ? (await tx.artistFollow.createMany({ data: [{ userId, artistId }], skipDuplicates: true })).count
        : (await tx.artistFollow.deleteMany({ where: { userId, artistId } })).count;
      if (n === 0) return (await tx.artist.findUnique({ where: { id: artistId }, select: { followerCount: true } }))?.followerCount ?? 0;
      const a = await tx.artist.update({ where: { id: artistId }, data: { followerCount: { increment: follow ? n : -n } }, select: { followerCount: true } });
      return Math.max(0, a.followerCount);
    });
    return { active: follow, count };
  }

  async followedArtists(userId: string, q: ListQuery) {
    const rows = await this.prisma.artistFollow.findMany({
      where: { userId, artist: { deletedAt: null, status: 'active' }, ...(this.keyset(q.cursor, 'artistId') as Prisma.ArtistFollowWhereInput) },
      orderBy: [{ createdAt: 'desc' }, { artistId: 'desc' }],
      take: q.limit + 1,
      include: { artist: { select: ARTIST_SELECT } },
    });
    const page = pageOf(rows, q.limit, (r) => ({ t: r.createdAt, id: r.artistId }));
    return { items: page.rows.map((r) => this.catalog.toArtist(r.artist)), nextCursor: page.nextCursor };
  }

  async containsArtists(userId: string, ids: string[]): Promise<Record<string, boolean>> {
    const rows = await this.prisma.artistFollow.findMany({ where: { userId, artistId: { in: ids } }, select: { artistId: true } });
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
            { kind: 'editorial', editorialStatus: 'published', OR: [{ publishAt: null }, { publishAt: { lte: now() } }] },
            { kind: 'system', ownerUserId: userId },
          ],
        },
        select: { id: true, ownerUserId: true, kind: true },
      });
      if (!p) throw Errors.notFound('Pleylist topilmadi');
      if (p.kind === 'user' && p.ownerUserId === userId) throw Errors.badRequest('PLAYLIST_OWN', 'O\'z pleylistingizga obuna bo\'lib bo\'lmaydi');
    }
    const count = await this.prisma.$transaction(async (tx) => {
      const n = follow
        ? (await tx.playlistLike.createMany({ data: [{ userId, playlistId }], skipDuplicates: true })).count
        : (await tx.playlistLike.deleteMany({ where: { userId, playlistId } })).count;
      if (n === 0) return (await tx.playlist.findUnique({ where: { id: playlistId }, select: { likeCount: true } }))?.likeCount ?? 0;
      const p = await tx.playlist.update({ where: { id: playlistId }, data: { likeCount: { increment: follow ? n : -n } }, select: { likeCount: true } });
      return Math.max(0, p.likeCount);
    });
    return { active: follow, count };
  }

  async counts(userId: string): Promise<LibrarySummary['counts']> {
    const [likedTracks, savedAlbums, followedArtists, followedPlaylists, playlists, downloads] = await Promise.all([
      this.prisma.trackLike.count({ where: { userId, track: visibleTrack(false) } }),
      this.prisma.albumLike.count({ where: { userId, album: visibleAlbum(false) } }),
      this.prisma.artistFollow.count({ where: { userId, artist: { deletedAt: null } } }),
      this.prisma.playlistLike.count({ where: { userId, playlist: { deletedAt: null } } }),
      this.prisma.playlist.count({ where: { ownerUserId: userId, deletedAt: null, kind: 'user' } }),
      this.prisma.download.count({ where: { userId, status: 'active' } }),
    ]);
    return { likedTracks, savedAlbums, followedArtists, followedPlaylists, playlists, downloads };
  }
}
