import { Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  CHART_PERIODS,
  DISCOVERY_CACHE_TAGS,
  homeSectionConfigJsonSchema,
  type ChartPeriod,
  type HomeBannerItem,
  type HomeFeed,
  type HomeFeedSection,
  type HomeItem,
  type HomeSectionConfigJson,
  type HomeSectionType,
  type Locale,
  type TrackSummary,
} from '@zornavo/shared';
import { ChartsService } from '../../charts/charts.service';
import { PrismaService } from '../../prisma/prisma.service';
import { PopularityService } from '../../recommendations/popularity.service';
import { RecommendationsService } from '../../recommendations/recommendations.service';
import { SettingsService } from '../../settings/settings.service';
import { ArtistExtrasService } from '../artists/artist-extras.service';
import { PLAYABLE_VIDEO_WHERE } from '../../media-extras/video-lifecycle';
import { VideosReadService } from '../../media-extras/videos-read.service';
import { CatalogReadService, PLAYLIST_INCLUDE, pickI18n } from '../common/catalog-read.service';
import { DiscoveryCacheService } from '../common/discovery-cache.service';
import type { Viewer } from '../common/viewer';
import { GenresService } from '../genres/genres.service';

/** Bo'lim nomi admin bermagan bo'lsa (4 til). */
const DEFAULT_TITLES: Record<HomeSectionType, Record<Locale, string>> = {
  hero_banner: {
    'uz-Latn': 'Tavsiya etamiz',
    'uz-Cyrl': 'Тавсия этамиз',
    ru: 'Рекомендуем',
    en: 'Featured',
  },
  premieres: {
    'uz-Latn': 'Premyeralar',
    'uz-Cyrl': 'Премьералар',
    ru: 'Премьеры',
    en: 'Premieres',
  },
  trending: { 'uz-Latn': 'Trendlar', 'uz-Cyrl': 'Трендлар', ru: 'В тренде', en: 'Trending' },
  new_releases: {
    'uz-Latn': 'Yangi relizlar',
    'uz-Cyrl': 'Янги релизлар',
    ru: 'Новые релизы',
    en: 'New releases',
  },
  recommendations: {
    'uz-Latn': 'Siz uchun',
    'uz-Cyrl': 'Сиз учун',
    ru: 'Для вас',
    en: 'Made for you',
  },
  editorial_playlists: {
    'uz-Latn': 'Toʻplamlar',
    'uz-Cyrl': 'Тўпламлар',
    ru: 'Подборки',
    en: 'Playlists',
  },
  charts: { 'uz-Latn': 'Chartlar', 'uz-Cyrl': 'Чартлар', ru: 'Чарты', en: 'Charts' },
  genres: { 'uz-Latn': 'Janrlar', 'uz-Cyrl': 'Жанрлар', ru: 'Жанры', en: 'Genres' },
  moods: { 'uz-Latn': 'Kayfiyatlar', 'uz-Cyrl': 'Кайфиятлар', ru: 'Настроения', en: 'Moods' },
  artists: {
    'uz-Latn': 'Mashhur artistlar',
    'uz-Cyrl': 'Машҳур артистлар',
    ru: 'Популярные артисты',
    en: 'Popular artists',
  },
  videos: { 'uz-Latn': 'Kliplar', 'uz-Cyrl': 'Клиплар', ru: 'Клипы', en: 'Videos' },
  custom: { 'uz-Latn': 'Tanlov', 'uz-Cyrl': 'Танлов', ru: 'Подборка', en: 'Selection' },
};
const CHART_TITLES: Record<ChartPeriod, Record<Locale, string>> = {
  daily: { 'uz-Latn': 'Kunlik top', 'uz-Cyrl': 'Кунлик топ', ru: 'Топ дня', en: 'Daily top' },
  weekly: {
    'uz-Latn': 'Haftalik top',
    'uz-Cyrl': 'Ҳафталик топ',
    ru: 'Топ недели',
    en: 'Weekly top',
  },
  monthly: { 'uz-Latn': 'Oylik top', 'uz-Cyrl': 'Ойлик топ', ru: 'Топ месяца', en: 'Monthly top' },
};

