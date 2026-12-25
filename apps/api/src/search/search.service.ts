import { HttpStatus, Injectable } from '@nestjs/common';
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
  VideoSummary,
} from '@zornavo/shared';
import { DISCOVERY_CACHE_TAGS } from '@zornavo/shared';
import { AppException, Errors } from '../common/errors/app-exception';
import { AppConfig } from '../config/app-config.service';
import { CatalogReadService } from '../discovery/common/catalog-read.service';
import { DiscoveryCacheService } from '../discovery/common/discovery-cache.service';
import type { Viewer } from '../discovery/common/viewer';
import { VideosReadService } from '../media-extras/videos-read.service';
import { PrismaService } from '../prisma/prisma.service';
import { MeiliClient, type MeiliSearchParams } from './meili.client';
import { INDEX_NAMES } from './search-index.service';
import {
  latinToCyrillic,
  normalizeApostrophes,
  normalizeQuery,
  stripApostrophes,
} from './transliterate';

type Ranked = { id: string; score: number };
type Hits = Record<SearchEntity, { hits: Ranked[]; total: number }>;

const ENTITY_ORDER: SearchEntity[] = ['artist', 'track', 'album', 'playlist', 'video'];
const emptyHits = (): Hits => ({
  track: { hits: [], total: 0 },
  album: { hits: [], total: 0 },
  artist: { hits: [], total: 0 },
  playlist: { hits: [], total: 0 },
  video: { hits: [], total: 0 },
});

/** Qidiruv natijalari (ID + ball) keshi, s. Ko'rinish qoidalari baribir o'qishda DB'dan qo'llanadi. */
const HITS_TTL_SEC = 60;
/** pg_trgm zaxirasida navbatda kutish chegarasi (ms) — oshsa 503 (butun API'ni to'xtatgandan ko'ra). */
const DB_SEARCH_QUEUE_MS = 3000;

/** Oddiy semafor: bir instansiyada bir vaqtda N ta zaxira qidiruvi (DB pulini himoya qiladi — "bulkhead"). */
class Bulkhead {
  private active = 0;
  private readonly waiters: (() => void)[] = [];
  constructor(private readonly max: number) {}

  async run<T>(fn: () => Promise<T>, timeoutMs: number): Promise<T> {
    if (this.active >= this.max) {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          const i = this.waiters.indexOf(wake);
          if (i >= 0) this.waiters.splice(i, 1);
          reject(
            new AppException(
              HttpStatus.SERVICE_UNAVAILABLE,
              'SEARCH_BUSY',
              "Qidiruv vaqtincha band. Birozdan keyin qayta urinib ko'ring",
              undefined,
              { 'Retry-After': '2' },
            ),
          );
        }, timeoutMs);
        const wake = () => {
          clearTimeout(timer);
          resolve();
        };
        this.waiters.push(wake);
      });
    } else {
      this.active++;
    }
    try {
      return await fn();
    } finally {
      const next = this.waiters.shift();
      if (next)
        next(); // slot keyingisiga o'tadi (active o'zgarmaydi)
      else this.active--;
    }
  }
}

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
  throw Errors.badRequest('INVALID_CURSOR', "Kursor noto'g'ri");
}

/** LIKE uchun maxsus belgilarni ekranlash. */
const likeEscape = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** So'rovning qidiruv variantlari: asl, lotin normallashgan, kirill, tutuqsiz. */
export function queryVariants(q: string): string[] {
  const base = normalizeApostrophes(q.normalize('NFC')).toLowerCase().trim();
  const latin = normalizeQuery(q);
  // DB ustuni ham tutuq belgilarisiz solishtiriladi (`normCol`), shuning uchun variantlar ham tutuqsiz.
  return [
    ...new Set(
      [base, latin, latinToCyrillic(latin).toLowerCase()]
        .map(stripApostrophes)
        .filter((s) => s.length > 0),
    ),
  ];
}

/**
 * SQL: ustunni kichik harf va tutuq belgilarisiz (ʻ ʼ ‘ ’ ` ´ ') ko'rinishga keltiradi. Belgilar ro'yxati SQL
 * literal sifatida (parametr emas) yoziladi — aks holda ifoda indekslari (migratsiya `20261223006100_load_perf`:
 * `*_search_trgm`) ishlatilmaydi.
 */
