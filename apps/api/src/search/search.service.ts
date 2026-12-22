import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  AlbumSummary,
  ArtistSummary,
  CollectionSummary,
  SearchEntity,
  SearchQuery,
  SearchResult,
  SearchSuggestions,
  SearchTopResult,
  TrackSummary,
} from '@zornavo/shared';
import { Errors } from '../common/errors/app-exception';
import { CatalogReadService } from '../discovery/common/catalog-read.service';
import type { Viewer } from '../discovery/common/viewer';
import { PrismaService } from '../prisma/prisma.service';
import { MeiliClient, type MeiliSearchParams } from './meili.client';
import { INDEX_NAMES } from './search-index.service';
import { latinToCyrillic, normalizeApostrophes, normalizeQuery, stripApostrophes } from './transliterate';

type Ranked = { id: string; score: number };
type Hits = Record<SearchEntity, { hits: Ranked[]; total: number }>;

const ENTITY_ORDER: SearchEntity[] = ['artist', 'track', 'album', 'playlist'];

export function encodeCursor(offset: number): string {
  return Buffer.from(JSON.stringify({ o: offset })).toString('base64url');
}
export function decodeCursor(cursor: string | undefined): number {
  if (!cursor) return 0;
  try {
    const v = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as { o?: unknown };
    if (typeof v.o === 'number' && Number.isInteger(v.o) && v.o >= 0 && v.o <= 1000) return v.o;
  } catch {
    /* pastda xato */
  }
  throw Errors.badRequest('INVALID_CURSOR', 'Kursor noto\'g\'ri');
}

/** LIKE uchun maxsus belgilarni ekranlash. */
const likeEscape = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** So'rovning qidiruv variantlari: asl, lotin normallashgan, kirill, tutuqsiz. */
export function queryVariants(q: string): string[] {
  const base = normalizeApostrophes(q.normalize('NFC')).toLowerCase().trim();
  const latin = normalizeQuery(q);
  // DB ustuni ham tutuq belgilarisiz solishtiriladi (`normCol`), shuning uchun variantlar ham tutuqsiz.
  return [...new Set([base, latin, latinToCyrillic(latin).toLowerCase()].map(stripApostrophes).filter((s) => s.length > 0))];
}

/** SQL: ustunni kichik harf va tutuq belgilarisiz (ʻ ʼ ‘ ’ ` ´ ') ko'rinishga keltiradi. */
const normCol = (col: Prisma.Sql) => Prisma.sql`translate(lower(${col}), ${"ʻʼ‘’`´'"}, '')`;

/**
 * Qidiruv: Meilisearch (typo tolerance, sinonimlar, lotin/kirill shakllari, mashhurlik bo'yicha tartib) va
 * u ishlamasa — PostgreSQL pg_trgm zaxirasi. Natijalar doim DB'dan ko'rinish qoidalari bilan o'qiladi.
 */
