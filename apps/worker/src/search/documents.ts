import type { Prisma } from '@prisma/client';
import type { SearchEntityType } from '@zornavo/shared';
import type { PrismaService } from '../../../api/src/prisma/prisma.service';

/**
 * Qidiruv indeksi hujjatlari. Har bir tur uchun: Meilisearch indeksi, "ommaga ko'rinadi" sharti (faqat shular
 * indeksda), hujjat tuzilishi va indeks sozlamalari. Rasm maydonlari — CDN kaliti (`*Key`), klient
 * `CDN_PUBLIC_URL` bilan birlashtiradi.
 */
export type SearchDoc = Record<string, unknown> & { id: string };

const i18nValues = (j: unknown): string[] =>
  j && typeof j === 'object' && !Array.isArray(j) ? Object.values(j as Record<string, unknown>).filter((v): v is string => typeof v === 'string') : [];
const ts = (d: Date | null | undefined) => (d ? Math.floor(d.getTime() / 1000) : null);

const releasedNow = (now: Date) => ({ OR: [{ releaseAt: null }, { releaseAt: { lte: now } }] });

const COMMON_RANKING = ['words', 'typo', 'proximity', 'attribute', 'sort', 'exactness'];

export interface EntityDef {
  index: string;
  settings: Record<string, unknown>;
  /** Berilgan id'lar uchun hujjatlar (ko'rinmaydiganlari natijada yo'q — indeksdan o'chiriladi). */
  load(prisma: PrismaService, ids: string[], now: Date): Promise<SearchDoc[]>;
  /** Barcha ko'rinadigan id'lar (keyset sahifalash). */
  pageIds(prisma: PrismaService, afterId: string | null, take: number, now: Date): Promise<string[]>;
  /** `since` dan keyin o'zgargan (yoki reliz vaqti kelgan) yozuvlar. */
  changed(prisma: PrismaService, since: Date, now: Date, take: number): Promise<{ id: string; updatedAt: Date }[]>;
}

const artistNames = (rows: { artist: { name: string; id: string } }[]) => ({ artists: rows.map((r) => r.artist.name), artistIds: rows.map((r) => r.artist.id) });

const trackWhere = (now: Date): Prisma.TrackWhereInput => ({ status: 'published', deletedAt: null, takenDownAt: null, ...releasedNow(now) });
const albumWhere = (now: Date): Prisma.AlbumWhereInput => ({ status: 'published', deletedAt: null, takenDownAt: null, ...releasedNow(now) });
const artistWhere: Prisma.ArtistWhereInput = { status: 'active', deletedAt: null };
const labelWhere: Prisma.LabelWhereInput = { status: 'active', deletedAt: null };
const videoWhere = (now: Date): Prisma.VideoWhereInput => ({ status: 'published', deletedAt: null, takenDownAt: null, ...releasedNow(now) });
const playlistWhere = (now: Date): Prisma.PlaylistWhereInput => ({
  deletedAt: null,
  OR: [
    { kind: 'user', visibility: 'public' },
    { kind: { in: ['editorial', 'system'] }, editorialStatus: 'published', OR: [{ publishAt: null }, { publishAt: { lte: now } }] },
  ],
});

