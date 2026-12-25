import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma, type PlaylistVisibility } from '@prisma/client';
import {
  DISCOVERY_CACHE_TAGS,
  type AddPlaylistTracks,
  type AddPlaylistTracksResult,
  type CreatePlaylist,
  type ListQuery,
  type PlaylistDetail,
  type PlaylistSummary,
  type UpdatePlaylist,
} from '@zornavo/shared';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { CatalogService, TRACK_INCLUDE, visibleTrack } from '../catalog/catalog.service';
import { AppException, Errors } from '../common/errors/app-exception';
import { publicMediaUrl } from '../common/http/media-url';
import { AppConfig } from '../config/app-config.service';
import { DiscoveryCacheService } from '../discovery/common/discovery-cache.service';
import { decodeCursor, pageOf } from '../library/cursor';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { evenRanks, needsRebalance, ranksBetween } from './lexorank';

const PLAYLIST_INCLUDE = {
  owner: { select: { id: true, displayName: true } },
  cover: { select: { storageKey: true } },
} satisfies Prisma.PlaylistInclude;
type PlaylistRow = Prisma.PlaylistGetPayload<{ include: typeof PLAYLIST_INCLUDE }>;

type Tx = Prisma.TransactionClient;
type Access = 'view' | 'edit';

/** Boshqalar ko'radigan pleylist sahifasi keshi (s): egasining tahriri boshqalarga ko'pi bilan shuncha kechikadi. */
const PLAYLIST_PAGE_TTL_SEC = 30;

const newShareToken = () => randomBytes(16).toString('base64url'); // 22 belgi
const safeEq = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

function visibilityOf(input: {
  visibility?: PlaylistVisibility;
  isPublic?: boolean;
}): PlaylistVisibility | undefined {
  if (input.visibility) return input.visibility;
  if (input.isPublic !== undefined) return input.isPublic ? 'public' : 'private';
  return undefined;
}

/**
 * Pleylistlar. Tartib — lexorank (`playlist_tracks.rank`), qayta tartiblash/qo'shish bitta tranzaksiyada
 * pleylist qatorini `FOR UPDATE` bilan bloklab bajariladi: parallel so'rovlar rank yoki hisoblagichni buzmaydi.
 * `track_count`/`duration_sec` har o'zgarishda bazadan qayta hisoblanadi.
 *
 * Ko'rish: egasi; public — hamma; unlisted/private — egasi yoki `shareToken` bilan; tahririy — e'lon qilingan bo'lsa;
 * tizim pleylisti (haftalik tavsiya va h.k.) — faqat egasiga, faqat o'qish. Tahrir — faqat egasi va faqat `kind=user`.
 * Ruxsat bo'lmasa 404 (mavjudlik oshkor qilinmaydi).
 */