const APOSTROPHES_SQL = Prisma.raw(`'${"ʻʼ‘’`´'".replace(/'/g, "''")}'`);
const normCol = (col: Prisma.Sql) => Prisma.sql`translate(lower(${col}), ${APOSTROPHES_SQL}, '')`;

/** Trigram indeksi 3 belgidan qisqa so'rovga yordam bermaydi — bunday so'rovlar nom boshidan (prefiks) qidiriladi. */
const MIN_TRGM_LEN = 3;

/**
 * Indeksdan foydalana oladigan moslik sharti: har bir variant uchun `col ILIKE '%v%' OR v <% col` (GIN trigram,
 * BitmapOr), qisqa so'rovlarda — `col LIKE 'v%'` (btree text_pattern_ops).
 */
function matchSql(col: Prisma.Sql, variants: string[]): Prisma.Sql {
  const n = normCol(col);
  const short = variants.every((v) => v.length < MIN_TRGM_LEN);
  const parts = variants.flatMap((v) =>
    short
      ? [Prisma.sql`${n} LIKE ${`${likeEscape(v)}%`}`]
      : [Prisma.sql`${n} ILIKE ${`%${likeEscape(v)}%`}`, Prisma.sql`${v} <% ${n}`],
  );
  return Prisma.sql`(${Prisma.join(parts, ' OR ')})`;
}

/**
 * Qidiruv: Meilisearch (typo tolerance, sinonimlar, lotin/kirill shakllari, mashhurlik bo'yicha tartib) va
 * u ishlamasa — PostgreSQL pg_trgm zaxirasi. Natijalar doim DB'dan ko'rinish qoidalari bilan o'qiladi.
 */
@Injectable()
export class SearchService {
  private readonly dbBulkhead: Bulkhead;

  constructor(
    private readonly prisma: PrismaService,
    private readonly meili: MeiliClient,
    private readonly read: CatalogReadService,
    private readonly cache: DiscoveryCacheService,
    private readonly videos: VideosReadService,
    config: AppConfig,
  ) {
    this.dbBulkhead = new Bulkhead(config.get('SEARCH_DB_MAX_CONCURRENCY'));
  }

  private limits(query: SearchQuery): Record<SearchEntity, number> {
    if (query.type !== 'all') {
      const zero = { track: 0, album: 0, artist: 0, playlist: 0, video: 0 };
      return { ...zero, [query.type]: query.limit };
    }
    const small = Math.min(query.limit, 10);
    return { track: query.limit, artist: small, album: small, playlist: small, video: small };
  }

  /**
   * Javobning shaxsiy bo'lmagan qismi (ID'lar + kartochkalar) `HITS_TTL_SEC` keshlanadi; `liked` belgisi har safar
   * yangidan qo'yiladi. Yuk sinovida kartochkalarni (trek/albom/artist/pleylist) har so'rovda bazadan yig'ish
   * qidiruvning asosiy narxi edi (~20 ms CPU/so'rov; docs/LOAD-TESTING.md).
   */
  async search(query: SearchQuery, viewer: Viewer): Promise<SearchResult> {
    if (query.cursor && query.type === 'all')
      throw Errors.badRequest('INVALID_CURSOR', 'Kursor faqat aniq `type` bilan ishlaydi');
    const hideExplicit = viewer.hideExplicit || query.explicit === false;
    const shared: Viewer = { ...viewer, userId: undefined };
    const key = [
      'search:res',
      query.type,
      query.limit,
      query.cursor ?? '-',
      hideExplicit ? 1 : 0,
      query.genre ?? '-',
      viewer.country,
      viewer.locale,
      normalizeQuery(query.q),
    ].join(':');
    const r = await this.cache.wrap(
      key,
      [DISCOVERY_CACHE_TAGS.catalog, DISCOVERY_CACHE_TAGS.search],
      HITS_TTL_SEC,
      () => this.searchShared(query, shared),
    );
    if (!viewer.userId) return r;
    const liked = await this.read.likedSet(viewer.userId, [
      ...r.tracks.map((t) => t.id),
      ...(r.topResult?.type === 'track' ? [r.topResult.track.id] : []),
    ]);
    const mark = (t: TrackSummary) => ({ ...t, liked: liked?.has(t.id) ?? false });
    return {
      ...r,
      tracks: r.tracks.map(mark),
      topResult:
        r.topResult?.type === 'track'
          ? { ...r.topResult, track: mark(r.topResult.track) }
          : r.topResult,
    };
  }

