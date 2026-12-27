import { Injectable, Logger } from '@nestjs/common';
import { DISCOVERY_CACHE_TAGS, type SearchEntity } from '@zornavo/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { SearchIndexProducer } from '../../search/search-index.producer';
import { DiscoveryCacheService } from './discovery-cache.service';

export interface CatalogChange {
  tracks?: readonly string[];
  albums?: readonly string[];
  artists?: readonly string[];
  /** Muharrir (tahririy) pleylistlar — `/playlists/:id` sahifasi va to'plamlar ro'yxati. */
  playlists?: readonly string[];
  /** Klip/videolar (W34): qidiruv indeksi; ko'rinish o'zgarsa bosh sahifa ("Kliplar" bo'limi). */
  videos?: readonly string[];
}

export interface CatalogChangeOptions {
  /**
   * Ko'rinish o'zgardimi (takedown, tiklash, e'lon, go-live, o'chirish, birlashtirish)? Shunda bosh sahifa va
   * chartlar ham yangilanadi (ular kontent ro'yxatini o'z ichiga oladi). Oddiy metama'lumot tahririda — faqat
   * obyekt teglari va qidiruv.
   */
  visibility?: boolean;
  /**
   * Qidiruv indeksiga nima qilinadi: `upsert` (standart), `delete` yoki `none` (chaqiruvchi o'zi qo'ygan).
   */
  index?: 'upsert' | 'delete' | 'none';
}

/** Artistning treklari shundan ko'p bo'lsa, har birini alohida bekor qilish o'rniga butun `catalog` tegi. */
const MAX_EXPANDED = 2000;

/** O'zgarish grafigi: so'ralgan obyektlar va ularning bog'liqlari. */
interface Expanded {
  tracks: Set<string>;
  extraTracks: Set<string>;
  albums: Set<string>;
  extraAlbums: Set<string>;
  artists: Set<string>;
  extraArtists: Set<string>;
  /** Albom → uning treklari (qidiruv indeksida albom bilan birga yangilanadi/o'chiriladi). */
  albumTracks: Set<string>;
  /** Kengaytirish chegarasidan oshdi — butun `catalog` tegi. */
  overflow: boolean;
}

/**
 * Katalog o'zgarganda kesh + qidiruv indeksi — YAGONA nuqta (admin tahriri, moderatsiya, takedown/tiklash,
 * studio, reliz go-live). Butun katalogni tozalash o'rniga obyekt teglari bekor qilinadi va bog'liqlar bo'yicha
 * kengaytiriladi:
 *  - trek → `track:<id>`, `lyrics:<id>`, u kirgan albomlar (`album:`), uning artistlari (`artist:`);
 *  - albom → `album:<id>`, uning treklari (trek sahifasida albom nomi/muqovasi bor), albom va trek artistlari;
 *  - artist → `artist:<id>`, uning treklari va albomlari (kartochkalarda artist nomi).
 * Qo'shimcha: `search` (qidiruv natijalari keshi) har doim. Ko'rinish o'zgarsa (takedown, tiklash, e'lon,
 * o'chirish; `index: 'delete'` doim ko'rinish o'zgarishi) — `home`, `charts` va obyekt bo'yicha:
 *  - ta'sirlangan trek/albomlarning janrlari va ularning ota janrlari → `genre:<id>` (janr sahifasi ichki janrlarni ham ko'rsatadi);
 *  - treklarning kayfiyatlari → `mood:<id>`;
 *  - treklar kirgan tahririy/tizim to'plamlari → `playlist:<id>` (to'plam sahifasi);
 *  - tahririy pleylistning o'zi o'zgarsa — uning janri/kayfiyati sahifalari ham.
 * Qidiruv: albom o'chirilsa (takedown) uning endi ko'rinmaydigan treklari ham indeksdan o'chiriladi, hali
 * boshqa jonli albomda turgan treklari esa yangilanadi; albom tiklansa/e'lon qilinsa — treklari ham qayta indekslanadi.
 */
@Injectable()
export class CatalogInvalidationService {
  private readonly logger = new Logger(CatalogInvalidationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: DiscoveryCacheService,
    private readonly search: SearchIndexProducer,
  ) {}