@Injectable()
export class SearchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly meili: MeiliClient,
    private readonly read: CatalogReadService,
  ) {}

  private limits(query: SearchQuery): Record<SearchEntity, number> {
    if (query.type !== 'all') {
      const zero = { track: 0, album: 0, artist: 0, playlist: 0 };
      return { ...zero, [query.type]: query.limit };
    }
    const small = Math.min(query.limit, 10);
    return { track: query.limit, artist: small, album: small, playlist: small };
  }

  async search(query: SearchQuery, viewer: Viewer): Promise<SearchResult> {
    if (query.cursor && query.type === 'all') throw Errors.badRequest('INVALID_CURSOR', 'Kursor faqat aniq `type` bilan ishlaydi');
    const offset = decodeCursor(query.cursor);
    const limits = this.limits(query);
    const hideExplicit = viewer.hideExplicit || query.explicit === false;

    let engine: 'meili' | 'db' = 'meili';
    let hits: Hits | null = null;
    if (this.meili.enabled) {
      try {
        hits = await this.meiliSearch(query.q, limits, offset, hideExplicit, query.genre);
      } catch (err) {
        this.meili.logFailure(err, 'search');
      }
    }
    if (!hits) {
      engine = 'db';
      hits = await this.dbSearch(query.q, limits, offset, hideExplicit, query.genre);
    }

    const v: Viewer = { ...viewer, hideExplicit };
    const [tracks, albums, artists, playlists] = await Promise.all([
      this.read.tracksByIds(hits.track.hits.map((h) => h.id), v),
      this.read.albumsByIds(hits.album.hits.map((h) => h.id), v),
      this.read.artistsByIds(hits.artist.hits.map((h) => h.id)),
      this.read.collectionsByIds(hits.playlist.hits.map((h) => h.id), viewer.locale),
    ]);

    let nextCursor: string | null = null;
    if (query.type !== 'all') {
      const h = hits[query.type];
      if (offset + h.hits.length < h.total && h.hits.length >= query.limit) nextCursor = encodeCursor(offset + query.limit);
    }

    return {
      query: query.q,
      topResult: offset === 0 ? this.topResult(query.q, hits, { tracks, albums, artists, playlists }) : null,
      tracks,
      artists,
      albums,
      playlists,
      nextCursor,
      engine,
    };
  }

  /**
   * Eng yaxshi natija: har tur birinchi natijasining relevantlik balli; artist nomi so'rovga to'liq mos kelsa
   * artist ustun (Spotify'dagi kabi). Teng bo'lsa: artist > trek > albom > pleylist.
   */
  private topResult(
    q: string,
    hits: Hits,
    items: { tracks: TrackSummary[]; albums: AlbumSummary[]; artists: ArtistSummary[]; playlists: CollectionSummary[] },
  ): SearchTopResult | null {
    const norm = normalizeQuery(q);
    const firstScore = (e: SearchEntity, id: string | undefined) => (id ? (hits[e].hits.find((h) => h.id === id)?.score ?? 0) : -1);
    const candidates: { score: number; result: SearchTopResult; order: number }[] = [];
    const artist = items.artists[0];
    if (artist) {
      const exact = normalizeQuery(artist.name) === norm ? 1 : 0;
      candidates.push({ score: firstScore('artist', artist.id) + exact, result: { type: 'artist', artist }, order: 0 });
    }
    if (items.tracks[0]) candidates.push({ score: firstScore('track', items.tracks[0].id), result: { type: 'track', track: items.tracks[0] }, order: 1 });
    if (items.albums[0]) candidates.push({ score: firstScore('album', items.albums[0].id), result: { type: 'album', album: items.albums[0] }, order: 2 });
    if (items.playlists[0]) candidates.push({ score: firstScore('playlist', items.playlists[0].id) * 0.9, result: { type: 'playlist', playlist: items.playlists[0] }, order: 3 });
    candidates.sort((a, b) => b.score - a.score || a.order - b.order);
    return candidates[0]?.result ?? null;
  }

  // ---------- Meilisearch ----------
  private async meiliSearch(q: string, limits: Record<SearchEntity, number>, offset: number, hideExplicit: boolean, genre?: string): Promise<Hits> {
    const now = Math.floor(Date.now() / 1000);
    const query = normalizeQuery(q);
    const filters: Record<SearchEntity, string[]> = {
      track: [`releaseAtTs <= ${now}`, ...(hideExplicit ? ['explicit = false'] : []), ...(genre ? [`genre = "${genre}"`] : [])],
      album: [`releaseAtTs <= ${now}`, ...(hideExplicit ? ['explicit = false'] : []), ...(genre ? [`genre = "${genre}"`] : [])],
      artist: [],
      playlist: [`publishAtTs <= ${now}`, `unpublishAtTs > ${now}`, ...(genre ? [`genre = "${genre}"`] : [])],
    };
    const entities = ENTITY_ORDER.filter((e) => limits[e] > 0);
    const queries = entities.map(
      (e): MeiliSearchParams & { indexUid: string } => ({
        indexUid: this.meili.index(INDEX_NAMES[e]),
        q: query,
        limit: limits[e],
        offset,
        filter: filters[e].length ? filters[e] : undefined,
        attributesToRetrieve: ['id'],
        showRankingScore: true,
      }),
    );
    const results = await this.meili.multiSearch(queries);
    const out: Hits = { track: { hits: [], total: 0 }, album: { hits: [], total: 0 }, artist: { hits: [], total: 0 }, playlist: { hits: [], total: 0 } };
    entities.forEach((e, i) => {
      const r = results[i];
      out[e] = { hits: r.hits.map((h) => ({ id: String(h.id), score: h._rankingScore ?? 0 })), total: r.estimatedTotalHits ?? r.hits.length };
    });
    return out;
  }

  // ---------- PostgreSQL pg_trgm zaxirasi ----------
  private async dbSearch(q: string, limits: Record<SearchEntity, number>, offset: number, hideExplicit: boolean, genre?: string): Promise<Hits> {
    const variants = queryVariants(q);
    const patterns = variants.map((v) => `%${likeEscape(v)}%`);
    const out: Hits = { track: { hits: [], total: 0 }, album: { hits: [], total: 0 }, artist: { hits: [], total: 0 }, playlist: { hits: [], total: 0 } };
    const explicitSql = hideExplicit ? Prisma.sql`AND x.explicit = false` : Prisma.empty;
    const genreSql = genre ? Prisma.sql`AND x.genre_id = (SELECT id FROM genres WHERE slug = ${genre})` : Prisma.empty;
    const take = (e: SearchEntity) => limits[e] + 1;

    const jobs: Promise<void>[] = [];
    if (limits.track > 0) {
      jobs.push(
        this.prisma.$queryRaw<{ id: string; score: number }[]>`
          SELECT x.id, GREATEST(
              (SELECT MAX(word_similarity(v, ${normCol(Prisma.raw('x.title'))})) FROM unnest(${variants}::text[]) v),
              COALESCE((SELECT MAX(word_similarity(v, ${normCol(Prisma.raw('a.name'))})) * 0.8 FROM track_artists ta JOIN artists a ON a.id = ta.artist_id,
                        unnest(${variants}::text[]) v WHERE ta.track_id = x.id), 0)
            )::float8 AS score
          FROM tracks x
          WHERE x.status = 'published' AND x.deleted_at IS NULL AND (x.release_at IS NULL OR x.release_at <= now())
            ${explicitSql} ${genreSql}
            AND (${normCol(Prisma.raw('x.title'))} ILIKE ANY(${patterns}::text[])
                 OR EXISTS (SELECT 1 FROM unnest(${variants}::text[]) v WHERE v <% ${normCol(Prisma.raw('x.title'))})
                 OR EXISTS (SELECT 1 FROM track_artists ta JOIN artists a ON a.id = ta.artist_id
                            WHERE ta.track_id = x.id AND (${normCol(Prisma.raw('a.name'))} ILIKE ANY(${patterns}::text[])
                              OR EXISTS (SELECT 1 FROM unnest(a.aliases) al WHERE ${normCol(Prisma.raw('al'))} ILIKE ANY(${patterns}::text[])))))
          ORDER BY score DESC, x.play_count DESC, x.id
          LIMIT ${take('track')} OFFSET ${offset}`.then((rows) => {
          out.track = this.page(rows, limits.track, offset);
        }),
      );
    }
    if (limits.album > 0) {
      jobs.push(
        this.prisma.$queryRaw<{ id: string; score: number }[]>`
          SELECT x.id, GREATEST(
              (SELECT MAX(word_similarity(v, ${normCol(Prisma.raw('x.title'))})) FROM unnest(${variants}::text[]) v),
              COALESCE((SELECT MAX(word_similarity(v, ${normCol(Prisma.raw('a.name'))})) * 0.7 FROM album_artists aa JOIN artists a ON a.id = aa.artist_id,
                        unnest(${variants}::text[]) v WHERE aa.album_id = x.id), 0)
            )::float8 AS score
          FROM albums x
          WHERE x.status = 'published' AND x.deleted_at IS NULL AND (x.release_at IS NULL OR x.release_at <= now())
            ${explicitSql} ${genreSql}
            AND (${normCol(Prisma.raw('x.title'))} ILIKE ANY(${patterns}::text[])
                 OR EXISTS (SELECT 1 FROM unnest(${variants}::text[]) v WHERE v <% ${normCol(Prisma.raw('x.title'))})
                 OR EXISTS (SELECT 1 FROM album_artists aa JOIN artists a ON a.id = aa.artist_id
                            WHERE aa.album_id = x.id AND ${normCol(Prisma.raw('a.name'))} ILIKE ANY(${patterns}::text[])))
          ORDER BY score DESC, x.like_count DESC, x.id
          LIMIT ${take('album')} OFFSET ${offset}`.then((rows) => {
          out.album = this.page(rows, limits.album, offset);
        }),
      );
    }
    if (limits.artist > 0) {
      jobs.push(
        this.prisma.$queryRaw<{ id: string; score: number }[]>`
          SELECT x.id, GREATEST(
              (SELECT MAX(word_similarity(v, ${normCol(Prisma.raw('x.name'))})) FROM unnest(${variants}::text[]) v),
              COALESCE((SELECT MAX(word_similarity(v, ${normCol(Prisma.raw('al'))})) FROM unnest(x.aliases) al, unnest(${variants}::text[]) v), 0)
            )::float8 AS score
          FROM artists x
          WHERE x.status = 'active' AND x.deleted_at IS NULL
            AND (${normCol(Prisma.raw('x.name'))} ILIKE ANY(${patterns}::text[])
                 OR EXISTS (SELECT 1 FROM unnest(${variants}::text[]) v WHERE v <% ${normCol(Prisma.raw('x.name'))})
                 OR EXISTS (SELECT 1 FROM unnest(x.aliases) al WHERE ${normCol(Prisma.raw('al'))} ILIKE ANY(${patterns}::text[])))
          ORDER BY score DESC, x.monthly_listeners DESC, x.follower_count DESC, x.id
          LIMIT ${take('artist')} OFFSET ${offset}`.then((rows) => {
          out.artist = this.page(rows, limits.artist, offset);
        }),
      );
    }
    if (limits.playlist > 0) {
      const pGenre = genre ? Prisma.sql`AND x.genre_id = (SELECT id FROM genres WHERE slug = ${genre})` : Prisma.empty;
      jobs.push(
        this.prisma.$queryRaw<{ id: string; score: number }[]>`
          SELECT x.id, (SELECT MAX(word_similarity(v, ${normCol(Prisma.raw('x.title'))})) FROM unnest(${variants}::text[]) v)::float8 AS score
          FROM playlists x
          WHERE x.deleted_at IS NULL AND x.visibility = 'public' ${pGenre}
            AND (x.publish_at IS NULL OR x.publish_at <= now()) AND (x.unpublish_at IS NULL OR x.unpublish_at > now())
            AND (x.kind = 'user' OR (x.kind = 'system' AND x.owner_user_id IS NULL)
                 OR (x.kind = 'editorial' AND x.editorial_status IN ('published', 'scheduled')))
            AND (${normCol(Prisma.raw('x.title'))} ILIKE ANY(${patterns}::text[]) OR EXISTS (SELECT 1 FROM unnest(${variants}::text[]) v WHERE v <% ${normCol(Prisma.raw('x.title'))}))
          ORDER BY score DESC, (x.kind <> 'user') DESC, x.like_count DESC, x.id
          LIMIT ${take('playlist')} OFFSET ${offset}`.then((rows) => {
          out.playlist = this.page(rows, limits.playlist, offset);
        }),
      );
    }
    await Promise.all(jobs);
    return out;
  }

  /** limit+1 qator olingan: ortiqchasi bo'lsa keyingi sahifa bor. */
  private page(rows: { id: string; score: number }[], limit: number, offset: number) {
    const hits = rows.slice(0, limit).map((r) => ({ id: r.id, score: Number(r.score) || 0 }));
    return { hits, total: offset + rows.length };
  }

  /** Avtoto'ldirish: eng yaxshi natija, artistlar, treklar, albomlar, pleylistlar (+ foydalanuvchining so'nggi so'rovlari). */
  async suggest(q: string, limit: number, viewer: Viewer, recentQueries: string[] = []): Promise<SearchSuggestions> {
    const per = Math.max(2, Math.ceil(limit / 2));
    const r = await this.search({ q, type: 'all', limit: per }, viewer);
    const norm = normalizeQuery(q);
    const suggestions: SearchSuggestions['suggestions'] = recentQueries
      .filter((x) => normalizeQuery(x).startsWith(norm) && normalizeQuery(x) !== norm)
      .slice(0, 3)
      .map((text) => ({ text, type: 'query' as const, id: null, imageUrl: null }));
    const seen = new Set<string>();
    const push = (s: SearchSuggestions['suggestions'][number]) => {
      if (s.id && seen.has(s.id)) return;
      if (s.id) seen.add(s.id);
      suggestions.push(s);
    };
    const top = r.topResult;
    if (top?.type === 'artist') push({ text: top.artist.name, type: 'artist', id: top.artist.id, imageUrl: top.artist.avatarUrl });
    if (top?.type === 'track') push({ text: top.track.title, type: 'track', id: top.track.id, imageUrl: top.track.coverUrl });
    if (top?.type === 'album') push({ text: top.album.title, type: 'album', id: top.album.id, imageUrl: top.album.coverUrl });
    if (top?.type === 'playlist') push({ text: top.playlist.title, type: 'playlist', id: top.playlist.id, imageUrl: top.playlist.coverUrl });
    r.artists.slice(0, 3).forEach((a) => push({ text: a.name, type: 'artist', id: a.id, imageUrl: a.avatarUrl }));
    r.tracks.slice(0, 4).forEach((t) => push({ text: `${t.title} — ${t.artists.map((a) => a.name).join(', ')}`, type: 'track', id: t.id, imageUrl: t.coverUrl }));
    r.albums.slice(0, 2).forEach((a) => push({ text: a.title, type: 'album', id: a.id, imageUrl: a.coverUrl }));
    r.playlists.slice(0, 2).forEach((p) => push({ text: p.title, type: 'playlist', id: p.id, imageUrl: p.coverUrl }));
    return { query: q, suggestions: suggestions.slice(0, limit) };
  }
}
