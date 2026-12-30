/**
 * Kashfiyot (discovery) kontraktlari: qidiruv, janr/kayfiyat, to'plamlar (tahririy pleylistlar), chartlar,
 * bosh sahifa, tavsiyalar/radio, artist sahifasi qo'shimchalari, qo'shiq matni va worker vazifalari.
 *
 * Web (`apps/web/src/lib/api/schemas.ts`) va mobil (`apps/mobile/src/api/types.ts`) klientlar kutgan shakllar
 * bilan mos: javoblar ularning sxemalarining ustki to'plami (qo'shimcha maydonlar Zod tomonidan tashlanadi).
 */
import { z } from 'zod';
import { LOCALES } from '../enums';
import { CHART_PERIODS, HOME_SECTION_TYPES } from '../domain-enums';
import { albumSummarySchema, artistSummarySchema, trackSummarySchema } from '../schemas';
import { videoSummarySchema } from './media-extras';

const uuid = z.string().uuid();
/** Haqiqiy kalendar sanasi (YYYY-MM-DD). */
const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => {
    const d = new Date(`${s}T00:00:00.000Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
  }, "Sana noto'g'ri");
/** Slug yoki UUID (`/genres/:id`, `/collections/:id`). */
export const idOrSlugParamSchema = z
  .string()
  .trim()
  .min(1)
  .max(160)
  .regex(/^[A-Za-z0-9-]+$/);

// ---------- Janr va kayfiyat ----------
export const discoveryGenreSchema = z.object({
  id: uuid,
  slug: z.string(),
  /** So'rov tilidagi nom (Accept-Language / foydalanuvchi locale), bo'lmasa uz-Latn. */
  name: z.string(),
  /** Kartochka gradienti: [boshlanish, tugash]. */
  colors: z.tuple([z.string(), z.string()]),
  iconUrl: z.string().url().nullable(),
});
export type DiscoveryGenre = z.infer<typeof discoveryGenreSchema>;

export const discoveryMoodSchema = discoveryGenreSchema;
export type DiscoveryMood = DiscoveryGenre;

// ---------- To'plamlar (tahririy / tizim pleylistlari) ----------
export const COLLECTION_KINDS = ['editorial', 'system', 'user'] as const;

export const collectionSummarySchema = z.object({
  id: uuid,
  title: z.string(),
  description: z.string().nullable(),
  coverUrl: z.string().url().nullable(),
  /** Muqova yo'q bo'lsa gradient rangi. */
  coverColor: z.string().nullable(),
  owner: z.object({ id: z.string(), displayName: z.string() }),
  /** Mobil klient uchun (`ownerName`). */
  ownerName: z.string(),
  trackCount: z.number().int(),
  isPublic: z.boolean(),
  editorial: z.boolean(),
  kind: z.enum(COLLECTION_KINDS),
});
export type CollectionSummary = z.infer<typeof collectionSummarySchema>;

export const collectionDetailSchema = collectionSummarySchema.extend({
  tracks: z.array(trackSummarySchema),
  totalDurationSec: z.number().int(),
});
export type CollectionDetail = z.infer<typeof collectionDetailSchema>;

export const genreDetailSchema = discoveryGenreSchema.extend({
  topTracks: z.array(trackSummarySchema),
  newReleases: z.array(albumSummarySchema),
  /** Web klient `albums` nomi bilan kutadi (newReleases bilan bir xil). */
  albums: z.array(albumSummarySchema),
  artists: z.array(artistSummarySchema),
  playlists: z.array(collectionSummarySchema),
});
export type GenreDetail = z.infer<typeof genreDetailSchema>;

export const moodDetailSchema = discoveryMoodSchema.extend({
  playlists: z.array(collectionSummarySchema),
  tracks: z.array(trackSummarySchema),
});
export type MoodDetail = z.infer<typeof moodDetailSchema>;

// ---------- Qidiruv ----------
export const SEARCH_TYPES = ['all', 'track', 'album', 'artist', 'playlist', 'video'] as const;
export type SearchType = (typeof SEARCH_TYPES)[number];

export const searchQuerySchema = z.object({
  q: z.string().trim().min(1).max(100),
  type: z.enum(SEARCH_TYPES).default('all'),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  /** Faqat `type` aniq bo'lganda (bitta ro'yxat sahifalanadi). Opak satr. */
  cursor: z.string().max(200).optional(),
  /** Janr slug'i bo'yicha filtr (treklar/albomlar). */
  genre: z
    .string()
    .max(80)
    .regex(/^[a-z0-9-]+$/)
    .optional(),
  /** `false` — explicit kontentni chiqarmaslik (foydalanuvchi `hideExplicit` sozlamasi doim qo'llanadi). */
  explicit: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});
export type SearchQuery = z.infer<typeof searchQuerySchema>;

export const searchTopResultSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('track'), track: trackSummarySchema }),
  z.object({ type: z.literal('album'), album: albumSummarySchema }),
  z.object({ type: z.literal('artist'), artist: artistSummarySchema }),
  z.object({ type: z.literal('playlist'), playlist: collectionSummarySchema }),
]);
export type SearchTopResult = z.infer<typeof searchTopResultSchema>;

export const searchResultSchema = z.object({
  query: z.string(),
  topResult: searchTopResultSchema.nullable(),
  tracks: z.array(trackSummarySchema),
  artists: z.array(artistSummarySchema),
  albums: z.array(albumSummarySchema),
  playlists: z.array(collectionSummarySchema),
  /** Klip/videolar (W34). Eski javoblar/keshlar bilan moslik uchun default — bo'sh. */
  videos: z.array(videoSummarySchema).default([]),
  /** Faqat `type` aniq bo'lsa keyingi sahifa kursori. */
  nextCursor: z.string().nullable(),
  /** Qaysi dvigatel javob berdi: Meilisearch yoki PostgreSQL pg_trgm zaxirasi. */
  engine: z.enum(['meili', 'db']),
});
export type SearchResult = z.infer<typeof searchResultSchema>;

export const searchSuggestQuerySchema = z.object({
  q: z.string().trim().min(1).max(100),
  limit: z.coerce.number().int().min(1).max(20).default(8),
});
export const searchSuggestionSchema = z.object({
  text: z.string(),
  type: z.enum(['track', 'album', 'artist', 'playlist', 'query']),
  id: uuid.nullable(),
  imageUrl: z.string().url().nullable(),
});
export const searchSuggestionsSchema = z.object({
  query: z.string(),
  suggestions: z.array(searchSuggestionSchema),
});
export type SearchSuggestions = z.infer<typeof searchSuggestionsSchema>;

export const recentSearchItemSchema = z.object({
  query: z.string(),
  clickedType: z.enum(['track', 'album', 'artist', 'playlist']).nullable(),
  clickedId: uuid.nullable(),
  at: z.string(),
});
export const recentSearchesSchema = z.object({ items: z.array(recentSearchItemSchema) });
export type RecentSearches = z.infer<typeof recentSearchesSchema>;
export const recordRecentSearchSchema = z.object({
  query: z.string().trim().min(1).max(100),
  clickedType: z.enum(['track', 'album', 'artist', 'playlist']).optional(),
  clickedId: uuid.optional(),
});
export type RecordRecentSearch = z.infer<typeof recordRecentSearchSchema>;
export const deleteRecentSearchQuerySchema = z.object({
  q: z.string().trim().min(1).max(100).optional(),
});

// ---------- Chartlar ----------
export const CHART_TYPES = ['tracks', 'albums', 'artists'] as const;
export type ChartType = (typeof CHART_TYPES)[number];

export const chartQuerySchema = z.object({
  type: z.enum(CHART_TYPES).default('tracks'),
  genre: z
    .string()
    .max(80)
    .regex(/^[a-z0-9-]+$/)
    .optional(),
  /** ISO 3166-1 alpha-2 (UZ, KZ ...). */
  country: z
    .string()
    .regex(/^[A-Za-z]{2}$/)
    .transform((v) => v.toUpperCase())
    .optional(),
  /** Davr ichidagi istalgan sana (YYYY-MM-DD); bo'lmasa oxirgi e'lon qilingan chart. */
  date: isoDateSchema.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});
export type ChartQuery = z.infer<typeof chartQuerySchema>;

export const chartItemSchema = z.object({
  rank: z.number().int(),
  previousRank: z.number().int().nullable(),
  peakRank: z.number().int().nullable(),
  /** Haftalik chartda — haftalar, kunlikda — kunlar, oylikda — oylar soni. */
  periodsOnChart: z.number().int().nullable(),
  plays: z.number().int(),
  track: trackSummarySchema.optional(),
  album: albumSummarySchema.optional(),
  artist: artistSummarySchema.optional(),
});
export type ChartItem = z.infer<typeof chartItemSchema>;

export const chartSchema = z.object({
  period: z.enum(CHART_PERIODS),
  type: z.enum(CHART_TYPES),
  periodStart: z.string(),
  periodEnd: z.string(),
  genre: z.object({ id: uuid, slug: z.string(), name: z.string() }).nullable(),
  country: z.string().nullable(),
  updatedAt: z.string(),
  items: z.array(chartItemSchema),
});
export type Chart = z.infer<typeof chartSchema>;

export const chartListSchema = z.object({
  charts: z.array(
    z.object({
      period: z.enum(CHART_PERIODS),
      type: z.enum(CHART_TYPES),
      genre: z.object({ id: uuid, slug: z.string(), name: z.string() }).nullable(),
      country: z.string().nullable(),
      periodStart: z.string(),
      periodEnd: z.string(),
      top: z.array(trackSummarySchema),
    }),
  ),
});
export type ChartList = z.infer<typeof chartListSchema>;

// ---------- Bosh sahifa ----------
/**
 * `home_layout_sections.config` JSON (admin bosh sahifa muharriri yozadi). Hamma maydon ixtiyoriy;
 * noma'lum maydonlar e'tiborsiz. `limit` — bo'limdagi elementlar soni (yo'q bo'lsa `home_section_default_limit` sozlamasi).
 */
export const homeSectionConfigJsonSchema = z
  .object({
    limit: z.number().int().min(1).max(50).optional(),
    layout: z.enum(['carousel', 'grid', 'hero', 'list']).optional(),
    playlistIds: z.array(uuid).max(50).optional(),
    artistIds: z.array(uuid).max(50).optional(),
    albumIds: z.array(uuid).max(50).optional(),
    trackIds: z.array(uuid).max(100).optional(),
    /** videos: admin tanlagan videolar (bo'sh — eng yangi e'lon qilinganlar). */
    videoIds: z.array(uuid).max(100).optional(),
    genreIds: z.array(uuid).max(50).optional(),
    moodIds: z.array(uuid).max(50).optional(),
    /** Janr bo'yicha filtr (trending/new_releases). */
    genreId: uuid.optional(),
    chartPeriod: z.enum(CHART_PERIODS).optional(),
    /** hero_banner/custom: featured_items.slot (default: hero_banner → 'hero' va admin bannerlari 'banner', premieres → 'premiere'). */
    slot: z.string().max(32).optional(),
    link: z.string().max(500).optional(),
  })
  .passthrough();
export type HomeSectionConfigJson = z.infer<typeof homeSectionConfigJsonSchema>;

export const homeBannerItemSchema = z.object({
  id: uuid,
  title: z.string(),
  subtitle: z.string().nullable(),
  imageUrl: z.string().url().nullable(),
  target: z
    .object({ type: z.enum(['track', 'album', 'video', 'playlist', 'artist']), id: uuid })
    .nullable(),
  link: z.string().nullable(),
});
export type HomeBannerItem = z.infer<typeof homeBannerItemSchema>;

export const homeItemSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('track'), track: trackSummarySchema }),
  z.object({ kind: z.literal('album'), album: albumSummarySchema }),
  z.object({ kind: z.literal('artist'), artist: artistSummarySchema }),
  z.object({ kind: z.literal('playlist'), playlist: collectionSummarySchema }),
  z.object({ kind: z.literal('genre'), genre: discoveryGenreSchema }),
  z.object({ kind: z.literal('mood'), mood: discoveryMoodSchema }),
  z.object({ kind: z.literal('banner'), banner: homeBannerItemSchema }),
  z.object({ kind: z.literal('video'), video: videoSummarySchema }),
  z.object({
    kind: z.literal('chart'),
    chart: z.object({
      period: z.enum(CHART_PERIODS),
      title: z.string(),
      top: z.array(trackSummarySchema),
    }),
  }),
]);
export type HomeItem = z.infer<typeof homeItemSchema>;

export const homeFeedSectionSchema = z.object({
  /** home_layout_sections.id yoki standart bo'lim kaliti. */
  id: z.string(),
  type: z.enum(HOME_SECTION_TYPES),
  title: z.string(),
  layout: z.enum(['carousel', 'grid', 'hero', 'list']),
  link: z.string().nullable(),
  items: z.array(homeItemSchema),
});
export type HomeFeedSection = z.infer<typeof homeFeedSectionSchema>;

export const homePremiereSchema = z.object({
  album: albumSummarySchema,
  /** Web: `tagline`, mobil: `headline` (bir xil qiymat). */
  tagline: z.string(),
  headline: z.string(),
  description: z.string(),
});

/**
 * Admin sozlagan ko'rinish tartibi; `null` — sozlanmagan, klient o'zining odatiy tartibida chizadi.
 * `sectionId` — `sections` dagi bo'lim; `null` — admin bu turni ro'yxatga umuman qo'shmagan (yashirmagan ham),
 * shuning uchun u oxirida odatiy ko'rinishda qoladi. `title: null` — klientning standart sarlavhasi.
 */
export const homeBlocksSchema = z
  .array(
    z.object({
      type: z.enum(HOME_SECTION_TYPES),
      sectionId: z.string().nullable(),
      title: z.string().nullable(),
    }),
  )
  .nullable();
export type HomeBlocks = z.infer<typeof homeBlocksSchema>;

/**
 * `GET /home` javobi. `sections` — admin sozlagan tartib (asosiy). Yuqori darajadagi maydonlar
 * (premiere, trending ...) — mavjud web/mobil ekranlar uchun moslik qatlami.
 */
export const homeFeedSchema = z.object({
  locale: z.enum(LOCALES),
  premiere: homePremiereSchema.nullable(),
  trending: z.array(trackSummarySchema),
  newReleases: z.array(albumSummarySchema),
  collections: z.array(collectionSummarySchema),
  popularArtists: z.array(artistSummarySchema),
  genres: z.array(discoveryGenreSchema),
  sections: z.array(homeFeedSectionSchema),
  /** Faol bannerlar (til va hududga mos). Admin "Bannerlar" bo'limini yashirsa — bo'sh. */
  banners: z.array(homeBannerItemSchema),
  blocks: homeBlocksSchema,
});
export type HomeFeed = z.infer<typeof homeFeedSchema>;

// ---------- Tavsiyalar va radio ----------
export const recommendationsSchema = z.object({
  /** false — foydalanuvchi shaxsiy tavsiyalarni o'chirgan: `forYou` va `becauseYouListened` bo'sh. */
  personalized: z.boolean().default(true),
  forYou: z.array(trackSummarySchema),
  becauseYouListened: z.array(
    z.object({ seed: trackSummarySchema, tracks: z.array(trackSummarySchema) }),
  ),
  newFromFollowed: z.array(albumSummarySchema),
});
export type Recommendations = z.infer<typeof recommendationsSchema>;

/** Radio urug'i — albom ham (bepul "To'lqin" dvigateli; `WAVE_SEED_TYPES` bilan bir xil). */
export const RADIO_SEED_TYPES = ['track', 'artist', 'album'] as const;
export type RadioSeedType = (typeof RADIO_SEED_TYPES)[number];
export const startRadioSchema = z.object({
  seedType: z.enum(RADIO_SEED_TYPES),
  seedId: uuid,
  limit: z.number().int().min(1).max(50).default(20),
});
export type StartRadio = z.infer<typeof startRadioSchema>;
export const radioNextQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export const radioBatchSchema = z.object({
  sessionId: z.string(),
  seed: z.object({ type: z.enum(RADIO_SEED_TYPES), id: uuid, title: z.string() }),
  tracks: z.array(trackSummarySchema),
});
export type RadioBatch = z.infer<typeof radioBatchSchema>;

// ---------- Artist sahifasi qo'shimchalari ----------
export const artistDiscographySchema = z.object({
  albums: z.array(albumSummarySchema),
  singles: z.array(albumSummarySchema),
  eps: z.array(albumSummarySchema),
  compilations: z.array(albumSummarySchema),
  /** Artist asosiy ijrochi bo'lmagan (featured/remixer yoki boshqa artist relizi) relizlar. */
  appearsOn: z.array(albumSummarySchema),
});
export type ArtistDiscography = z.infer<typeof artistDiscographySchema>;

export const artistTopTracksSchema = z.object({
  monthlyListeners: z.number().int(),
  tracks: z.array(trackSummarySchema),
});
export const relatedArtistsSchema = z.object({ artists: z.array(artistSummarySchema) });

// ---------- Qo'shiq matni ----------
export const lyricsQuerySchema = z.object({
  lang: z
    .string()
    .regex(/^[A-Za-z]{2,3}(-[A-Za-z]{4})?$/)
    .optional(),
});
export const lyricsLineSchema = z.object({
  timeMs: z.number().int().nonnegative().nullable(),
  text: z.string(),
});
export const trackLyricsSchema = z.object({
  trackId: uuid,
  language: z.string(),
  availableLanguages: z.array(z.string()),
  synced: z.boolean(),
  /** Sinxron bo'lsa vaqtli qatorlar; aks holda oddiy matn qatorlari (`timeMs: null`). */
  lines: z.array(lyricsLineSchema),
  plain: z.string().nullable(),
  /** Asl LRC (sinxron bo'lsa). */
  lrc: z.string().nullable(),
});
export type TrackLyrics = z.infer<typeof trackLyricsSchema>;

// ---------- Worker vazifalari (BullMQ) ----------
/**
 * Navbat `search-index`: katalog o'zgarganda Meilisearch indekslarini yangilash.
 * Producer — API (`SearchIndexProducer`), consumer — worker. Ishlov berish: API'dagi `discovery-cli job '<json>'`
 * yoki `SearchIndexService.handleJob()` (bir xil mantiq). Job nomi `index`, jobId — `defaultJobId` (contracts/worker-jobs).
 */
export const SEARCH_INDEX_QUEUE = 'search-index' as const;
export const SEARCH_ENTITIES = ['track', 'album', 'artist', 'playlist', 'video'] as const;
export type SearchEntity = (typeof SEARCH_ENTITIES)[number];

/** Berilgan yozuvlarni DB'dan qayta o'qib indeksga yozadi (ko'rinmas bo'lib qolganlari o'chiriladi). */
export const searchIndexUpsertJobSchema = z.object({
  op: z.literal('upsert'),
  entity: z.enum(SEARCH_ENTITIES),
  ids: z.array(uuid).min(1).max(500),
});
export const searchIndexDeleteJobSchema = z.object({
  op: z.literal('delete'),
  entity: z.enum(SEARCH_ENTITIES),
  ids: z.array(uuid).min(1).max(500),
});
/** To'liq qayta indekslash (bitta yoki barcha ob'ektlar). */
export const searchIndexReindexJobSchema = z.object({
  op: z.literal('reindex'),
  entity: z.enum(SEARCH_ENTITIES).optional(),
});
export const searchIndexJobSchema = z.discriminatedUnion('op', [
  searchIndexUpsertJobSchema,
  searchIndexDeleteJobSchema,
  searchIndexReindexJobSchema,
]);
export type SearchIndexJob = z.infer<typeof searchIndexJobSchema>;

/**
 * Navbat `discovery`: rejali hisob-kitoblar (worker cron bilan qo'yadi).
 * - `charts.build` — har kuni 00:30 Asia/Tashkent (kunlik), dushanba (haftalik), oyning 1-kuni (oylik)
 * - `recs.neighbours` — har kecha (co-occurrence qo'shnilar → Redis)
 * - `recs.discover_weekly` — dushanba ertalab
 * - `artists.monthly_listeners` — har kecha (28 kunlik noyob tinglovchilar → artists.monthly_listeners)
 * - `cache.invalidate` — tag'lar bo'yicha kesh versiyasini oshirish
 */
export const DISCOVERY_QUEUE = 'discovery' as const;
export { isoDateSchema as discoveryIsoDateSchema };
export const chartsBuildJobSchema = z.object({
  type: z.literal('charts.build'),
  period: z.enum(CHART_PERIODS),
  /** Davr ichidagi sana (YYYY-MM-DD, UTC). Bo'lmasa — oxirgi to'liq davr. */
  date: isoDateSchema.optional(),
});
export const recsNeighboursJobSchema = z.object({
  type: z.literal('recs.neighbours'),
  days: z.number().int().min(1).max(180).optional(),
});
export const recsDiscoverWeeklyJobSchema = z.object({
  type: z.literal('recs.discover_weekly'),
  userIds: z.array(uuid).max(1000).optional(),
});
export const artistsMonthlyListenersJobSchema = z.object({
  type: z.literal('artists.monthly_listeners'),
});
export const cacheInvalidateJobSchema = z.object({
  type: z.literal('cache.invalidate'),
  tags: z.array(z.string().max(120)).min(1).max(100),
});
export const discoveryJobSchema = z.discriminatedUnion('type', [
  chartsBuildJobSchema,
  recsNeighboursJobSchema,
  recsDiscoverWeeklyJobSchema,
  artistsMonthlyListenersJobSchema,
  cacheInvalidateJobSchema,
]);
export type DiscoveryJob = z.infer<typeof discoveryJobSchema>;

/** Kesh tag'lari (Redis versiyalash). Boshqa modullar kontent o'zgarganda shularni bekor qiladi. */
export const DISCOVERY_CACHE_TAGS = {
  catalog: 'catalog',
  home: 'home',
  genres: 'genres',
  charts: 'charts',
  collections: 'collections',
  /** Qidiruv natijalari keshi (60 s). Har qanday katalog o'zgarishida bekor qilinadi. */
  search: 'search',
  lyrics: (trackId: string) => `lyrics:${trackId}`,
  /** Obyekt teglari: tafsilot sahifalari (`/tracks/:id`, `/albums/:id`, `/artists/:id`) shular bilan keshlanadi. */
  track: (trackId: string) => `track:${trackId}`,
  album: (albumId: string) => `album:${albumId}`,
  artist: (artistId: string) => `artist:${artistId}`,
  /** Pleylist elementlari (boshqalar ko'radigan sahifa keshi). */
  playlist: (playlistId: string) => `playlist:${playlistId}`,
  /** Janr/kayfiyat sahifalari (`/genres/:id`, `/moods/:id`) — ko'rinish o'zgarishida obyekt bo'yicha bekor qilinadi. */
  genre: (genreId: string) => `genre:${genreId}`,
  mood: (moodId: string) => `mood:${moodId}`,
} as const;