  async changed(change: CatalogChange, opts: CatalogChangeOptions = {}): Promise<void> {
    const op = opts.index ?? 'upsert';
    const visibility = opts.visibility ?? op === 'delete';
    let expanded: Expanded | null = null;
    try {
      expanded = await this.expand(change);
      const tags = await this.tagsFromExpanded(change, expanded, { ...opts, visibility });
      if (tags.length) await this.cache.invalidate(tags);
    } catch (err) {
      // Kesh TTL bilan baribir eskiradi (30-60 s) — asosiy amal to'xtamasin.
      this.logger.error({ err }, "Katalog keshini bekor qilib bo'lmadi");
      await this.cache.invalidate([DISCOVERY_CACHE_TAGS.catalog]).catch(() => undefined);
    }
    if (op === 'none') return;
    const entities: [SearchEntity, readonly string[] | undefined][] = [
      ['track', change.tracks],
      ['album', change.albums],
      ['artist', change.artists],
      ['playlist', change.playlists],
      ['video', change.videos],
    ];
    for (const [entity, ids] of entities) {
      if (!ids?.length) continue;
      if (op === 'delete') await this.search.removed(entity, [...ids]);
      else await this.search.changed(entity, [...ids]);
    }
    if (change.albums?.length && (op === 'delete' || visibility))
      await this.syncAlbumTracks(change, expanded, op);
  }

  /**
   * Albom darajasidagi ko'rinish o'zgarishi: treklar qidiruv indeksida albom bilan bir xil holatda bo'lishi kerak
   * (avval albom takedown'idan keyin uning treklari Meilisearch'da qolib ketardi).
   */
  private async syncAlbumTracks(
    change: CatalogChange,
    expanded: Expanded | null,
    op: 'upsert' | 'delete',
  ): Promise<void> {
    try {
      const explicit = new Set(change.tracks ?? []);
      const ids = [
        ...(expanded?.albumTracks ?? (await this.albumTrackIds([...(change.albums ?? [])]))),
      ].filter((id) => !explicit.has(id));
      if (!ids.length) return;
      if (op === 'upsert') {
        await this.search.changed('track', ids);
        return;
      }
      // Trek boshqa jonli albomda ham bo'lsa (kompilyatsiya) — o'chirilmaydi, faqat yangilanadi.
      const live = await this.prisma.track.findMany({
        where: { id: { in: ids }, status: 'published', deletedAt: null },
        select: { id: true },
      });
      const liveIds = new Set(live.map((t) => t.id));
      const hidden = ids.filter((id) => !liveIds.has(id));
      if (hidden.length) await this.search.removed('track', hidden);
      if (liveIds.size) await this.search.changed('track', [...liveIds]);
    } catch (err) {
      this.logger.error(
        { err, albums: change.albums?.slice(0, 10) },
        "Albom treklarini qidiruv indeksida yangilab bo'lmadi",
      );
    }
  }

  private async albumTrackIds(albumIds: string[]): Promise<Set<string>> {
    if (!albumIds.length) return new Set();
    const rows = await this.prisma.releaseTrack.findMany({
      where: { albumId: { in: albumIds } },
      select: { trackId: true },
    });
    return new Set(rows.map((r) => r.trackId));
  }

  /** Bekor qilinadigan teglar (bog'liqlar bilan). Testlar uchun ochiq. */
  async tagsFor(change: CatalogChange, opts: CatalogChangeOptions = {}): Promise<string[]> {
    const visibility = opts.visibility ?? opts.index === 'delete';
    return this.tagsFromExpanded(change, await this.expand(change), { ...opts, visibility });
  }

  private async expand(change: CatalogChange): Promise<Expanded> {
    const tracks = new Set(change.tracks ?? []);
    const albums = new Set(change.albums ?? []);
    const artists = new Set(change.artists ?? []);
    const extraTracks = new Set<string>();
    const extraAlbums = new Set<string>();
    const extraArtists = new Set<string>();
    let overflow = false;
    const [trackLinks, trackArtists, albumLinks, albumArtists] = await Promise.all([
      tracks.size
        ? this.prisma.releaseTrack.findMany({
            where: { trackId: { in: [...tracks] } },
            select: { albumId: true },
          })
        : [],
      tracks.size
        ? this.prisma.trackArtist.findMany({
            where: { trackId: { in: [...tracks] } },
            select: { artistId: true },
          })
        : [],
      albums.size
        ? this.prisma.releaseTrack.findMany({
            where: { albumId: { in: [...albums] } },
            select: { trackId: true },
          })
        : [],
      albums.size
        ? this.prisma.albumArtist.findMany({
            where: { albumId: { in: [...albums] } },
            select: { artistId: true },
          })
        : [],
    ]);
    for (const r of trackLinks) extraAlbums.add(r.albumId);
    for (const r of trackArtists) extraArtists.add(r.artistId);
    for (const r of albumLinks) extraTracks.add(r.trackId);
    for (const r of albumArtists) extraArtists.add(r.artistId);
    const albumTracks = new Set(albumLinks.map((r) => r.trackId));
    if (albumLinks.length) {
      const feat = await this.prisma.trackArtist.findMany({
        where: { trackId: { in: albumLinks.map((r) => r.trackId) } },
        select: { artistId: true },
      });
      for (const r of feat) extraArtists.add(r.artistId);
    }
    if (artists.size) {
      const [ta, aa] = await Promise.all([
        this.prisma.trackArtist.findMany({
          where: { artistId: { in: [...artists] } },
          select: { trackId: true },
          take: MAX_EXPANDED + 1,
        }),
        this.prisma.albumArtist.findMany({
          where: { artistId: { in: [...artists] } },
          select: { albumId: true },
          take: MAX_EXPANDED + 1,
        }),
      ]);
      if (ta.length > MAX_EXPANDED || aa.length > MAX_EXPANDED) {
        overflow = true;
      } else {
        for (const r of ta) extraTracks.add(r.trackId);
        for (const r of aa) extraAlbums.add(r.albumId);
      }
    }
    return {
      tracks,
      extraTracks,
      albums,
      extraAlbums,
      artists,
      extraArtists,
      albumTracks,
      overflow,
    };
  }