type SectionDef = {
  id: string;
  type: HomeSectionType;
  titleI18n: unknown;
  config: HomeSectionConfigJson;
};

/** `config` dagi muharrir maydonlari (buzilgan qiymat — sozlanmagan deb olinadi). */
function editorConfig(config: unknown): {
  locales?: string[];
  order?: Record<string, number>;
} {
  const c = (config ?? {}) as { locales?: unknown; order?: unknown };
  return {
    locales: Array.isArray(c.locales) ? (c.locales as string[]) : undefined,
    order: c.order && typeof c.order === 'object' ? (c.order as Record<string, number>) : undefined,
  };
}

const defaultLayout = (t: HomeSectionType): HomeFeedSection['layout'] =>
  t === 'hero_banner'
    ? 'hero'
    : t === 'genres' || t === 'moods' || t === 'charts'
      ? 'grid'
      : 'carousel';

/**
 * Bosh sahifa: admin sozlagan `home_layout_sections` (til, platforma, ko'rsatish oynasi bo'yicha) asosida
 * bo'limlar; bo'sh bo'lsa `home_config.defaultLayout`. Shaxsiy bo'lmagan qism Redis'da keshlanadi
 * (til × platforma × hudud × explicit), keyin foydalanuvchi uchun tavsiyalar va `liked` belgilari qo'shiladi.
 */
@Injectable()
export class HomeService {
  private readonly logger = new Logger(HomeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly read: CatalogReadService,
    private readonly cache: DiscoveryCacheService,
    private readonly settings: SettingsService,
    private readonly popularity: PopularityService,
    private readonly recs: RecommendationsService,
    private readonly charts: ChartsService,
    private readonly genres: GenresService,
    private readonly artists: ArtistExtrasService,
    private readonly videos: VideosReadService,
  ) {}