  private async searchShared(query: SearchQuery, viewer: Viewer): Promise<SearchResult> {
    const offset = decodeCursor(query.cursor);
    const limits = this.limits(query);
    const hideExplicit = viewer.hideExplicit || query.explicit === false;

    // Natija ID'lari qisqa muddat keshlanadi (mashhur so'rovlar takrorlanadi; single-flight bilan bir xil so'rov
    // bir vaqtda bir marta bajariladi). Kalitda shaxsiy ma'lumot yo'q — faqat so'rov parametrlari.
    const cacheKey = `search:${query.type}:${query.limit}:${offset}:${hideExplicit ? 1 : 0}:${query.genre ?? '-'}:${normalizeQuery(query.q)}`;
    const { engine, hits } = await this.cache.wrap(
      cacheKey,
      [DISCOVERY_CACHE_TAGS.catalog, DISCOVERY_CACHE_TAGS.search],
      HITS_TTL_SEC,
      async () => {
        if (this.meili.enabled) {
          try {
            return {
              engine: 'meili' as const,
              hits: await this.meiliSearch(query.q, limits, offset, hideExplicit, query.genre),
            };
          } catch (err) {
            this.meili.logFailure(err, 'search');
          }
        }
        const db = await this.dbBulkhead.run(
          () => this.dbSearch(query.q, limits, offset, hideExplicit, query.genre),
          DB_SEARCH_QUEUE_MS,
        );
        return { engine: 'db' as const, hits: db };
      },
    );

    const v: Viewer = { ...viewer, hideExplicit };
    // Eski keshlangan natijada `video` bo'lmasligi mumkin (deploy paytida) — bo'sh deb olinadi.
    const videoHits = hits.video?.hits ?? [];
    const [tracks, albums, artists, playlists, videos] = await Promise.all([
      this.read.tracksByIds(
        hits.track.hits.map((h) => h.id),
        v,
      ),
      this.read.albumsByIds(
        hits.album.hits.map((h) => h.id),
        v,
      ),
      this.read.artistsByIds(hits.artist.hits.map((h) => h.id)),
      this.read.collectionsByIds(
        hits.playlist.hits.map((h) => h.id),
        viewer.locale,
      ),
      this.videos.byIds(
        videoHits.map((h) => h.id),
        v,
      ) as Promise<VideoSummary[]>,
    ]);

    let nextCursor: string | null = null;
    if (query.type !== 'all') {
      const h = hits[query.type] ?? { hits: [], total: 0 };
      if (offset + h.hits.length < h.total && h.hits.length >= query.limit)
        nextCursor = encodeCursor(offset + query.limit);
    }

    return {
      query: query.q,
      topResult:
        offset === 0 ? this.topResult(query.q, hits, { tracks, albums, artists, playlists }) : null,
      tracks,
      artists,
      albums,
      playlists,
      videos,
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
    items: {
      tracks: TrackSummary[];
      albums: AlbumSummary[];
      artists: ArtistSummary[];
      playlists: CollectionSummary[];
    },
  ): SearchTopResult | null {
    const norm = normalizeQuery(q);
    const firstScore = (e: SearchEntity, id: string | undefined) =>
      id ? (hits[e].hits.find((h) => h.id === id)?.score ?? 0) : -1;
    const candidates: { score: number; result: SearchTopResult; order: number }[] = [];
    const artist = items.artists[0];
    if (artist) {
      const exact = normalizeQuery(artist.name) === norm ? 1 : 0;
      candidates.push({
        score: firstScore('artist', artist.id) + exact,
        result: { type: 'artist', artist },
        order: 0,
      });
    }
    if (items.tracks[0])
      candidates.push({
        score: firstScore('track', items.tracks[0].id),
        result: { type: 'track', track: items.tracks[0] },
        order: 1,
      });
    if (items.albums[0])
      candidates.push({
        score: firstScore('album', items.albums[0].id),
        result: { type: 'album', album: items.albums[0] },
        order: 2,
      });
    if (items.playlists[0])
      candidates.push({
        score: firstScore('playlist', items.playlists[0].id) * 0.9,
        result: { type: 'playlist', playlist: items.playlists[0] },
        order: 3,
      });
    candidates.sort((a, b) => b.score - a.score || a.order - b.order);
    return candidates[0]?.result ?? null;
  }

  // ---------- Meilisearch ----------
  private async meiliSearch(
    q: string,
    limits: Record<SearchEntity, number>,
    offset: number,
    hideExplicit: boolean,
    genre?: string,
  ): Promise<Hits> {
    const now = Math.floor(Date.now() / 1000);
    const query = normalizeQuery(q);
    const filters: Record<SearchEntity, string[]> = {
      track: [
        `releaseAtTs <= ${now}`,
        ...(hideExplicit ? ['explicit = false'] : []),
        ...(genre ? [`genre = "${genre}"`] : []),
      ],
      album: [
        `releaseAtTs <= ${now}`,
        ...(hideExplicit ? ['explicit = false'] : []),
        ...(genre ? [`genre = "${genre}"`] : []),
      ],
      artist: [],
      playlist: [
        `publishAtTs <= ${now}`,
        `unpublishAtTs > ${now}`,
        ...(genre ? [`genre = "${genre}"`] : []),
      ],
      video: [`releaseAtTs <= ${now}`, ...(hideExplicit ? ['explicit = false'] : [])],
    };
    // Janr filtri videolarga tegishli emas (videoda janr yo'q) — janr bilan qidirilganda videolar chiqmaydi.
    const entities = ENTITY_ORDER.filter((e) => limits[e] > 0 && !(genre && e === 'video'));
    const queries = entities.map((e): MeiliSearchParams & { indexUid: string } => ({
      indexUid: this.meili.index(INDEX_NAMES[e]),
      q: query,
      limit: limits[e],
      offset,
      filter: filters[e].length ? filters[e] : undefined,
      attributesToRetrieve: ['id'],
      showRankingScore: true,
    }));
    const results = await this.meili.multiSearch(queries);
    const out: Hits = emptyHits();
    entities.forEach((e, i) => {
      const r = results[i];
      out[e] = {
        hits: r.hits.map((h) => ({ id: String(h.id), score: h._rankingScore ?? 0 })),
        total: r.estimatedTotalHits ?? r.hits.length,
      };
    });
    return out;
  }

  // ---------- PostgreSQL pg_trgm zaxirasi ----------
  /**
   * Meilisearch ishlamaganda. Avval indekslangan shartlar bilan nomzodlar (sarlavha bo'yicha + ijrochi nomi bo'yicha,
   * UNION), keyin faqat nomzodlar ballanadi. Oldingi variant har so'rovda butun jadvalni (200k trek) word_similarity
   * bilan skanerlardi (~2-8 s, yuk ostida DB pulini to'ldirib, butun API'ni to'xtatardi — docs/LOAD-TESTING.md).
   */
  private async dbSearch(
    q: string,
    limits: Record<SearchEntity, number>,
    offset: number,
    hideExplicit: boolean,
    genre?: string,
  ): Promise<Hits> {
    const variants = queryVariants(q);
    const patterns = variants.map((v) => `%${likeEscape(v)}%`);
    const out: Hits = emptyHits();
    const explicitSql = hideExplicit ? Prisma.sql`AND x.explicit = false` : Prisma.empty;
    const genreSql = genre
      ? Prisma.sql`AND x.genre_id = (SELECT id FROM genres WHERE slug = ${genre})`
      : Prisma.empty;
    const take = (e: SearchEntity) => limits[e] + 1;
    const simOf = (col: string) =>
      Prisma.sql`(SELECT MAX(word_similarity(v, ${normCol(Prisma.raw(col))})) FROM unnest(${variants}::text[]) v)`;
    const aliasMatch = Prisma.sql`cardinality(a.aliases) > 0 AND EXISTS (SELECT 1 FROM unnest(a.aliases) al WHERE ${normCol(Prisma.raw('al'))} ILIKE ANY(${patterns}::text[]))`;
    /**
     * Nom (yoki taxallus) bo'yicha mos artistlar va ularning nom o'xshashligi × `factor`. Nom sharti GIN indeksdan
     * foydalanadi; taxalluslar alohida (kam, `cardinality > 0`). Ball bir marta hisoblanadi (har trek uchun emas).
     */
    const matchedArtists = (factor: number, withAliases: boolean) => Prisma.sql`
      SELECT a.id, ${simOf('a.name')} * ${factor}::float8 AS s FROM artists a
      WHERE a.id IN (
        SELECT a.id FROM artists a WHERE ${matchSql(Prisma.raw('a.name'), variants)}
        ${withAliases ? Prisma.sql`UNION SELECT a.id FROM artists a WHERE ${aliasMatch}` : Prisma.empty}
      )`;

    // Ketma-ket (bitta ulanish): zaxira rejimida bir qidiruv DB pulidan 4 emas, 1 ulanish oladi.
    const jobs: (() => Promise<void>)[] = [];
    if (limits.track > 0) {
      jobs.push(() =>
        this.prisma.$queryRaw<{ id: string; score: number }[]>`
          WITH am AS (${matchedArtists(0.8, true)}),
          cand AS (
            SELECT x.id, 0::float8 AS s FROM tracks x WHERE ${matchSql(Prisma.raw('x.title'), variants)}
            UNION ALL
            SELECT ta.track_id, am.s FROM am JOIN track_artists ta ON ta.artist_id = am.id
          ),
          c AS (SELECT id, MAX(s) AS s FROM cand GROUP BY id)
          SELECT x.id, GREATEST(${simOf('x.title')}, c.s)::float8 AS score
          FROM c JOIN tracks x ON x.id = c.id
          WHERE x.status = 'published' AND x.deleted_at IS NULL AND (x.release_at IS NULL OR x.release_at <= now())
            ${explicitSql} ${genreSql}
          ORDER BY score DESC, x.play_count DESC, x.id
          LIMIT ${take('track')} OFFSET ${offset}`.then((rows) => {
          out.track = this.page(rows, limits.track, offset);
        }),
      );
    }
    if (limits.album > 0) {
      jobs.push(() =>
        this.prisma.$queryRaw<{ id: string; score: number }[]>`
          WITH am AS (${matchedArtists(0.7, false)}),
          cand AS (
            SELECT x.id, 0::float8 AS s FROM albums x WHERE ${matchSql(Prisma.raw('x.title'), variants)}
            UNION ALL
            SELECT aa.album_id, am.s FROM am JOIN album_artists aa ON aa.artist_id = am.id
          ),
          c AS (SELECT id, MAX(s) AS s FROM cand GROUP BY id)
          SELECT x.id, GREATEST(${simOf('x.title')}, c.s)::float8 AS score
          FROM c JOIN albums x ON x.id = c.id
          WHERE x.status = 'published' AND x.deleted_at IS NULL AND (x.release_at IS NULL OR x.release_at <= now())
            ${explicitSql} ${genreSql}
          ORDER BY score DESC, x.like_count DESC, x.id
          LIMIT ${take('album')} OFFSET ${offset}`.then((rows) => {
          out.album = this.page(rows, limits.album, offset);
        }),
      );
    }
    if (limits.artist > 0) {
      jobs.push(() =>
        this.prisma.$queryRaw<{ id: string; score: number }[]>`
          WITH cand AS (
            SELECT a.id FROM artists a WHERE ${matchSql(Prisma.raw('a.name'), variants)}
            UNION
            SELECT a.id FROM artists a WHERE ${aliasMatch}
          )
          SELECT x.id, GREATEST(
              ${simOf('x.name')},
              COALESCE((SELECT MAX(word_similarity(v, ${normCol(Prisma.raw('al'))})) FROM unnest(x.aliases) al, unnest(${variants}::text[]) v), 0)
            )::float8 AS score
          FROM cand JOIN artists x ON x.id = cand.id
          WHERE x.status = 'active' AND x.deleted_at IS NULL
          ORDER BY score DESC, x.monthly_listeners DESC, x.follower_count DESC, x.id
          LIMIT ${take('artist')} OFFSET ${offset}`.then((rows) => {
          out.artist = this.page(rows, limits.artist, offset);
        }),
      );
    }
    if (limits.playlist > 0) {
      const pGenre = genre
        ? Prisma.sql`AND x.genre_id = (SELECT id FROM genres WHERE slug = ${genre})`
        : Prisma.empty;
      jobs.push(() =>
        this.prisma.$queryRaw<{ id: string; score: number }[]>`
          SELECT x.id, ${simOf('x.title')}::float8 AS score
          FROM playlists x
          WHERE ${matchSql(Prisma.raw('x.title'), variants)}
            AND x.deleted_at IS NULL AND x.visibility = 'public' ${pGenre}
            AND (x.publish_at IS NULL OR x.publish_at <= now()) AND (x.unpublish_at IS NULL OR x.unpublish_at > now())
            AND (x.kind = 'user' OR (x.kind = 'system' AND x.owner_user_id IS NULL)
                 OR (x.kind = 'editorial' AND x.editorial_status IN ('published', 'scheduled')))
          ORDER BY score DESC, (x.kind <> 'user') DESC, x.like_count DESC, x.id
          LIMIT ${take('playlist')} OFFSET ${offset}`.then((rows) => {
          out.playlist = this.page(rows, limits.playlist, offset);
        }),
      );
    }
    if (limits.video > 0 && !genre) {
      // Klip/videolar: sarlavha yoki ijrochi nomi bo'yicha (hudud va reliz vaqti natijani o'qishda tekshiriladi).
      jobs.push(() =>
        this.prisma.$queryRaw<{ id: string; score: number }[]>`
          WITH am AS (${matchedArtists(0.8, true)}),
          cand AS (
            SELECT x.id, 0::float8 AS s FROM videos x WHERE ${matchSql(Prisma.raw('x.title'), variants)}
            UNION ALL
            SELECT va.video_id, am.s FROM am JOIN video_artists va ON va.artist_id = am.id
          ),
          c AS (SELECT id, MAX(s) AS s FROM cand GROUP BY id)
          SELECT x.id, GREATEST(${simOf('x.title')}, c.s)::float8 AS score
          FROM c JOIN videos x ON x.id = c.id
          WHERE x.status = 'published' AND x.deleted_at IS NULL AND (x.release_at IS NULL OR x.release_at <= now())
            ${explicitSql}
          ORDER BY score DESC, x.view_count DESC, x.id
          LIMIT ${take('video')} OFFSET ${offset}`.then((rows) => {
          out.video = this.page(rows, limits.video, offset);
        }),
      );
    }
    for (const job of jobs) await job();
    return out;
  }

  /** limit+1 qator olingan: ortiqchasi bo'lsa keyingi sahifa bor. */
  private page(rows: { id: string; score: number }[], limit: number, offset: number) {
    const hits = rows.slice(0, limit).map((r) => ({ id: r.id, score: Number(r.score) || 0 }));
    return { hits, total: offset + rows.length };
  }

  /** Avtoto'ldirish: eng yaxshi natija, artistlar, treklar, albomlar, pleylistlar (+ foydalanuvchining so'nggi so'rovlari). */
  async suggest(
    q: string,
    limit: number,
    viewer: Viewer,
    recentQueries: string[] = [],
  ): Promise<SearchSuggestions> {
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
    if (top?.type === 'artist')
      push({
        text: top.artist.name,
        type: 'artist',
        id: top.artist.id,
        imageUrl: top.artist.avatarUrl,
      });
    if (top?.type === 'track')
      push({
        text: top.track.title,
        type: 'track',
        id: top.track.id,
        imageUrl: top.track.coverUrl,
      });
    if (top?.type === 'album')
      push({
        text: top.album.title,
        type: 'album',
        id: top.album.id,
        imageUrl: top.album.coverUrl,
      });
    if (top?.type === 'playlist')
      push({
        text: top.playlist.title,
        type: 'playlist',
        id: top.playlist.id,
        imageUrl: top.playlist.coverUrl,
      });
    r.artists
      .slice(0, 3)
      .forEach((a) => push({ text: a.name, type: 'artist', id: a.id, imageUrl: a.avatarUrl }));
    r.tracks
      .slice(0, 4)
      .forEach((t) =>
        push({
          text: `${t.title} — ${t.artists.map((a) => a.name).join(', ')}`,
          type: 'track',
          id: t.id,
          imageUrl: t.coverUrl,
        }),
      );
    r.albums
      .slice(0, 2)
      .forEach((a) => push({ text: a.title, type: 'album', id: a.id, imageUrl: a.coverUrl }));
    r.playlists
      .slice(0, 2)
      .forEach((p) => push({ text: p.title, type: 'playlist', id: p.id, imageUrl: p.coverUrl }));
    return { query: q, suggestions: suggestions.slice(0, limit) };
  }
}
