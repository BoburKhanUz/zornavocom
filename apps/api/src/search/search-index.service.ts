import { Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  SEARCH_ENTITIES,
  searchIndexJobSchema,
  type SearchEntity,
  type SearchIndexJob,
} from '@zornavo/shared';
import { PLAYABLE_VIDEO_WHERE } from '../media-extras/video-lifecycle';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { MeiliClient, type MeiliIndexSettings } from './meili.client';
import { normalizeApostrophes, searchForms } from './transliterate';

const BATCH = 1000;
const LYRICS_SNIPPET = 400;

export const INDEX_NAMES: Record<SearchEntity, string> = {
  track: 'tracks',
  album: 'albums',
  artist: 'artists',
  playlist: 'playlists',
  video: 'videos',
};

const ts = (d: Date | null | undefined) => (d ? Math.floor(d.getTime() / 1000) : 0);
const uniq = (xs: (string | null | undefined)[]) => [
  ...new Set(xs.filter((x): x is string => Boolean(x && x.trim()))),
];
const i18nValues = (json: unknown): string[] =>
  json && typeof json === 'object'
    ? Object.values(json as Record<string, unknown>).filter(
        (v): v is string => typeof v === 'string',
      )
    : [];
const formsOf = (values: (string | null | undefined)[]) =>
  uniq(values.flatMap((v) => [v ? normalizeApostrophes(v) : v, ...searchForms(v)]));

/** Indeks sozlamalari: qidiriladigan maydonlar tartibi (attribute qoidasi), filtrlar, mashhurlik bo'yicha saralash. */
export function indexSettings(
  entity: SearchEntity,
  synonyms: Record<string, string[]>,
): MeiliIndexSettings {
  const common: MeiliIndexSettings = {
    rankingRules: ['words', 'typo', 'proximity', 'attribute', 'exactness', 'popularity:desc'],
    synonyms,
    typoTolerance: { enabled: true, minWordSizeForTypos: { oneTypo: 4, twoTypos: 8 } },
    pagination: { maxTotalHits: 1000 },
    sortableAttributes: ['popularity'],
  };
  switch (entity) {
    case 'track':
      return {
        ...common,
        searchableAttributes: [
          'title',
          'titleForms',
          'artists',
          'artistForms',
          'album',
          'albumForms',
          'lyrics',
        ],
        filterableAttributes: ['explicit', 'genre', 'releaseAtTs', 'language'],
      };
    case 'album':
      return {
        ...common,
        searchableAttributes: ['title', 'titleForms', 'artists', 'artistForms'],
        filterableAttributes: ['explicit', 'genre', 'type', 'releaseAtTs'],
      };
    case 'artist':
      return {
        ...common,
        searchableAttributes: ['name', 'nameForms'],
        filterableAttributes: ['verified'],
      };
    case 'playlist':
      return {
        ...common,
        searchableAttributes: ['title', 'titleForms', 'description', 'owner'],
        filterableAttributes: ['editorial', 'kind', 'genre', 'publishAtTs', 'unpublishAtTs'],
      };
    case 'video':
      return {
        ...common,
        searchableAttributes: [
          'title',
          'titleForms',
          'artists',
          'artistForms',
          'track',
          'trackForms',
          'description',
        ],
        filterableAttributes: ['explicit', 'type', 'releaseAtTs'],
      };
  }
}

/**
 * Meilisearch indekslarini sinxronlash: bitta yozuv (upsert/delete), to'liq qayta indekslash (vaqtinchalik
 * indeks → atomik swap). Har bir nom lotin/kirill/tutuqsiz shakllarda indekslanadi (`searchForms`).
 * Ko'rinish (hudud, explicit, reliz vaqti) qidiruv natijasini DB'dan o'qishda yana tekshiriladi.
 */
@Injectable()
export class SearchIndexService {
  private readonly logger = new Logger(SearchIndexService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly meili: MeiliClient,
    private readonly settings: SettingsService,
  ) {}

  uid(entity: SearchEntity): string {
    return this.meili.index(INDEX_NAMES[entity]);
  }

  // ---------- Hujjatlar ----------
  private trackWhere(): Prisma.TrackWhereInput {
    return { status: 'published', deletedAt: null };
  }