export const ENTITY_DEFS: Record<SearchEntityType, EntityDef> = {
  track: {
    index: 'tracks',
    settings: {
      searchableAttributes: ['title', 'titleAlt', 'artists', 'version', 'albumTitle', 'isrc'],
      filterableAttributes: ['artistIds', 'genreId', 'explicit', 'language', 'albumId'],
      sortableAttributes: ['playCount', 'publishedAt'],
      rankingRules: [...COMMON_RANKING, 'playCount:desc'],
    },
    async load(prisma, ids, now) {
      const rows = await prisma.track.findMany({
        where: { id: { in: ids }, ...trackWhere(now) },
        select: {
          id: true, slug: true, title: true, titleI18n: true, version: true, isrc: true, durationMs: true, explicit: true, language: true, genreId: true, playCount: true, publishedAt: true,
          cover: { select: { storageKey: true } },
          artists: { orderBy: { position: 'asc' }, select: { artist: { select: { id: true, name: true } } } },
          releaseTracks: { take: 1, select: { album: { select: { id: true, title: true, cover: { select: { storageKey: true } } } } } },
        },
      });
      return rows.map((t) => {
        const album = t.releaseTracks[0]?.album;
        return {
          id: t.id, slug: t.slug, title: t.title, titleAlt: i18nValues(t.titleI18n), version: t.version, isrc: t.isrc, durationMs: t.durationMs, explicit: t.explicit,
          language: t.language, genreId: t.genreId, playCount: Number(t.playCount), publishedAt: ts(t.publishedAt),
          coverKey: t.cover?.storageKey ?? album?.cover?.storageKey ?? null, albumId: album?.id ?? null, albumTitle: album?.title ?? null, ...artistNames(t.artists),
        };
      });
    },
    async pageIds(prisma, afterId, take, now) {
      return (await prisma.track.findMany({ where: { ...trackWhere(now), ...(afterId ? { id: { gt: afterId } } : {}) }, select: { id: true }, orderBy: { id: 'asc' }, take })).map((r) => r.id);
    },
    async changed(prisma, since, now, take) {
      return prisma.track.findMany({
        where: { OR: [{ updatedAt: { gt: since } }, { releaseAt: { gt: since, lte: now } }] },
        select: { id: true, updatedAt: true },
        orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
        take,
      });
    },
  },
  album: {
    index: 'albums',
    settings: {
      searchableAttributes: ['title', 'titleAlt', 'artists', 'upc'],
      filterableAttributes: ['artistIds', 'genreId', 'type', 'explicit', 'language'],
      sortableAttributes: ['publishedAt', 'releaseDate'],
      rankingRules: COMMON_RANKING,
    },
    async load(prisma, ids, now) {
      const rows = await prisma.album.findMany({
        where: { id: { in: ids }, ...albumWhere(now) },
        select: {
          id: true, slug: true, title: true, titleI18n: true, type: true, upc: true, explicit: true, language: true, genreId: true, releaseDate: true, publishedAt: true, trackCount: true,
          cover: { select: { storageKey: true } },
          artists: { orderBy: { position: 'asc' }, select: { artist: { select: { id: true, name: true } } } },
        },
      });
      return rows.map((a) => ({
        id: a.id, slug: a.slug, title: a.title, titleAlt: i18nValues(a.titleI18n), type: a.type, upc: a.upc, explicit: a.explicit, language: a.language, genreId: a.genreId,
        releaseDate: a.releaseDate?.toISOString().slice(0, 10) ?? null, publishedAt: ts(a.publishedAt), trackCount: a.trackCount, coverKey: a.cover?.storageKey ?? null, ...artistNames(a.artists),
      }));
    },
    async pageIds(prisma, afterId, take, now) {
      return (await prisma.album.findMany({ where: { ...albumWhere(now), ...(afterId ? { id: { gt: afterId } } : {}) }, select: { id: true }, orderBy: { id: 'asc' }, take })).map((r) => r.id);
    },
    async changed(prisma, since, now, take) {
      return prisma.album.findMany({ where: { OR: [{ updatedAt: { gt: since } }, { releaseAt: { gt: since, lte: now } }] }, select: { id: true, updatedAt: true }, orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }], take });
    },
  },
  artist: {
    index: 'artists',
    settings: {
      searchableAttributes: ['name', 'nameAlt', 'aliases'],
      filterableAttributes: ['verified', 'countryCode', 'city'],
      sortableAttributes: ['followerCount', 'monthlyListeners'],
      rankingRules: [...COMMON_RANKING, 'monthlyListeners:desc'],
    },
    async load(prisma, ids) {
      const rows = await prisma.artist.findMany({
        where: { id: { in: ids }, ...artistWhere },
        select: { id: true, slug: true, name: true, nameI18n: true, aliases: true, verifiedAt: true, followerCount: true, monthlyListeners: true, countryCode: true, city: true, avatar: { select: { storageKey: true } } },
      });
      return rows.map((a) => ({
        id: a.id, slug: a.slug, name: a.name, nameAlt: i18nValues(a.nameI18n), aliases: a.aliases, verified: Boolean(a.verifiedAt), followerCount: a.followerCount,
        monthlyListeners: a.monthlyListeners, countryCode: a.countryCode, city: a.city, avatarKey: a.avatar?.storageKey ?? null,
      }));
    },
    async pageIds(prisma, afterId, take) {
      return (await prisma.artist.findMany({ where: { ...artistWhere, ...(afterId ? { id: { gt: afterId } } : {}) }, select: { id: true }, orderBy: { id: 'asc' }, take })).map((r) => r.id);
    },
    async changed(prisma, since, _now, take) {
      return prisma.artist.findMany({ where: { updatedAt: { gt: since } }, select: { id: true, updatedAt: true }, orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }], take });
    },
  },
  playlist: {
    index: 'playlists',
    settings: {
      searchableAttributes: ['title', 'titleAlt', 'description'],
      filterableAttributes: ['kind', 'genreId', 'moodId', 'isFeatured'],
      sortableAttributes: ['likeCount'],
      rankingRules: [...COMMON_RANKING, 'likeCount:desc'],
    },
    async load(prisma, ids, now) {
      const rows = await prisma.playlist.findMany({
        where: { id: { in: ids }, ...playlistWhere(now) },
        select: { id: true, title: true, titleI18n: true, description: true, kind: true, genreId: true, moodId: true, isFeatured: true, likeCount: true, trackCount: true, cover: { select: { storageKey: true } }, coverColor: true },
      });
      return rows.map((p) => ({
        id: p.id, title: p.title, titleAlt: i18nValues(p.titleI18n), description: p.description, kind: p.kind, genreId: p.genreId, moodId: p.moodId, isFeatured: p.isFeatured,
        likeCount: p.likeCount, trackCount: p.trackCount, coverKey: p.cover?.storageKey ?? null, coverColor: p.coverColor,
      }));
    },
    async pageIds(prisma, afterId, take, now) {
      return (await prisma.playlist.findMany({ where: { ...playlistWhere(now), ...(afterId ? { id: { gt: afterId } } : {}) }, select: { id: true }, orderBy: { id: 'asc' }, take })).map((r) => r.id);
    },
    async changed(prisma, since, now, take) {
      return prisma.playlist.findMany({
        where: { OR: [{ updatedAt: { gt: since } }, { publishAt: { gt: since, lte: now } }] },
        select: { id: true, updatedAt: true },
        orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
        take,
      });
    },
  },
  label: {
    index: 'labels',
    settings: { searchableAttributes: ['name'], filterableAttributes: ['verified', 'countryCode'], sortableAttributes: [], rankingRules: COMMON_RANKING },
    async load(prisma, ids) {
      const rows = await prisma.label.findMany({ where: { id: { in: ids }, ...labelWhere }, select: { id: true, slug: true, name: true, verifiedAt: true, countryCode: true, logo: { select: { storageKey: true } } } });
      return rows.map((l) => ({ id: l.id, slug: l.slug, name: l.name, verified: Boolean(l.verifiedAt), countryCode: l.countryCode, logoKey: l.logo?.storageKey ?? null }));
    },
    async pageIds(prisma, afterId, take) {
      return (await prisma.label.findMany({ where: { ...labelWhere, ...(afterId ? { id: { gt: afterId } } : {}) }, select: { id: true }, orderBy: { id: 'asc' }, take })).map((r) => r.id);
    },
    async changed(prisma, since, _now, take) {
      return prisma.label.findMany({ where: { updatedAt: { gt: since } }, select: { id: true, updatedAt: true }, orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }], take });
    },
  },
  video: {
    index: 'videos',
    settings: {
      searchableAttributes: ['title', 'artists'],
      filterableAttributes: ['artistIds', 'type', 'explicit', 'trackId'],
      sortableAttributes: ['viewCount', 'publishedAt'],
      rankingRules: [...COMMON_RANKING, 'viewCount:desc'],
    },
    async load(prisma, ids, now) {
      const rows = await prisma.video.findMany({
        where: { id: { in: ids }, ...videoWhere(now) },
        select: {
          id: true, slug: true, title: true, type: true, source: true, youtubeVideoId: true, trackId: true, durationMs: true, explicit: true, viewCount: true, publishedAt: true,
          thumbnail: { select: { storageKey: true } },
          artists: { orderBy: { position: 'asc' }, select: { artist: { select: { id: true, name: true } } } },
        },
      });
      return rows.map((v) => ({
        id: v.id, slug: v.slug, title: v.title, type: v.type, source: v.source, youtubeVideoId: v.youtubeVideoId, trackId: v.trackId, durationMs: v.durationMs, explicit: v.explicit,
        viewCount: Number(v.viewCount), publishedAt: ts(v.publishedAt), thumbnailKey: v.thumbnail?.storageKey ?? null, ...artistNames(v.artists),
      }));
    },
    async pageIds(prisma, afterId, take, now) {
      return (await prisma.video.findMany({ where: { ...videoWhere(now), ...(afterId ? { id: { gt: afterId } } : {}) }, select: { id: true }, orderBy: { id: 'asc' }, take })).map((r) => r.id);
    },
    async changed(prisma, since, now, take) {
      return prisma.video.findMany({ where: { OR: [{ updatedAt: { gt: since } }, { releaseAt: { gt: since, lte: now } }] }, select: { id: true, updatedAt: true }, orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }], take });
    },
  },
};