  private async layout(
    viewer: Viewer,
    now: Date,
  ): Promise<{ defs: SectionDef[]; rest: HomeSectionType[] | null }> {
    const all = await this.prisma.homeLayoutSection.findMany({
      where: {
        AND: [
          { isActive: true },
          { OR: [{ locale: null }, { locale: viewer.locale }] },
          { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
          { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
        ],
      },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
    });
    // Admin panel tillar ro'yxati va har til uchun tartibni `config` ichida saqlaydi (`EditorialService`).
    const forLocale = all
      .map((r) => ({ r, ...editorConfig(r.config) }))
      .filter((x) => !x.locales?.length || x.locales.includes(viewer.locale))
      .sort(
        (a, b) =>
          (a.order?.[viewer.locale] ?? a.r.position) - (b.order?.[viewer.locale] ?? b.r.position),
      )
      .map((x) => x.r);
    // Platforma: bo'sh (yoki NULL) — hammasi; aks holda faqat ko'rsatilgan platformalar (platforma noma'lum bo'lsa — ko'rsatilmaydi).
    const rows = forLocale.filter(
      (r) =>
        !r.platforms?.length ||
        (viewer.platform !== undefined && r.platforms.includes(viewer.platform)),
    );
    const { defaultLayout: types } = await this.settings.get('home_config');
    // Yashirilganlari ham: admin o'chirib qo'ygan tur "sozlanmagan" hisoblanib qaytib chiqmasin.
    const known = await this.prisma.homeLayoutSection.findMany({
      select: { type: true, isActive: true },
    });
    if (known.some((k) => k.isActive)) {
      const defs = rows.map((r) => {
        const parsed = homeSectionConfigJsonSchema.safeParse(r.config ?? {});
        if (!parsed.success)
          this.logger.warn(
            { sectionId: r.id },
            "home_layout_sections.config noto'g'ri — standart sozlama",
          );
        return {
          id: r.id,
          type: r.type,
          titleI18n: r.titleI18n,
          config: parsed.success ? parsed.data : {},
        };
      });
      // `videos` standart ro'yxatda yo'q (klient kliplarni o'zi so'raydi), lekin tartibda o'rni bo'lsin.
      const all = [...new Set<HomeSectionType>([...types, 'videos'])];
      return { defs, rest: all.filter((t) => !known.some((k) => k.type === t)) };
    }
    return {
      defs: types.map((type) => ({ id: type, type, titleI18n: null, config: {} })),
      rest: null,
    };
  }

  async home(viewer: Viewer): Promise<HomeFeed> {
    const now = new Date();
    const { recLimits, ...base } = await this.cache.wrap(
      `home:${viewer.locale}:${viewer.platform ?? '-'}:${viewer.country}:${viewer.hideExplicit ? 1 : 0}`,
      [
        DISCOVERY_CACHE_TAGS.home,
        DISCOVERY_CACHE_TAGS.catalog,
        DISCOVERY_CACHE_TAGS.charts,
        DISCOVERY_CACHE_TAGS.collections,
        DISCOVERY_CACHE_TAGS.genres,
      ],
      60,
      () => this.build({ ...viewer, userId: undefined }, now),
    );
    // Shaxsiy qism: tavsiyalar bo'limi va liked belgilari.
    const sections: HomeFeedSection[] = [];
    for (const s of base.sections) {
      if (s.type === 'recommendations') {
        if (!viewer.userId) continue;
        const limit = recLimits[s.id] ?? (await this.settings.get('home_config')).defaultLimit;
        const tracks = await this.recs.forYou(viewer, limit);
        if (tracks.length)
          sections.push({ ...s, items: tracks.map((track) => ({ kind: 'track', track })) });
        continue;
      }
      sections.push(s);
    }
    if (!viewer.userId) return { ...base, sections };
    const allTracks = [
      ...base.trending,
      ...sections.flatMap((s) =>
        s.items.flatMap((i) =>
          i.kind === 'track' ? [i.track] : i.kind === 'chart' ? i.chart.top : [],
        ),
      ),
    ];
    const liked = await this.read.likedSet(viewer.userId, [...new Set(allTracks.map((t) => t.id))]);
    const mark = (t: TrackSummary): TrackSummary => ({ ...t, liked: liked?.has(t.id) ?? false });
    return {
      ...base,
      trending: base.trending.map(mark),
      sections: sections.map((s) => ({
        ...s,
        items: s.items.map((i): HomeItem =>
          i.kind === 'track'
            ? { kind: 'track', track: mark(i.track) }
            : i.kind === 'chart'
              ? { kind: 'chart', chart: { ...i.chart, top: i.chart.top.map(mark) } }
              : i,
        ),
      })),
    };
  }

  /** Keshlanadigan (shaxsiy bo'lmagan) bosh sahifa. `recommendations` bo'limi — joy egallovchi (bo'sh). */
  private async build(
    viewer: Viewer,
    now: Date,
  ): Promise<HomeFeed & { recLimits: Record<string, number> }> {
    const { defaultLimit } = await this.settings.get('home_config');
    const { defs, rest } = await this.layout(viewer, now);
    const sections: HomeFeedSection[] = [];
    let premiere: HomeFeed['premiere'] = null;
    const recLimits: Record<string, number> = {};
    for (const def of defs) {
      const limit = def.config.limit ?? defaultLimit;
      let items: HomeItem[] = [];
      try {
        items = await this.sectionItems(def, limit, viewer, now);
      } catch (err) {
        // Bitta bo'lim xatosi butun bosh sahifani yiqitmasin.
        this.logger.error(
          { err, sectionId: def.id, type: def.type },
          "Bosh sahifa bo'limi qurilmadi",
        );
        continue;
      }
      if (def.type === 'premieres' && !premiere) {
        premiere = await this.premiereFrom(viewer, now);
      }
      if (!items.length && def.type !== 'recommendations') continue;
      sections.push({
        id: def.id,
        type: def.type,
        title: pickI18n(def.titleI18n, viewer.locale, DEFAULT_TITLES[def.type][viewer.locale]),
        layout: def.config.layout ?? defaultLayout(def.type),
        link: def.config.link ?? null,
        items: def.type === 'recommendations' ? [] : items,
      });
      if (def.type === 'recommendations') recLimits[def.id] = limit;
    }
    const pick = <K extends HomeItem['kind']>(type: HomeSectionType, kind: K) =>
      sections
        .find((s) => s.type === type)
        ?.items.filter((i): i is Extract<HomeItem, { kind: K }> => i.kind === kind) ?? [];
    const configuredBanners = pick('hero_banner', 'banner').map((i) => i.banner);
    // Admin tartib tuzgan, lekin "Bannerlar" bo'limini qo'shmagan — bannerlar baribir ko'rinadi (yashirilsa — yo'q).
    const banners =
      configuredBanners.length || !rest?.includes('hero_banner')
        ? configuredBanners
        : (await this.banners(['hero', 'banner'], defaultLimit, viewer, now)).flatMap((i) =>
            i.kind === 'banner' ? [i.banner] : [],
          );
    const blocks: HomeFeed['blocks'] = rest && [
      ...(rest.includes('hero_banner')
        ? [{ type: 'hero_banner' as const, sectionId: null, title: null }]
        : []),
      ...sections.map((s) => {
        // Faqat shu tildagi nom: tarjimasi yozilmagan bo'lsa boshqa tildagisi emas, standart sarlavha chiqadi.
        const own = defs.find((d) => d.id === s.id)?.titleI18n as
          Partial<Record<string, string>> | null | undefined;
        return { type: s.type, sectionId: s.id, title: own?.[viewer.locale]?.trim() || null };
      }),
      ...rest
        .filter((type) => type !== 'hero_banner')
        .map((type) => ({ type, sectionId: null, title: null })),
    ];
    // Moslik maydonlari: layoutda bo'lmasa ham mavjud ekranlar bo'sh qolmasin.
    const trending = pick('trending', 'track').map((i) => i.track);
    const newReleases = pick('new_releases', 'album').map((i) => i.album);
    const collections = pick('editorial_playlists', 'playlist').map((i) => i.playlist);
    const popularArtists = pick('artists', 'artist').map((i) => i.artist);
    const genres = pick('genres', 'genre').map((i) => i.genre);
    return {
      locale: viewer.locale,
      premiere:
        premiere ??
        (defs.some((d) => d.type === 'premieres') ? null : await this.premiereFrom(viewer, now)),
      trending: trending.length
        ? trending
        : await this.popularity.popularTracks({ days: 7, limit: defaultLimit }, viewer),
      newReleases: newReleases.length
        ? newReleases
        : await this.read.albums({}, viewer, { take: defaultLimit }),
      collections: collections.length ? collections : await this.editorial(defaultLimit, viewer),
      popularArtists: popularArtists.length
        ? popularArtists
        : await this.artists.popularArtists(defaultLimit),
      genres: genres.length ? genres : await this.genres.genres(viewer),
      sections,
      banners,
      blocks,
      recLimits,
    };
  }

  private async editorial(limit: number, viewer: Viewer, genreId?: string) {
    const rows = await this.prisma.playlist.findMany({
      where: { AND: [this.read.editorialCollectionWhere(), genreId ? { genreId } : {}] },
      orderBy: [{ isFeatured: 'desc' }, { sortOrder: 'asc' }, { likeCount: 'desc' }, { id: 'asc' }],
      take: limit,
      include: PLAYLIST_INCLUDE,
    });
    return rows.map((p) => this.read.toCollection(p, viewer.locale));
  }

  private featuredWhere(
    slot: string | string[],
    viewer: Viewer,
    now: Date,
  ): Prisma.FeaturedItemWhereInput {
    return {
      slot: typeof slot === 'string' ? slot : { in: slot },
      startsAt: { lte: now },
      AND: [
        { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
        { OR: [{ locale: null }, { locale: viewer.locale }] },
      ],
    };
  }

  private async premiereFrom(viewer: Viewer, now: Date): Promise<HomeFeed['premiere']> {
    const rows = await this.prisma.featuredItem.findMany({
      where: { ...this.featuredWhere('premiere', viewer, now), targetType: 'album' },
      orderBy: [{ position: 'asc' }, { startsAt: 'desc' }],
      take: 5,
    });
    for (const r of rows) {
      const [album] = await this.read.albumsByIds([r.targetId], viewer);
      if (!album) continue;
      const tagline = pickI18n(r.titleI18n, viewer.locale, album.title);
      return {
        album,
        tagline,
        headline: tagline,
        description: pickI18n(
          r.subtitleI18n,
          viewer.locale,
          album.artists.map((a) => a.name).join(', '),
        ),
      };
    }
    return null;
  }

  private async banners(
    slot: string | string[],
    limit: number,
    viewer: Viewer,
    now: Date,
  ): Promise<HomeItem[]> {
    const rows = await this.prisma.featuredItem.findMany({
      where: this.featuredWhere(slot, viewer, now),
      orderBy: [{ position: 'asc' }, { startsAt: 'desc' }],
      take: limit * 2,
    });
    const images = new Map(
      (
        await this.prisma.mediaAsset.findMany({
          where: { id: { in: rows.flatMap((r) => (r.imageAssetId ? [r.imageAssetId] : [])) } },
          select: { id: true, storageKey: true },
        })
      ).map((m) => [m.id, m.storageKey]),
    );
    const out: HomeItem[] = [];
    for (const r of rows) {
      if (out.length >= limit) break;
      // Admin banneri qaysi tilda sarlavhaga ega bo'lsa, faqat o'sha tillarda ko'rinadi.
      const titles = (r.titleI18n ?? {}) as Partial<Record<string, string>>;
      if (r.slot === 'banner' && Object.values(titles).some(Boolean) && !titles[viewer.locale])
        continue;
      // Maqsad ko'rinmasa (o'chirilgan, hududda yopiq, explicit) — banner ko'rsatilmaydi.
      let title: string | null = null;
      let subtitle: string | null = null;
      let fallbackImage: string | null = null;
      if (r.targetType === 'track') {
        const [t] = await this.read.tracksByIds([r.targetId], viewer);
        if (!t) continue;
        title = t.title;
        subtitle = t.artists.map((a) => a.name).join(', ');
        fallbackImage = t.coverUrl;
      } else if (r.targetType === 'album') {
        const [a] = await this.read.albumsByIds([r.targetId], viewer);
        if (!a) continue;
        title = a.title;
        subtitle = a.artists.map((x) => x.name).join(', ');
        fallbackImage = a.coverUrl;
      } else if (r.targetType === 'artist') {
        const [a] = await this.read.artistsByIds([r.targetId]);
        if (!a) continue;
        title = a.name;
        fallbackImage = a.avatarUrl;
      } else if (r.targetType === 'playlist') {
        const [p] = await this.read.collectionsByIds([r.targetId], viewer.locale);
        if (!p) continue;
        title = p.title;
        fallbackImage = p.coverUrl;
      } else {
        const v = await this.prisma.video.findFirst({
          where: {
            id: r.targetId,
            deletedAt: null,
            status: 'published',
            ...PLAYABLE_VIDEO_WHERE,
          },
          select: { title: true },
        });
        if (!v) continue;
        title = v.title;
      }
      const banner: HomeBannerItem = {
        id: r.id,
        title: pickI18n(r.titleI18n, viewer.locale, title ?? ''),
        subtitle: (r.subtitleI18n && pickI18n(r.subtitleI18n, viewer.locale, '')) || subtitle,
        imageUrl:
          (r.imageAssetId ? this.read.url(images.get(r.imageAssetId)) : null) ?? fallbackImage,
        target: { type: r.targetType, id: r.targetId },
        link: null,
      };
      out.push({ kind: 'banner', banner });
    }
    return out;
  }

  private async sectionItems(
    def: SectionDef,
    limit: number,
    viewer: Viewer,
    now: Date,
  ): Promise<HomeItem[]> {
    const c = def.config;
    switch (def.type) {
      case 'hero_banner':
        return this.banners(c.slot ?? ['hero', 'banner'], limit, viewer, now);
      case 'premieres': {
        const rows = await this.prisma.featuredItem.findMany({
          where: {
            ...this.featuredWhere(c.slot ?? 'premiere', viewer, now),
            targetType: { in: ['album', 'track'] },
          },
          orderBy: [{ position: 'asc' }, { startsAt: 'desc' }],
          take: limit * 2,
        });
        const albums = new Map(
          (
            await this.read.albumsByIds(
              rows.filter((r) => r.targetType === 'album').map((r) => r.targetId),
              viewer,
            )
          ).map((a) => [a.id, a]),
        );
        const tracks = new Map(
          (
            await this.read.tracksByIds(
              rows.filter((r) => r.targetType === 'track').map((r) => r.targetId),
              viewer,
            )
          ).map((t) => [t.id, t]),
        );
        return rows
          .flatMap((r): HomeItem[] => {
            const a = albums.get(r.targetId);
            if (a) return [{ kind: 'album', album: a }];
            const t = tracks.get(r.targetId);
            return t ? [{ kind: 'track', track: t }] : [];
          })
          .slice(0, limit);
      }
      case 'trending': {
        const { trendingDays } = await this.settings.get('home_config');
        const tracks = c.trackIds?.length
          ? await this.read.tracksByIds(c.trackIds, viewer)
          : await this.popularity.popularTracks(
              { days: trendingDays, limit, genreId: c.genreId },
              viewer,
            );
        return tracks.slice(0, limit).map((track) => ({ kind: 'track', track }));
      }
      case 'new_releases': {
        const albums = c.albumIds?.length
          ? await this.read.albumsByIds(c.albumIds, viewer)
          : await this.read.albums(c.genreId ? { genreId: c.genreId } : {}, viewer, {
              take: limit,
            });
        return albums.slice(0, limit).map((album) => ({ kind: 'album', album }));
      }
      case 'recommendations':
        return [];
      case 'editorial_playlists': {
        const list = c.playlistIds?.length
          ? await this.read.collectionsByIds(c.playlistIds, viewer.locale)
          : await this.editorial(limit, viewer, c.genreId);
        return list.slice(0, limit).map((playlist) => ({ kind: 'playlist', playlist }));
      }
      case 'charts': {
        const periods: readonly ChartPeriod[] = c.chartPeriod ? [c.chartPeriod] : CHART_PERIODS;
        const items: HomeItem[] = [];
        for (const period of periods) {
          const chart = await this.charts.get(period, { type: 'tracks', limit: 10 }, viewer);
          if (chart.items.length) {
            items.push({
              kind: 'chart',
              chart: {
                period,
                title: CHART_TITLES[period][viewer.locale],
                top: chart.items.map((i) => i.track!).slice(0, 10),
              },
            });
          }
        }
        return items;
      }
      case 'genres':
        return (await this.genres.genres(viewer, c.genreIds?.length ? c.genreIds : undefined))
          .slice(0, c.genreIds?.length ? undefined : Math.max(limit, 24))
          .map((genre) => ({ kind: 'genre', genre }));
      case 'moods':
        return (await this.genres.moods(viewer, c.moodIds?.length ? c.moodIds : undefined))
          .slice(0, c.moodIds?.length ? undefined : Math.max(limit, 24))
          .map((mood) => ({ kind: 'mood', mood }));
      case 'artists':
        return (await this.artists.popularArtists(limit, c.artistIds))
          .slice(0, limit)
          .map((artist) => ({ kind: 'artist', artist }));
      case 'videos':
        return (await this.videos.forHome(viewer, limit, c.videoIds)).map((video) => ({
          kind: 'video',
          video,
        }));
      case 'custom': {
        const [tracks, albums, playlists, artists] = await Promise.all([
          this.read.tracksByIds(c.trackIds ?? [], viewer),
          this.read.albumsByIds(c.albumIds ?? [], viewer),
          this.read.collectionsByIds(c.playlistIds ?? [], viewer.locale),
          this.read.artistsByIds(c.artistIds ?? []),
        ]);
        const items: HomeItem[] = [
          ...tracks.map((track) => ({ kind: 'track' as const, track })),
          ...albums.map((album) => ({ kind: 'album' as const, album })),
          ...playlists.map((playlist) => ({ kind: 'playlist' as const, playlist })),
          ...artists.map((artist) => ({ kind: 'artist' as const, artist })),
        ];
        if (!items.length && c.slot) return this.banners(c.slot, limit, viewer, now);
        return items.slice(0, limit);
      }
    }
  }
}