@Injectable()
export class PlaylistsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: CatalogService,
    private readonly settings: SettingsService,
    private readonly config: AppConfig,
    private readonly cache: DiscoveryCacheService,
  ) {}

  private url(key: string | null | undefined) {
    return publicMediaUrl(this.config.get('CDN_PUBLIC_URL'), key);
  }

  toSummary(p: PlaylistRow, viewerId: string | undefined, followed: boolean): PlaylistSummary {
    const isOwner = Boolean(viewerId && p.ownerUserId === viewerId);
    return {
      id: p.id,
      title: p.title,
      description: p.description,
      coverUrl: this.url(p.cover?.storageKey),
      coverColor: p.coverColor,
      owner: p.owner ? { id: p.owner.id, displayName: p.owner.displayName } : null,
      kind: p.kind,
      visibility: p.visibility,
      isPublic: p.visibility === 'public',
      editorial: p.kind === 'editorial',
      trackCount: p.trackCount,
      durationSec: p.durationSec,
      likeCount: p.likeCount,
      shareToken: isOwner && p.kind === 'user' ? p.shareToken : null,
      isOwner,
      followed,
      updatedAt: p.updatedAt.toISOString(),
    };
  }

  private async followedSet(viewerId: string | undefined, ids: string[]): Promise<Set<string>> {
    if (!viewerId || !ids.length) return new Set();
    const rows = await this.prisma.playlistLike.findMany({
      where: { userId: viewerId, playlistId: { in: ids } },
      select: { playlistId: true },
    });
    return new Set(rows.map((r) => r.playlistId));
  }

  /** Ko'rish/tahrir huquqini tekshiradi; yo'q bo'lsa 404. */
  private async load(
    id: string,
    viewerId: string | undefined,
    access: Access,
    token?: string,
  ): Promise<PlaylistRow> {
    const p = await this.prisma.playlist.findFirst({
      where: { id, deletedAt: null },
      include: PLAYLIST_INCLUDE,
    });
    if (!p) throw Errors.notFound('Pleylist topilmadi');
    const isOwner = Boolean(viewerId && p.ownerUserId === viewerId);
    if (access === 'edit') {
      if (!isOwner || p.kind !== 'user') throw Errors.notFound('Pleylist topilmadi');
      return p;
    }
    if (isOwner) return p;
    if (p.kind === 'editorial') {
      const live =
        p.editorialStatus === 'published' &&
        (!p.publishAt || p.publishAt <= new Date()) &&
        (!p.unpublishAt || p.unpublishAt > new Date());
      if (live) return p;
      throw Errors.notFound('Pleylist topilmadi');
    }
    if (p.kind === 'system') throw Errors.notFound('Pleylist topilmadi');
    if (p.visibility === 'public') return p;
    if (token && safeEq(token, p.shareToken)) return p;
    throw Errors.notFound('Pleylist topilmadi');
  }

  /** Pleylist qatorini bloklaydi (tranzaksiya ichida). */
  private async lock(tx: Tx, id: string): Promise<void> {
    await tx.$queryRaw`SELECT id FROM playlists WHERE id = ${id}::uuid FOR UPDATE`;
  }

  /** track_count va duration_sec ni bazadan qayta hisoblaydi. */
  private async recount(tx: Tx, id: string): Promise<number> {
    const [row] = await tx.$queryRaw<{ n: bigint; ms: bigint | null }[]>`
      SELECT count(*)::bigint AS n, coalesce(sum(t.duration_ms), 0)::bigint AS ms
      FROM playlist_tracks pt JOIN tracks t ON t.id = pt.track_id WHERE pt.playlist_id = ${id}::uuid`;
    const n = Number(row?.n ?? 0);
    await tx.playlist.update({
      where: { id },
      data: { trackCount: n, durationSec: Math.round(Number(row?.ms ?? 0) / 1000) },
    });
    return n;
  }

  private async orderedItems(tx: Tx, id: string) {
    return tx.playlistTrack.findMany({
      where: { playlistId: id },
      orderBy: { rank: 'asc' },
      select: { id: true, rank: true, trackId: true },
    });
  }

  /** Barcha elementlarga teng taqsimlangan rank (ikki bosqich: unikal indeks to'qnashmasligi uchun). */
  private async rebalance(tx: Tx, id: string, orderedIds: string[]): Promise<void> {
    if (!orderedIds.length) return;
    const ranks = evenRanks(orderedIds.length);
    // Unikal indeks har qatorda darhol tekshiriladi — avval vaqtinchalik ('~' hamma kalitlardan katta), keyin yakuniy.
    await tx.$executeRaw`
      UPDATE playlist_tracks pt SET rank = '~' || v.ord
      FROM unnest(${orderedIds}::uuid[]) WITH ORDINALITY AS v(id, ord)
      WHERE pt.id = v.id AND pt.playlist_id = ${id}::uuid`;
    await tx.$executeRaw`
      UPDATE playlist_tracks pt SET rank = v.rank
      FROM unnest(${orderedIds}::uuid[], ${ranks}::text[]) AS v(id, rank)
      WHERE pt.id = v.id AND pt.playlist_id = ${id}::uuid`;
  }

  // ---------- CRUD ----------

  async create(userId: string, input: CreatePlaylist): Promise<PlaylistSummary> {
    const max = await this.settings.get('playlist_max_per_user');
    const own = await this.prisma.playlist.count({
      where: { ownerUserId: userId, kind: 'user', deletedAt: null },
    });
    if (own >= max)
      throw new AppException(
        HttpStatus.CONFLICT,
        'PLAYLIST_LIMIT',
        'Pleylistlar soni chegarasiga yetdingiz',
        { max },
      );
    const p = await this.prisma.playlist.create({
      data: {
        ownerUserId: userId,
        kind: 'user',
        title: input.title,
        description: input.description || null,
        visibility: visibilityOf(input) ?? 'private',
        shareToken: newShareToken(),
      },
      include: PLAYLIST_INCLUDE,
    });
    if (input.trackIds?.length) {
      await this.addTracks(userId, p.id, { trackIds: input.trackIds, onDuplicate: 'skip' });
      return this.summary(p.id, userId);
    }
    return this.toSummary(p, userId, false);
  }

  async summary(
    id: string,
    viewerId: string | undefined,
    token?: string,
  ): Promise<PlaylistSummary> {
    const p = await this.load(id, viewerId, 'view', token);
    const followed = await this.followedSet(viewerId, [p.id]);
    return this.toSummary(p, viewerId, followed.has(p.id));
  }

  async update(userId: string, id: string, input: UpdatePlaylist): Promise<PlaylistSummary> {
    await this.load(id, userId, 'edit');
    const visibility = visibilityOf(input);
    if (visibility && visibility !== 'private') {
      // Shikoyat bo'yicha moderator yopgan pleylistni egasi qayta ochiq qila olmaydi (admin/trust/reports).
      const row = await this.prisma.playlist.findUnique({
        where: { id },
        select: { metadata: true },
      });
      const meta = row?.metadata as { moderationHiddenAt?: string } | null;
      if (meta?.moderationHiddenAt)
        throw Errors.forbidden(
          'Pleylist moderator tomonidan yopilgan',
          'PLAYLIST_HIDDEN_BY_MODERATION',
        );
    }
    const p = await this.prisma.playlist.update({
      where: { id },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.description !== undefined ? { description: input.description || null } : {}),
        ...(input.coverColor !== undefined ? { coverColor: input.coverColor } : {}),
        ...(visibility ? { visibility } : {}),
      },
      include: PLAYLIST_INCLUDE,
    });
    return this.toSummary(p, userId, false);
  }

  async remove(userId: string, id: string): Promise<void> {
    await this.load(id, userId, 'edit');
    await this.prisma.playlist.update({ where: { id }, data: { deletedAt: new Date() } });
  }

  async rotateShareToken(userId: string, id: string): Promise<PlaylistSummary> {
    await this.load(id, userId, 'edit');
    const p = await this.prisma.playlist.update({
      where: { id },
      data: { shareToken: newShareToken() },
      include: PLAYLIST_INCLUDE,
    });
    return this.toSummary(p, userId, false);
  }

  /** Muqova: foydalanuvchining o'zi yuklagan `playlist_cover` fayli. */
  async setCover(userId: string, id: string, assetId: string | null): Promise<PlaylistSummary> {
    await this.load(id, userId, 'edit');
    if (assetId) {
      const asset = await this.prisma.mediaAsset.findFirst({
        where: {
          id: assetId,
          uploadedById: userId,
          usage: 'playlist_cover',
          deletedAt: null,
          status: { in: ['uploaded', 'processing', 'ready'] },
        },
        select: { id: true },
      });
      if (!asset)
        throw Errors.badRequest(
          'INVALID_COVER_ASSET',
          'Muqova fayli topilmadi yoki hali yuklanmagan',
        );
      await this.prisma.mediaAsset.update({
        where: { id: assetId },
        data: { ownerEntityType: 'playlist', ownerEntityId: id },
      });
    }
    const p = await this.prisma.playlist.update({
      where: { id },
      data: { coverAssetId: assetId },
      include: PLAYLIST_INCLUDE,
    });
    return this.toSummary(p, userId, false);
  }

  // ---------- Ro'yxatlar ----------

  /** Foydalanuvchining pleylistlari: o'zi yaratganlar, tizim pleylistlari va obuna bo'lganlari. */
  async mine(userId: string, q: ListQuery & { filter?: 'all' | 'owned' | 'followed' }) {
    const owned: Prisma.PlaylistWhereInput = {
      ownerUserId: userId,
      kind: { in: ['user', 'system'] },
    };
    // Obunalar avval alohida (playlist_likes PK/indeks bo'yicha) olinadi: `likes: { some }` OR ichida bo'lsa Postgres
    // barcha ommaviy pleylistlarni har biri uchun EXISTS bilan tekshirardi (100k+ qator, ~50 ms; docs/LOAD-TESTING.md).
    const followedIds =
      q.filter === 'owned'
        ? []
        : (
            await this.prisma.playlistLike.findMany({
              where: { userId },
              select: { playlistId: true },
            })
          ).map((l) => l.playlistId);
    const followed: Prisma.PlaylistWhereInput = {
      id: { in: followedIds },
      OR: [
        { kind: 'user', visibility: { in: ['public', 'unlisted'] } },
        { kind: 'editorial', editorialStatus: 'published' },
        { ownerUserId: userId },
      ],
    };
    const scope =
      q.filter === 'owned' ? owned : q.filter === 'followed' ? followed : { OR: [owned, followed] };
    const c = decodeCursor(q.cursor);
    const rows = await this.prisma.playlist.findMany({
      where: {
        AND: [
          scope,
          { deletedAt: null },
          ...(c
            ? [{ OR: [{ updatedAt: { lt: c.t } }, { updatedAt: c.t, id: { lt: c.id } }] }]
            : []),
        ],
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: q.limit + 1,
      include: PLAYLIST_INCLUDE,
    });
    const page = pageOf(rows, q.limit, (r) => ({ t: r.updatedAt, id: r.id }));
    const f = await this.followedSet(
      userId,
      page.rows.map((r) => r.id),
    );
    return {
      items: page.rows.map((r) => this.toSummary(r, userId, f.has(r.id))),
      nextCursor: page.nextCursor,
    };
  }

  /** Boshqa foydalanuvchining ommaviy pleylistlari (profil sahifasi). */
  async publicOf(ownerId: string, viewerId: string | undefined, q: ListQuery) {
    const c = decodeCursor(q.cursor);
    const rows = await this.prisma.playlist.findMany({
      where: {
        ownerUserId: ownerId,
        kind: 'user',
        visibility: 'public',
        deletedAt: null,
        owner: { deletedAt: null },
        ...(c ? { OR: [{ updatedAt: { lt: c.t } }, { updatedAt: c.t, id: { lt: c.id } }] } : {}),
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: q.limit + 1,
      include: PLAYLIST_INCLUDE,
    });
    const page = pageOf(rows, q.limit, (r) => ({ t: r.updatedAt, id: r.id }));
    const f = await this.followedSet(
      viewerId,
      page.rows.map((r) => r.id),
    );
    return {
      items: page.rows.map((r) => this.toSummary(r, viewerId, f.has(r.id))),
      nextCursor: page.nextCursor,
    };
  }

  /** Pleylist va treklari (sahifalab: cursor = tartib raqami). */
  /** Elementlar o'zgargach — boshqalar ko'radigan sahifa keshi darhol eskiradi. */
  private async itemsChanged<T>(id: string, work: Promise<T>): Promise<T> {
    const r = await work;
    await this.cache.invalidate([DISCOVERY_CACHE_TAGS.playlist(id)]);
    return r;
  }

  async detail(
    id: string,
    viewerId: string | undefined,
    q: { cursor?: string; limit: number; token?: string },
  ): Promise<PlaylistDetail> {
    const p = await this.load(id, viewerId, 'view', q.token);
    const offset = q.cursor ? Number.parseInt(q.cursor, 10) : 0;
    if (!Number.isInteger(offset) || offset < 0)
      throw Errors.badRequest('INVALID_CURSOR', "Kursor noto'g'ri");
    const isOwner = p.ownerUserId === viewerId;
    const hide = await this.catalog.hideExplicitFor(viewerId);
    // Egasi har doim yangi holatni ko'radi; boshqalar uchun sahifa (liked belgisisiz) PLAYLIST_PAGE_TTL_SEC keshlanadi —
    // tahririy pleylistlar eng ko'p ochiladigan sahifalardan (50 trek = 6 ta so'rov + og'ir serializatsiya).
    const loadPage = () => this.pageItems(p.id, offset, q.limit, hide, isOwner);
    const [page, followed] = await Promise.all([
      isOwner
        ? loadPage()
        : this.cache.wrap(
            `pl:page:${p.id}:${offset}:${q.limit}:${hide ? 1 : 0}`,
            [DISCOVERY_CACHE_TAGS.catalog, DISCOVERY_CACHE_TAGS.playlist(p.id)],
            PLAYLIST_PAGE_TTL_SEC,
            loadPage,
          ),
      this.followedSet(viewerId, [p.id]),
    ]);
    const liked = await this.catalog.likedSet(
      viewerId,
      page.items.map((x) => x.track.id),
    );
    const items = liked
      ? page.items.map((x) => ({ ...x, track: { ...x.track, liked: liked.has(x.track.id) } }))
      : page.items;
    return {
      ...this.toSummary(p, viewerId, followed.has(p.id)),
      items,
      tracks: items.filter((x) => !x.unavailable).map((x) => x.track),
      totalDurationSec: p.durationSec,
      nextCursor: page.more ? String(offset + q.limit) : null,
    };
  }

  private async pageItems(
    playlistId: string,
    offset: number,
    limit: number,
    hide: boolean,
    isOwner: boolean,
  ) {
    const rows = await this.prisma.playlistTrack.findMany({
      where: { playlistId },
      orderBy: { rank: 'asc' },
      skip: offset,
      take: limit + 1,
      include: { track: { include: TRACK_INCLUDE } },
    });
    const now = new Date();
    const items = rows.slice(0, limit).map((r, i) => {
      const t = r.track;
      const visible =
        t.status === 'published' &&
        !t.deletedAt &&
        (!t.releaseAt || t.releaseAt <= now) &&
        !(hide && t.explicit);
      return {
        itemId: r.id,
        position: offset + i,
        addedAt: r.addedAt.toISOString(),
        track: this.catalog.toTrack(t),
        unavailable: !visible,
      };
    });
    // Egasi bo'lmaganlarga yashirilgan treklar ko'rsatilmaydi.
    return {
      items: isOwner ? items : items.filter((x) => !x.unavailable),
      more: rows.length > limit,
    };
  }

  async byShareToken(
    token: string,
    viewerId: string | undefined,
    q: { cursor?: string; limit: number },
  ): Promise<PlaylistDetail> {
    if (!/^[A-Za-z0-9_-]{16,32}$/.test(token)) throw Errors.notFound('Pleylist topilmadi');
    const p = await this.prisma.playlist.findFirst({
      where: { shareToken: token, deletedAt: null, kind: 'user' },
      select: { id: true },
    });
    if (!p) throw Errors.notFound('Pleylist topilmadi');
    return this.detail(p.id, viewerId, { ...q, token });
  }

  // ---------- Treklar ----------

  async addTracks(
    userId: string,
    id: string,
    input: AddPlaylistTracks,
  ): Promise<AddPlaylistTracksResult> {
    await this.load(id, userId, 'edit');
    const requested = input.trackIds;
    const tracks = await this.prisma.track.findMany({
      where: { id: { in: requested }, ...visibleTrack(false) },
      select: { id: true },
    });
    const found = new Set(tracks.map((t) => t.id));
    const missing = [...new Set(requested.filter((t) => !found.has(t)))];
    if (missing.length)
      throw new AppException(HttpStatus.NOT_FOUND, 'TRACK_NOT_FOUND', 'Trek topilmadi', {
        trackIds: missing,
      });
    const max = await this.settings.get('playlist_max_tracks');

    return this.itemsChanged(
      id,
      this.prisma.$transaction(async (tx) => {
        await this.lock(tx, id);
        let items = await this.orderedItems(tx, id);
        const present = new Set(items.map((i) => i.trackId));
        const dupes = [...new Set(requested.filter((t) => present.has(t)))];
        if (dupes.length && input.onDuplicate === 'error') {
          throw new AppException(
            HttpStatus.CONFLICT,
            'PLAYLIST_DUPLICATE_TRACKS',
            'Trek pleylistda allaqachon bor',
            { trackIds: dupes },
          );
        }
        let toAdd = requested;
        if (input.onDuplicate === 'skip') {
          const seen = new Set(present);
          toAdd = requested.filter((t) => (seen.has(t) ? false : (seen.add(t), true)));
        }
        if (items.length + toAdd.length > max) {
          throw new AppException(
            HttpStatus.CONFLICT,
            'PLAYLIST_TRACK_LIMIT',
            'Pleylistdagi treklar soni chegarasidan oshadi',
            { max, current: items.length },
          );
        }
        if (!toAdd.length) return { added: [], skippedDuplicates: dupes, trackCount: items.length };

        const pos = Math.min(input.position ?? items.length, items.length);
        let ranks = ranksBetween(
          items[pos - 1]?.rank ?? null,
          items[pos]?.rank ?? null,
          toAdd.length,
        );
        if (needsRebalance(ranks)) {
          await this.rebalance(
            tx,
            id,
            items.map((i) => i.id),
          );
          items = await this.orderedItems(tx, id);
          ranks = ranksBetween(
            items[pos - 1]?.rank ?? null,
            items[pos]?.rank ?? null,
            toAdd.length,
          );
        }
        const added: AddPlaylistTracksResult['added'] = [];
        for (let i = 0; i < toAdd.length; i++) {
          const row = await tx.playlistTrack.create({
            data: { playlistId: id, trackId: toAdd[i], rank: ranks[i], addedByUserId: userId },
            select: { id: true },
          });
          added.push({ itemId: row.id, trackId: toAdd[i], position: pos + i });
        }
        const trackCount = await this.recount(tx, id);
        return { added, skippedDuplicates: input.onDuplicate === 'skip' ? dupes : [], trackCount };
      }),
    );
  }

  /** Trekni (barcha nusxalarini) yoki aniq elementlarni olib tashlash. */
  async removeItems(
    userId: string,
    id: string,
    by: { trackId?: string; itemIds?: string[] },
  ): Promise<{ removed: number; trackCount: number }> {
    await this.load(id, userId, 'edit');
    return this.itemsChanged(
      id,
      this.prisma.$transaction(async (tx) => {
        await this.lock(tx, id);
        const where: Prisma.PlaylistTrackWhereInput = by.trackId
          ? { playlistId: id, trackId: by.trackId }
          : { playlistId: id, id: { in: by.itemIds ?? [] } };
        const { count } = await tx.playlistTrack.deleteMany({ where });
        if (!count) throw Errors.notFound("Pleylistda bunday trek yo'q");
        return { removed: count, trackCount: await this.recount(tx, id) };
      }),
    );
  }

  /** Bitta elementni yangi o'ringa ko'chirish — faqat shu qatorning rank'i o'zgaradi. */
  async move(
    userId: string,
    id: string,
    itemId: string,
    position: number,
  ): Promise<{ itemId: string; position: number }> {
    await this.load(id, userId, 'edit');
    return this.itemsChanged(
      id,
      this.prisma.$transaction(async (tx) => {
        await this.lock(tx, id);
        const items = await this.orderedItems(tx, id);
        const from = items.findIndex((i) => i.id === itemId);
        if (from < 0) throw Errors.notFound('Element topilmadi');
        const rest = items.filter((i) => i.id !== itemId);
        const pos = Math.min(position, rest.length);
        const [rank] = ranksBetween(rest[pos - 1]?.rank ?? null, rest[pos]?.rank ?? null, 1);
        if (needsRebalance([rank])) {
          const order = rest.map((i) => i.id);
          order.splice(pos, 0, itemId);
          await this.rebalance(tx, id, order);
        } else {
          await tx.playlistTrack.update({ where: { id: itemId }, data: { rank } });
        }
        await tx.playlist.update({ where: { id }, data: { updatedAt: new Date() } });
        return { itemId, position: pos };
      }),
    );
  }

  /**
   * To'liq qayta tartiblash: yangi tartib joriy elementlarning aniq permutatsiyasi bo'lishi shart
   * (`trackIds` — faqat dublikatsiz pleylistda). Aks holda 409 `PLAYLIST_REORDER_MISMATCH` (eskirgan klient holati).
   */
  async reorder(
    userId: string,
    id: string,
    input: { itemIds?: string[]; trackIds?: string[] },
  ): Promise<{ trackCount: number }> {
    await this.load(id, userId, 'edit');
    return this.itemsChanged(
      id,
      this.prisma.$transaction(async (tx) => {
        await this.lock(tx, id);
        const items = await this.orderedItems(tx, id);
        let order: string[];
        if (input.itemIds) {
          order = input.itemIds;
        } else {
          const byTrack = new Map<string, string>();
          for (const i of items) {
            if (byTrack.has(i.trackId))
              throw Errors.badRequest(
                'PLAYLIST_HAS_DUPLICATES',
                'Pleylistda takroriy treklar bor — itemIds yuboring',
              );
            byTrack.set(i.trackId, i.id);
          }
          order = (input.trackIds ?? []).map((t) => byTrack.get(t) ?? `missing:${t}`);
        }
        const current = new Set(items.map((i) => i.id));
        if (
          order.length !== items.length ||
          new Set(order).size !== order.length ||
          order.some((x) => !current.has(x))
        ) {
          throw Errors.conflict(
            'PLAYLIST_REORDER_MISMATCH',
            'Tartib pleylistning joriy holatiga mos emas',
          );
        }
        await this.rebalance(tx, id, order);
        await tx.playlist.update({ where: { id }, data: { updatedAt: new Date() } });
        return { trackCount: items.length };
      }),
    );
  }
}
