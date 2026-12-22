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

/**
 * Katalog o'zgarganda kesh + qidiruv indeksi — YAGONA nuqta (admin tahriri, moderatsiya, takedown/tiklash,
 * studio, reliz go-live). Butun katalogni tozalash o'rniga obyekt teglari bekor qilinadi va bog'liqlar bo'yicha
 * kengaytiriladi:
 *  - trek → `track:<id>`, `lyrics:<id>`, u kirgan albomlar (`album:`), uning artistlari (`artist:`);
 *  - albom → `album:<id>`, uning treklari (trek sahifasida albom nomi/muqovasi bor), albom va trek artistlari;
 *  - artist → `artist:<id>`, uning treklari va albomlari (kartochkalarda artist nomi).
 * Qo'shimcha: `search` (qidiruv natijalari keshi) har doim; ko'rinish o'zgarsa `home` va `charts`.
 * Janr/to'plam sahifalari (5 daqiqa) va boshqalarning pleylist sahifalari (30 s) TTL bilan yangilanadi — ijro
 * (`/stream`) har doim keshsiz tekshiriladi, shuning uchun olib tashlangan trek baribir ijro etilmaydi.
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
    try {
      const tags = await this.tagsFor(change, opts);
      if (tags.length) await this.cache.invalidate(tags);
    } catch (err) {
      // Kesh TTL bilan baribir eskiradi (30-60 s) — asosiy amal to'xtamasin.
      this.logger.error({ err }, 'Katalog keshini bekor qilib bo\'lmadi');
      await this.cache.invalidate([DISCOVERY_CACHE_TAGS.catalog]).catch(() => undefined);
    }
    const op = opts.index ?? 'upsert';
    if (op === 'none') return;
    const entities: [SearchEntity, readonly string[] | undefined][] = [
      ['track', change.tracks],
      ['album', change.albums],
      ['artist', change.artists],
      ['playlist', change.playlists],
    ];
    for (const [entity, ids] of entities) {
      if (!ids?.length) continue;
      if (op === 'delete') await this.search.removed(entity, [...ids]);
      else await this.search.changed(entity, [...ids]);
    }
  }

  /** Bekor qilinadigan teglar (bog'liqlar bilan). Testlar uchun ochiq. */
  async tagsFor(change: CatalogChange, opts: CatalogChangeOptions = {}): Promise<string[]> {
    const T = DISCOVERY_CACHE_TAGS;
    const tracks = new Set(change.tracks ?? []);
    const albums = new Set(change.albums ?? []);
    const artists = new Set(change.artists ?? []);
    const tags = new Set<string>([T.search]);
    if (opts.visibility) {
      tags.add(T.home);
      tags.add(T.charts);
    }
    for (const id of change.playlists ?? []) tags.add(T.playlist(id));
    if (change.playlists?.length) tags.add(T.collections);

    const extraTracks = new Set<string>();
    const extraAlbums = new Set<string>();
    const extraArtists = new Set<string>();
    const [trackLinks, trackArtists, albumLinks, albumArtists] = await Promise.all([
      tracks.size ? this.prisma.releaseTrack.findMany({ where: { trackId: { in: [...tracks] } }, select: { albumId: true } }) : [],
      tracks.size ? this.prisma.trackArtist.findMany({ where: { trackId: { in: [...tracks] } }, select: { artistId: true } }) : [],
      albums.size ? this.prisma.releaseTrack.findMany({ where: { albumId: { in: [...albums] } }, select: { trackId: true } }) : [],
      albums.size ? this.prisma.albumArtist.findMany({ where: { albumId: { in: [...albums] } }, select: { artistId: true } }) : [],
    ]);
    for (const r of trackLinks) extraAlbums.add(r.albumId);
    for (const r of trackArtists) extraArtists.add(r.artistId);
    for (const r of albumLinks) extraTracks.add(r.trackId);
    for (const r of albumArtists) extraArtists.add(r.artistId);
    if (albumLinks.length) {
      const feat = await this.prisma.trackArtist.findMany({ where: { trackId: { in: albumLinks.map((r) => r.trackId) } }, select: { artistId: true } });
      for (const r of feat) extraArtists.add(r.artistId);
    }
    if (artists.size) {
      const [ta, aa] = await Promise.all([
        this.prisma.trackArtist.findMany({ where: { artistId: { in: [...artists] } }, select: { trackId: true }, take: MAX_EXPANDED + 1 }),
        this.prisma.albumArtist.findMany({ where: { artistId: { in: [...artists] } }, select: { albumId: true }, take: MAX_EXPANDED + 1 }),
      ]);
      if (ta.length > MAX_EXPANDED || aa.length > MAX_EXPANDED) {
        tags.add(T.catalog);
      } else {
        for (const r of ta) extraTracks.add(r.trackId);
        for (const r of aa) extraAlbums.add(r.albumId);
      }
    }
    for (const id of new Set([...tracks, ...extraTracks])) tags.add(T.track(id));
    for (const id of tracks) tags.add(T.lyrics(id));
    for (const id of new Set([...albums, ...extraAlbums])) tags.add(T.album(id));
    for (const id of new Set([...artists, ...extraArtists])) tags.add(T.artist(id));
    return [...tags];
  }
}