  async trackDocs(where: Prisma.TrackWhereInput, take?: number, cursor?: string) {
    const rows = await this.prisma.track.findMany({
      where: { AND: [where, this.trackWhere()] },
      orderBy: { id: 'asc' },
      take,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: {
        id: true,
        title: true,
        titleI18n: true,
        version: true,
        explicit: true,
        language: true,
        playCount: true,
        releaseAt: true,
        publishedAt: true,
        genre: { select: { slug: true } },
        artists: {
          orderBy: { position: 'asc' },
          select: { artist: { select: { name: true, nameI18n: true, aliases: true } } },
        },
        releaseTracks: {
          where: { album: { status: 'published', deletedAt: null } },
          take: 1,
          orderBy: [{ album: { releaseDate: 'asc' } }, { albumId: 'asc' }],
          select: { album: { select: { title: true } } },
        },
        lyrics: {
          where: { status: 'published', deletedAt: null },
          select: { language: true, plainText: true },
          take: 3,
        },
      },
    });
    return rows.map((t) => {
      const title = t.version ? `${t.title} (${t.version})` : t.title;
      const artistNames = t.artists.map((a) => a.artist.name);
      const album = t.releaseTracks[0]?.album.title ?? null;
      const lyric = t.lyrics.find((l) => l.language.toLowerCase().startsWith('uz')) ?? t.lyrics[0];
      return {
        id: t.id,
        title,
        titleForms: formsOf([title, ...i18nValues(t.titleI18n)]),
        artists: artistNames,
        artistForms: formsOf(
          t.artists.flatMap((a) => [
            a.artist.name,
            ...i18nValues(a.artist.nameI18n),
            ...a.artist.aliases,
          ]),
        ),
        album,
        albumForms: formsOf([album]),
        lyrics: lyric?.plainText
          ? lyric.plainText.replace(/\s+/g, ' ').slice(0, LYRICS_SNIPPET)
          : null,
        genre: t.genre?.slug ?? null,
        explicit: t.explicit,
        language: t.language,
        popularity: Number(t.playCount),
        releaseAtTs: ts(t.releaseAt),
        publishedAtTs: ts(t.publishedAt),
      };
    });
  }

  async albumDocs(where: Prisma.AlbumWhereInput, take?: number, cursor?: string) {
    const rows = await this.prisma.album.findMany({
      where: { AND: [where, { status: 'published', deletedAt: null }] },
      orderBy: { id: 'asc' },
      take,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: {
        id: true,
        title: true,
        titleI18n: true,
        type: true,
        explicit: true,
        likeCount: true,
        releaseAt: true,
        genre: { select: { slug: true } },
        artists: {
          orderBy: { position: 'asc' },
          select: { artist: { select: { name: true, nameI18n: true, aliases: true } } },
        },
      },
    });
    // Albom mashhurligi: treklari tinglashlari yig'indisi + layklar.
    const plays = rows.length
      ? await this.prisma.$queryRaw<{ album_id: string; plays: bigint }[]>`
          SELECT rt.album_id, COALESCE(SUM(t.play_count), 0)::bigint AS plays
          FROM release_tracks rt JOIN tracks t ON t.id = rt.track_id
          WHERE rt.album_id = ANY(${rows.map((r) => r.id)}::uuid[]) GROUP BY rt.album_id`
      : [];
    const playMap = new Map(plays.map((p) => [p.album_id, Number(p.plays)]));
    return rows.map((a) => ({
      id: a.id,
      title: a.title,
      titleForms: formsOf([a.title, ...i18nValues(a.titleI18n)]),
      artists: a.artists.map((x) => x.artist.name),
      artistForms: formsOf(
        a.artists.flatMap((x) => [
          x.artist.name,
          ...i18nValues(x.artist.nameI18n),
          ...x.artist.aliases,
        ]),
      ),
      type: a.type,
      genre: a.genre?.slug ?? null,
      explicit: a.explicit,
      popularity: (playMap.get(a.id) ?? 0) + a.likeCount * 10,
      releaseAtTs: ts(a.releaseAt),
    }));
  }