  private async tagsFromExpanded(
    change: CatalogChange,
    x: Expanded,
    opts: CatalogChangeOptions & { visibility: boolean },
  ): Promise<string[]> {
    const T = DISCOVERY_CACHE_TAGS;
    const tags = new Set<string>([T.search]);
    if (opts.visibility) {
      tags.add(T.home);
      tags.add(T.charts);
    }
    for (const id of change.playlists ?? []) tags.add(T.playlist(id));
    if (change.playlists?.length) tags.add(T.collections);
    if (x.overflow) tags.add(T.catalog);

    const allTracks = new Set([...x.tracks, ...x.extraTracks]);
    const allAlbums = new Set([...x.albums, ...x.extraAlbums]);
    for (const id of allTracks) tags.add(T.track(id));
    for (const id of x.tracks) tags.add(T.lyrics(id));
    for (const id of allAlbums) tags.add(T.album(id));
    for (const id of new Set([...x.artists, ...x.extraArtists])) tags.add(T.artist(id));

    if (opts.visibility)
      for (const t of await this.listingTags(allTracks, allAlbums, change.playlists ?? []))
        tags.add(t);
    return [...tags];
  }

  /**
   * Ko'rinish o'zgarishida ro'yxat sahifalari: janr/kayfiyat sahifalari va tahririy to'plamlar (obyekt bo'yicha).
   * Juda ko'p bo'lsa — keng teglar (`genres`, `collections`).
   */
  private async listingTags(
    tracks: Set<string>,
    albums: Set<string>,
    playlists: readonly string[],
  ): Promise<string[]> {
    const T = DISCOVERY_CACHE_TAGS;
    const out = new Set<string>();
    if (tracks.size > MAX_EXPANDED || albums.size > MAX_EXPANDED) return [T.genres, T.collections];
    const trackIds = [...tracks];
    const [trackRows, albumRows, moodRows, inCollections, playlistRows] = await Promise.all([
      trackIds.length
        ? this.prisma.track.findMany({ where: { id: { in: trackIds } }, select: { genreId: true } })
        : [],
      albums.size
        ? this.prisma.album.findMany({
            where: { id: { in: [...albums] } },
            select: { genreId: true },
          })
        : [],
      trackIds.length
        ? this.prisma.trackMood.findMany({
            where: { trackId: { in: trackIds } },
            select: { moodId: true },
            distinct: ['moodId'],
          })
        : [],
      trackIds.length
        ? this.prisma.playlistTrack.findMany({
            where: {
              trackId: { in: trackIds },
              playlist: { kind: { in: ['editorial', 'system'] }, ownerUserId: null },
            },
            select: { playlistId: true },
            distinct: ['playlistId'],
            take: MAX_EXPANDED + 1,
          })
        : [],
      playlists.length
        ? this.prisma.playlist.findMany({
            where: { id: { in: [...playlists] } },
            select: { genreId: true, moodId: true },
          })
        : [],
    ]);
    const genreIds = new Set<string>();
    for (const r of [...trackRows, ...albumRows, ...playlistRows])
      if (r.genreId) genreIds.add(r.genreId);
    if (genreIds.size) {
      // Janr sahifasi ichki janrlar kontentini ham ko'rsatadi — ota janr ham bekor qilinadi.
      const parents = await this.prisma.genre.findMany({
        where: { id: { in: [...genreIds] }, parentId: { not: null } },
        select: { parentId: true },
      });
      for (const p of parents) if (p.parentId) genreIds.add(p.parentId);
    }
    for (const id of genreIds) out.add(T.genre(id));
    for (const r of moodRows) out.add(T.mood(r.moodId));
    for (const r of playlistRows) if (r.moodId) out.add(T.mood(r.moodId));
    // To'plamlar ro'yxati (`collections`) treklarni ko'rsatmaydi — faqat to'plam sahifalari (`playlist:<id>`) bekor qilinadi.
    if (inCollections.length > MAX_EXPANDED) out.add(T.collections);
    else for (const r of inCollections) out.add(T.playlist(r.playlistId));
    return [...out];
  }
}