  async artistDocs(where: Prisma.ArtistWhereInput, take?: number, cursor?: string) {
    const rows = await this.prisma.artist.findMany({
      where: { AND: [where, { deletedAt: null, status: 'active' }] },
      orderBy: { id: 'asc' },
      take,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: {
        id: true,
        name: true,
        nameI18n: true,
        aliases: true,
        verifiedAt: true,
        followerCount: true,
        monthlyListeners: true,
        playCount: true,
      },
    });
    return rows.map((a) => ({
      id: a.id,
      name: a.name,
      nameForms: formsOf([a.name, ...i18nValues(a.nameI18n), ...a.aliases]),
      verified: Boolean(a.verifiedAt),
      popularity: a.monthlyListeners * 10 + a.followerCount * 5 + Number(a.playCount),
    }));
  }

  async playlistDocs(where: Prisma.PlaylistWhereInput, take?: number, cursor?: string) {
    const rows = await this.prisma.playlist.findMany({
      where: {
        AND: [
          where,
          { deletedAt: null, visibility: 'public' },
          {
            OR: [
              { kind: 'user' },
              { kind: 'system', ownerUserId: null },
              { kind: 'editorial', editorialStatus: { in: ['published', 'scheduled'] } },
            ],
          },
        ],
      },
      orderBy: { id: 'asc' },
      take,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: {
        id: true,
        title: true,
        titleI18n: true,
        description: true,
        kind: true,
        likeCount: true,
        isFeatured: true,
        publishAt: true,
        unpublishAt: true,
        genre: { select: { slug: true } },
        owner: { select: { displayName: true } },
      },
    });
    return rows.map((p) => ({
      id: p.id,
      title: p.title,
      titleForms: formsOf([p.title, ...i18nValues(p.titleI18n)]),
      description: p.description,
      owner: p.owner?.displayName ?? 'ZoʻrNavo',
      kind: p.kind,
      editorial: p.kind !== 'user',
      genre: p.genre?.slug ?? null,
      // Tahririy pleylistlar foydalanuvchi pleylistlaridan oldin chiqsin.
      popularity: p.likeCount + (p.kind !== 'user' ? 1_000_000 : 0) + (p.isFeatured ? 500_000 : 0),
      publishAtTs: ts(p.publishAt),
      unpublishAtTs: p.unpublishAt ? ts(p.unpublishAt) : 4_102_444_800, // 2100-01-01
    }));
  }

  /**
   * Klip/videolar (W34): faqat `published`, o'chirilmagan. Hudud (bog'langan trek/albom) va reliz vaqti qidiruv
   * natijasini DB'dan o'qishda (`VideosReadService.byIds`) tekshiriladi; explicit va reliz vaqti — Meili filtri ham.
   */
  async videoDocs(where: Prisma.VideoWhereInput, take?: number, cursor?: string) {
    const rows = await this.prisma.video.findMany({
      where: { AND: [where, { status: 'published', deletedAt: null }, PLAYABLE_VIDEO_WHERE] },
      orderBy: { id: 'asc' },
      take,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: {
        id: true,
        title: true,
        description: true,
        type: true,
        explicit: true,
        viewCount: true,
        likeCount: true,
        releaseAt: true,
        publishedAt: true,
        track: { select: { title: true, titleI18n: true } },
        artists: {
          orderBy: { position: 'asc' },
          select: { artist: { select: { name: true, nameI18n: true, aliases: true } } },
        },
      },
    });
    return rows.map((v) => ({
      id: v.id,
      title: v.title,
      titleForms: formsOf([v.title]),
      artists: v.artists.map((a) => a.artist.name),
      artistForms: formsOf(
        v.artists.flatMap((a) => [
          a.artist.name,
          ...i18nValues(a.artist.nameI18n),
          ...a.artist.aliases,
        ]),
      ),
      track: v.track?.title ?? null,
      trackForms: formsOf([v.track?.title, ...i18nValues(v.track?.titleI18n)]),
      description: v.description
        ? v.description.replace(/\s+/g, ' ').slice(0, LYRICS_SNIPPET)
        : null,
      type: v.type,
      explicit: v.explicit,
      popularity: Number(v.viewCount) + v.likeCount * 10,
      releaseAtTs: ts(v.releaseAt),
      publishedAtTs: ts(v.publishedAt),
    }));
  }

  private docs(
    entity: SearchEntity,
    ids: string[] | null,
    take?: number,
    cursor?: string,
  ): Promise<{ id: string }[]> {
    const where = ids ? { id: { in: ids } } : {};
    switch (entity) {
      case 'track':
        return this.trackDocs(where, take, cursor);
      case 'album':
        return this.albumDocs(where, take, cursor);
      case 'artist':
        return this.artistDocs(where, take, cursor);
      case 'playlist':
        return this.playlistDocs(where, take, cursor);
      case 'video':
        return this.videoDocs(where, take, cursor);
    }
  }

  // ---------- Sinxronlash ----------
  async applySettings(entity: SearchEntity, uid = this.uid(entity), wait = false): Promise<void> {
    const { synonyms } = await this.settings.get('search_config');
    await this.meili.ensureIndex(uid);
    const task = await this.meili.updateSettings(uid, indexSettings(entity, synonyms));
    if (wait) await this.meili.waitForTask(task);
  }

  /** Yozuvlarni qayta o'qib indeksga yozadi; ko'rinmaydiganlari (o'chirilgan, takedown) indeksdan o'chadi. */
  async upsert(
    entity: SearchEntity,
    ids: string[],
    wait = false,
  ): Promise<{ indexed: number; removed: number }> {
    const unique = [...new Set(ids)];
    const docs = await this.docs(entity, unique);
    const found = new Set(docs.map((d) => d.id));
    const gone = unique.filter((id) => !found.has(id));
    const uid = this.uid(entity);
    const tasks: number[] = [];
    if (docs.length) tasks.push(await this.meili.addDocuments(uid, docs));
    if (gone.length) tasks.push(await this.meili.deleteDocuments(uid, gone));
    if (wait) for (const t of tasks) await this.meili.waitForTask(t);
    return { indexed: docs.length, removed: gone.length };
  }

  async remove(entity: SearchEntity, ids: string[], wait = false): Promise<void> {
    const t = await this.meili.deleteDocuments(this.uid(entity), [...new Set(ids)]);
    if (wait) await this.meili.waitForTask(t);
  }

  /** Bir jarayon ichida bir obyekt turini parallel qayta indekslash vaqtinchalik indeksda to'qnashadi — ketma-ket bajaramiz. */
  private readonly reindexChain = new Map<SearchEntity, Promise<unknown>>();

  /** To'liq qayta indekslash: `<uid>_reindex` ga yozib, asosiy indeks bilan almashtiradi (uzilishsiz). */
  reindex(entity: SearchEntity): Promise<number> {
    const prev = this.reindexChain.get(entity) ?? Promise.resolve();
    const run = prev.catch(() => undefined).then(() => this.reindexNow(entity));
    this.reindexChain.set(entity, run);
    void run
      .finally(() => {
        if (this.reindexChain.get(entity) === run) this.reindexChain.delete(entity);
      })
      .catch(() => undefined);
    return run;
  }

  private async reindexNow(entity: SearchEntity): Promise<number> {
    const uid = this.uid(entity);
    const tmp = `${uid}_reindex`;
    await this.meili.ensureIndex(uid);
    await this.applySettings(entity, uid, true);
    await this.meili.deleteIndex(tmp);
    await this.applySettings(entity, tmp, true);
    let cursor: string | undefined;
    let total = 0;
    let last: number | null = null;
    for (;;) {
      const docs = await this.docs(entity, null, BATCH, cursor);
      if (!docs.length) break;
      last = await this.meili.addDocuments(tmp, docs);
      total += docs.length;
      cursor = docs[docs.length - 1].id;
      if (docs.length < BATCH) break;
    }
    if (last !== null) await this.meili.waitForTask(last, 600_000);
    await this.meili.waitForTask(await this.meili.swapIndexes(uid, tmp));
    await this.meili.deleteIndex(tmp);
    this.logger.log({ entity, total }, 'Qidiruv indeksi qayta qurildi');
    return total;
  }

  async reindexAll(entity?: SearchEntity): Promise<Record<string, number>> {
    const out: Record<string, number> = {};
    for (const e of entity ? [entity] : SEARCH_ENTITIES) out[e] = await this.reindex(e);
    return out;
  }

  /** `search-index` navbati vazifasi (worker yoki CLI chaqiradi). */
  async handleJob(raw: unknown): Promise<unknown> {
    const job: SearchIndexJob = searchIndexJobSchema.parse(raw);
    switch (job.op) {
      case 'upsert':
        return this.upsert(job.entity, job.ids);
      case 'delete':
        await this.remove(job.entity, job.ids);
        return { removed: job.ids.length };
      case 'reindex':
        return this.reindexAll(job.entity);
    }
  }
}
