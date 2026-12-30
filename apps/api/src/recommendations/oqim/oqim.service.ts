import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  OQIM_DEFAULT_SETTINGS,
  oqimSettingsSchema,
  type OqimBatch,
  type OqimConfig,
  type OqimFeedbackKind,
  type OqimFeedbackResult,
  type OqimPreferences,
  type OqimSettings,
  type OqimSource,
  type WaveSeed,
} from '@zornavo/shared';
import Redis from 'ioredis';
import { randomUUID } from 'node:crypto';
import { Errors } from '../../common/errors/app-exception';
import { CatalogReadService } from '../../discovery/common/catalog-read.service';
import type { Viewer } from '../../discovery/common/viewer';
import { PrismaService } from '../../prisma/prisma.service';
import { REDIS } from '../../redis/redis.module';
import { SettingsService } from '../../settings/settings.service';
import { NeighboursStore } from '../neighbours.store';
import { PopularityService } from '../popularity.service';
import { RecommendationsService } from '../recommendations.service';
import { DislikesService } from './dislikes.service';
import {
  applyDeltas,
  averageWeights,
  feedbackDeltas,
  pickWithRelax,
  seedDeltas,
  type Candidate,
  type Weights,
} from './oqim-ranking';

type UserViewer = Viewer & { userId: string };

interface OqimSession {
  settings: OqimSettings;
  lastArtistId: string | null;
  createdAt: string;
  /** "Shu trekdan to'lqin": urug' trek va uning ijrochilari (nomzod manbalari shu tomonga suriladi). */
  seedTrackId?: string | null;
  seedArtistIds?: string[];
  seedGenreId?: string | null;
  /** Urug' (trek/artist/albom) va nomi — javobda qaytadi ("To'lqin: {nom}"). */
  seed?: WaveSeed | null;
  /** Urug'dan olingan boshlang'ich og'irlik va treklar — shaxsiy tavsiyalar o'chiq bo'lsa faqat shular ishlatiladi. */
  seedWeights?: Weights;
  seedPositives?: string[];
}

/** `POST /oqim/start` urug'i — ko'pi bilan bittasi (kontrakt `refine` bilan tekshiradi). */
export interface OqimSeedInput {
  trackId?: string;
  artistId?: string;
  albumId?: string;
}

const MAX_SEEN = 3000;
/** Qayta aylanishda darhol takrorlanmaydigan oxirgi treklar soni (katalog katta bo'lganda). */
const RECENT_KEEP = 50;
const SID_RE = /^[0-9a-f-]{36}$/i;
const k = {
  session: (u: string, s: string) => `oqim:${u}:${s}`,
  weights: (u: string, s: string) => `oqim:${u}:${s}:w`,
  seen: (u: string, s: string) => `oqim:${u}:${s}:seen`,
  recent: (u: string, s: string) => `oqim:${u}:${s}:recent`,
  excluded: (u: string, s: string) => `oqim:${u}:${s}:x`,
  positive: (u: string, s: string) => `oqim:${u}:${s}:pos`,
  feedback: (u: string, s: string) => `oqim:${u}:${s}:fb`,
};

const META_SELECT = {
  id: true,
  genreId: true,
  language: true,
  artists: { select: { artistId: true, role: true, position: true }, orderBy: { position: 'asc' } },
  moods: { select: { moodId: true, mood: { select: { slug: true } } } },
  activities: { select: { activity: true } },
  audioFeatures: { select: { tempoBpm: true, energy: true, instrumentalHint: true } },
} satisfies Prisma.TrackSelect;
type MetaRow = Prisma.TrackGetPayload<{ select: typeof META_SELECT }>;

function toCandidate(r: MetaRow, heard: boolean): Omit<Candidate, 'sources'> {
  const primary = r.artists.find((a) => a.role === 'primary') ?? r.artists[0];
  return {
    id: r.id,
    primaryArtistId: primary?.artistId ?? '',
    artistIds: [...new Set(r.artists.map((a) => a.artistId))],
    genreId: r.genreId,
    moodIds: r.moods.map((m) => m.moodId),
    moodSlugs: r.moods.map((m) => m.mood.slug),
    activities: r.activities.map((a) => a.activity),
    language: r.language?.toLowerCase() ?? null,
    features: r.audioFeatures
      ? {
          tempoBpm: r.audioFeatures.tempoBpm,
          energy: r.audioFeatures.energy,
          instrumentalHint: r.audioFeatures.instrumentalHint,
        }
      : null,
    heard,
  };
}

/**
 * Oqim: shaxsiy cheksiz oqim. Sessiya Redis'da (kalitda userId — boshqa foydalanuvchi sessiyasi 404), og'irliklar
 * (artist/janr/kayfiyat/xususiyat-bucket) har fikr-mulohazada yangilanadi va keyingi to'plam shu bo'yicha qayta
 * tartiblanadi. Nomzod manbalari: sevimlilar, top artistlar, o'xshash artistlar, co-occurrence qo'shnilari, kuzatilgan
 * artistlar yangiliklari, mashhurlar (kayfiyat teglari bo'yicha ham), tasodifiy kashfiyot. Barcha koeffitsientlar —
 * `oqim_config` sozlamasi. Algoritm: docs/OQIM.md; sof reyting mantig'i — oqim-ranking.ts.
 */
@Injectable()
export class OqimService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly read: CatalogReadService,
    private readonly neighbours: NeighboursStore,
    private readonly popularity: PopularityService,
    private readonly recs: RecommendationsService,
    private readonly settings: SettingsService,
    private readonly dislikes: DislikesService,
  ) {}

  // ---------------------------------------------------------------- sozlamalar (oxirgi tanlov)
  async preferences(userId: string): Promise<OqimPreferences> {
    const row = await this.prisma.userOqimPreference.findUnique({ where: { userId } });
    const parsed = row ? oqimSettingsSchema.safeParse(row.settings) : null;
    return {
      settings: parsed?.success ? parsed.data : OQIM_DEFAULT_SETTINGS,
      updatedAt: row?.updatedAt.toISOString() ?? null,
    };
  }

  async savePreferences(userId: string, settings: OqimSettings): Promise<OqimPreferences> {
    const json = settings as unknown as Prisma.InputJsonValue;
    const row = await this.prisma.userOqimPreference.upsert({
      where: { userId },
      create: { userId, settings: json },
      update: { settings: json },
    });
    return { settings, updatedAt: row.updatedAt.toISOString() };
  }

  // ---------------------------------------------------------------- sessiya
  async start(
    settings: OqimSettings,
    limit: number | undefined,
    viewer: UserViewer,
    seedInput: OqimSeedInput = {},
  ): Promise<OqimBatch> {
    const cfg = await this.settings.get('oqim_config');
    // Urug' tinglovchiga ko'rinadigan bo'lishi shart (yashirin/18+ filtri/o'chirilgan — 404).
    const seed = await this.resolveSeed(seedInput, viewer, cfg);
    await this.savePreferences(viewer.userId, settings);
    const sid = randomUUID();
    const u = viewer.userId;
    const ttl = cfg.sessionTtlHours * 3600;
    const session: OqimSession = {
      settings,
      lastArtistId: null,
      createdAt: new Date().toISOString(),
    };
    if (seed) {
      session.seed = seed.seed;
      session.seedTrackId = seed.seed.type === 'track' ? seed.seed.id : null;
      session.seedArtistIds = seed.artistIds;
      session.seedGenreId = seed.genreId;
      session.lastArtistId = seed.lastArtistId;
      session.seedWeights = seed.weights;
      session.seedPositives = seed.positives;
      // Urug' trek — joriy trek: to'plamga qayta kirmaydi (seen), lekin unga fikr-mulohaza (complete/like) qabul
      // qilinadi. Ijobiy ro'yxat — co-occurrence qo'shnilari shu treklardan olinadi (albomda — albom treklari).
      const m = this.redis.multi();
      if (seed.seen.length)
        m.sadd(k.seen(u, sid), ...seed.seen)
          .expire(k.seen(u, sid), ttl)
          .lpush(k.recent(u, sid), ...seed.seen)
          .expire(k.recent(u, sid), ttl);
      if (seed.positives.length)
        m.rpush(k.positive(u, sid), ...seed.positives).expire(k.positive(u, sid), ttl);
      if (Object.keys(seed.weights).length)
        m.hset(k.weights(u, sid), seed.weights).expire(k.weights(u, sid), ttl);
      await m.exec();
    }
    await this.redis.set(k.session(u, sid), JSON.stringify(session), 'EX', ttl);
    return this.batch(viewer, sid, session, cfg, limit ?? cfg.startBatchSize);
  }

  /**
   * Urug'ni hal qiladi: trek — o'z og'irliklari; artist — artist (to'liq) + uning asosiy janri; albom — albom
   * treklari urug' og'irliklarining o'rtachasi (ijrochilar, janr, kayfiyat, bucket). Ko'rinmasa — 404.
   */
  private async resolveSeed(
    input: OqimSeedInput,
    viewer: UserViewer,
    cfg: OqimConfig,
  ): Promise<{
    seed: WaveSeed;
    artistIds: string[];
    genreId: string | null;
    lastArtistId: string | null;
    weights: Weights;
    seen: string[];
    positives: string[];
  } | null> {
    if (input.trackId) {
      const row = await this.prisma.track.findFirst({
        where: { AND: [{ id: input.trackId }, this.read.visibleTrackWhere(viewer)] },
        select: { ...META_SELECT, title: true },
      });
      if (!row) throw Errors.notFound('Trek topilmadi', 'TRACK_NOT_FOUND');
      const c = toCandidate(row, false);
      return {
        seed: { type: 'track', id: row.id, title: row.title },
        artistIds: c.artistIds,
        genreId: c.genreId,
        lastArtistId: c.primaryArtistId || null,
        weights: seedDeltas(c, cfg),
        seen: [row.id],
        positives: [row.id],
      };
    }
    if (input.artistId) {
      const artist = await this.prisma.artist.findFirst({
        where: { id: input.artistId, ...this.read.visibleArtistWhere() },
        select: { id: true, name: true },
      });
      if (!artist) throw Errors.notFound('Artist topilmadi', 'ARTIST_NOT_FOUND');
      const [g] = await this.prisma.track.groupBy({
        by: ['genreId'],
        where: {
          AND: [
            { artists: { some: { artistId: artist.id } }, genreId: { not: null } },
            this.read.visibleTrackWhere(viewer),
          ],
        },
        _count: true,
        orderBy: { _count: { genreId: 'desc' } },
        take: 1,
      });
      const genreId = g?.genreId ?? null;
      const weights = applyDeltas(
        {},
        {
          [`a:${artist.id}`]: cfg.seed.artist,
          ...(genreId ? { [`g:${genreId}`]: cfg.seed.genre } : {}),
        },
        1,
      );
      // Artistning eng mashhur treklari — co-occurrence urug'lari (birga tinglanganlar).
      const top = await this.popularity.popularTrackIds({
        days: 90,
        limit: 5,
        artistIds: [artist.id],
      });
      return {
        seed: { type: 'artist', id: artist.id, title: artist.name },
        artistIds: [artist.id],
        genreId,
        lastArtistId: null,
        weights,
        seen: [],
        positives: top,
      };
    }
    if (input.albumId) {
      const album = await this.prisma.album.findFirst({
        where: { AND: [{ id: input.albumId }, this.read.visibleAlbumWhere(viewer)] },
        select: { id: true, title: true },
      });
      if (!album) throw Errors.notFound('Albom topilmadi', 'ALBUM_NOT_FOUND');
      const rows = await this.prisma.track.findMany({
        where: {
          AND: [
            { releaseTracks: { some: { albumId: album.id } } },
            this.read.visibleTrackWhere(viewer),
          ],
        },
        select: META_SELECT,
        take: 50,
      });
      const cs = rows.map((r) => toCandidate(r, false));
      const count = new Map<string, number>();
      for (const c of cs) if (c.genreId) count.set(c.genreId, (count.get(c.genreId) ?? 0) + 1);
      const genreId = [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
      const artistIds = [...new Set(cs.map((c) => c.primaryArtistId).filter(Boolean))];
      return {
        seed: { type: 'album', id: album.id, title: album.title },
        artistIds,
        genreId,
        lastArtistId: null,
        weights: averageWeights(cs.map((c) => seedDeltas(c, cfg))),
        seen: [],
        positives: cs.slice(0, 5).map((c) => c.id),
      };
    }
    return null;
  }

  async next(sid: string, limit: number | undefined, viewer: UserViewer): Promise<OqimBatch> {
    const cfg = await this.settings.get('oqim_config');
    const session = await this.load(viewer.userId, sid, cfg);
    return this.batch(viewer, sid, session, cfg, limit ?? cfg.batchSize);
  }

  private async load(userId: string, sid: string, cfg: OqimConfig): Promise<OqimSession> {
    const raw = SID_RE.test(sid) ? await this.redis.get(k.session(userId, sid)) : null;
    if (!raw)
      throw Errors.notFound('Oqim sessiyasi topilmadi yoki muddati tugagan', 'OQIM_NOT_FOUND');
    const ttl = cfg.sessionTtlHours * 3600;
    const pipe = this.redis.pipeline();
    for (const key of Object.values(k)) pipe.expire(key(userId, sid), ttl);
    await pipe.exec();
    return JSON.parse(raw) as OqimSession;
  }

  async weights(userId: string, sid: string): Promise<Weights> {
    const raw = await this.redis.hgetall(k.weights(userId, sid));
    return Object.fromEntries(Object.entries(raw).map(([key, v]) => [key, Number(v)]));
  }

  private async batch(
    viewer: UserViewer,
    sid: string,
    session: OqimSession,
    cfg: OqimConfig,
    limit: number,
    retried = false,
  ): Promise<OqimBatch> {
    const u = viewer.userId;
    const personal = await this.recs.personalized(u);
    const [seen, excluded, disliked, weights] = await Promise.all([
      this.redis.smembers(k.seen(u, sid)).then((x) => new Set(x)),
      this.redis.smembers(k.excluded(u, sid)).then((x) => new Set(x)),
      this.dislikes.ids(u),
      personal ? this.weights(u, sid) : (session.seedWeights ?? {}),
    ]);
    const skip = new Set([...seen, ...excluded, ...disliked]);
    const candidates = await this.candidates(viewer, sid, session.settings, cfg, skip, {
      artistIds: session.seedArtistIds ?? [],
      genreId: session.seedGenreId ?? null,
      positives: session.seedPositives ?? [],
      personal,
    });
    const { picked, relaxed } = pickWithRelax(candidates, session.settings, cfg, weights, {
      limit,
      lastArtistId: session.lastArtistId,
    });
    const ids = picked.map((p) => p.c.id);
    const tracks = await this.read.tracksByIds(ids, viewer);
    if (tracks.length) {
      const last = picked.find((p) => p.c.id === tracks[tracks.length - 1].id);
      session.lastArtistId = last?.c.primaryArtistId ?? session.lastArtistId;
      const ttl = cfg.sessionTtlHours * 3600;
      const tIds = tracks.map((t) => t.id);
      await this.redis
        .multi()
        .set(k.session(u, sid), JSON.stringify(session), 'EX', ttl)
        .sadd(k.seen(u, sid), ...tIds)
        .expire(k.seen(u, sid), ttl)
        .lpush(k.recent(u, sid), ...tIds)
        .ltrim(k.recent(u, sid), 0, 99)
        .expire(k.recent(u, sid), ttl)
        .exec();
    }
    if (tracks.length < Math.min(limit, cfg.minMatches) && !retried && seen.size) {
      // Katalog tugadi: eski "ko'rilgan"larni tozalab qayta aylanamiz — oqim to'xtamaydi. Oxirgi eshitilganlar biroz
      // kutadi, lekin mavjud treklarning yarmidan ko'pi emas (katalog kichik bo'lsa hammasi chetda qolib ketardi).
      const available = await this.read.countVisible(
        viewer,
        [...excluded, ...disliked],
        RECENT_KEEP * 2,
      );
      await this.resetSeen(u, sid, Math.floor(available / 2));
      const more = await this.batch(viewer, sid, session, cfg, limit - tracks.length, true);
      return {
        ...more,
        tracks: [...tracks, ...more.tracks],
        relaxed: [...new Set([...relaxed, ...more.relaxed])],
      };
    }
    if ((await this.redis.scard(k.seen(u, sid))) > MAX_SEEN) await this.resetSeen(u, sid);
    return {
      sessionId: sid,
      settings: session.settings,
      tracks,
      relaxed,
      seedTrackId: session.seedTrackId ?? null,
      seed: session.seed ?? null,
    };
  }

  private async resetSeen(u: string, sid: string, keepMax = RECENT_KEEP) {
    const n = Math.min(RECENT_KEEP, keepMax);
    const keep = n > 0 ? await this.redis.lrange(k.recent(u, sid), 0, n - 1) : [];
    const m = this.redis.multi().del(k.seen(u, sid));
    if (keep.length) m.sadd(k.seen(u, sid), ...keep);
    await m.exec();
  }

  // ---------------------------------------------------------------- nomzodlar
  private async candidates(
    viewer: UserViewer,
    sid: string,
    s: OqimSettings,
    cfg: OqimConfig,
    skip: Set<string>,
    seed: { artistIds: string[]; genreId: string | null; positives: string[]; personal: boolean },
  ): Promise<Candidate[]> {
    const u = viewer.userId;
    const pool = cfg.poolPerSource;
    const famCfg = cfg.familiarity[s.familiarity];
    const exclude = () => [...skip].slice(0, 2000);
    // Shaxsiy tavsiyalar o'chirilgan: tarix, layk, obuna va sessiyadagi xatti-harakat o'qilmaydi — faqat tanlangan
    // sozlamalar, urug', ommabop va tasodifiy treklar.
    const [seeds, liked, topArtists, followed, positives] = !seed.personal
      ? [[], [], [], [], seed.positives]
      : await Promise.all([
          this.recs.seeds(u, 90, pool),
          this.prisma.trackLike.findMany({
            where: { userId: u },
            orderBy: { createdAt: 'desc' },
            take: pool,
            select: { trackId: true },
          }),
          this.topArtists(u, 10),
          this.prisma.artist.findMany({
            where: { followers: { some: { userId: u } }, ...this.read.visibleArtistWhere() },
            select: { id: true },
            take: 30,
          }),
          this.redis.lrange(k.positive(u, sid), 0, 4),
        ]);
    const followedIds = followed.map((a) => a.id);
    // Urug' trek ijrochilari — "top artistlar" va "o'xshash artistlar" manbalarining boshida.
    const artistSeeds = [...new Set([...seed.artistIds, ...topArtists])];
    const moodSlugs = [
      ...new Set([
        ...(s.activity ? cfg.activities[s.activity].moodSlugs : []),
        ...s.moods.flatMap((m) => cfg.moods[m].moodSlugs),
      ]),
    ];
    const moodIds = moodSlugs.length
      ? (
          await this.prisma.mood.findMany({
            where: { slug: { in: moodSlugs }, isActive: true },
            select: { id: true },
          })
        ).map((m) => m.id)
      : [];

    const lists: Partial<Record<OqimSource, Promise<string[]>>> = {
      known: Promise.resolve(
        interleave(
          seeds.map((x) => x.trackId),
          liked.map((l) => l.trackId),
        ),
      ),
      top_artists: this.topArtistTracks(
        seed.artistIds,
        [...new Set([...artistSeeds, ...followedIds])].slice(0, 20),
        pool,
        exclude(),
      ),
      similar: this.similarTracks(artistSeeds.length ? artistSeeds : followedIds, pool, exclude()),
      neighbours: this.neighbourTracks(
        [...positives, ...seeds.slice(0, 5).map((x) => x.trackId)],
        pool,
      ),
      new_releases: this.newReleases([...new Set([...followedIds, ...topArtists])], pool),
      popular: this.popularTracks(moodIds, pool, exclude(), seed.genreId),
      explore: this.exploreTracks(s, cfg, pool),
    };
    const resolved = await Promise.all(
      Object.entries(lists).map(
        async ([src, p]) => [src, ((await p) ?? []).filter((id) => !skip.has(id))] as const,
      ),
    );
    const sources = new Map<string, Candidate['sources']>();
    for (const [src, ids] of resolved) {
      ids.forEach((id, rank) => {
        const m = sources.get(id) ?? {};
        if (!m[src as OqimSource]) m[src as OqimSource] = { rank, size: ids.length };
        sources.set(id, m);
      });
    }
    const ids = [...sources.keys()];
    if (!ids.length) return [];
    const heard =
      seed.personal && famCfg.excludeHeardDays > 0
        ? await this.recs.playedSet(u, famCfg.excludeHeardDays)
        : new Set<string>();
    const rows = await this.prisma.track.findMany({
      where: { AND: [{ id: { in: ids } }, this.read.visibleTrackWhere(viewer)] },
      select: META_SELECT,
    });
    return rows.map((r) => ({
      ...toCandidate(r, heard.has(r.id)),
      sources: sources.get(r.id) ?? {},
    }));
  }

  /** Urug' ijrochilarining mashhur treklari ro'yxat boshida (artist/albom to'lqini), keyin umumiy top artistlar. */
  private async topArtistTracks(
    seedArtistIds: string[],
    artistIds: string[],
    pool: number,
    exclude: string[],
  ): Promise<string[]> {
    const [own, all] = await Promise.all([
      seedArtistIds.length
        ? this.popularity.popularTrackIds({
            days: 90,
            limit: pool,
            artistIds: seedArtistIds.slice(0, 20),
            excludeIds: exclude,
          })
        : Promise.resolve([]),
      artistIds.length
        ? this.popularity.popularTrackIds({ days: 90, limit: pool, artistIds, excludeIds: exclude })
        : Promise.resolve([]),
    ]);
    return [...new Set([...own, ...all])].slice(0, pool);
  }

  private async topArtists(userId: string, limit: number): Promise<string[]> {
    const rows = await this.prisma.$queryRaw<{ artist_id: string }[]>`
      SELECT pe.artist_id::text AS artist_id FROM play_events pe
      JOIN users u ON u.id = pe.user_id
      WHERE pe.user_id = ${userId}::uuid AND pe.occurred_at >= now() - interval '90 days'
        AND (u.history_cleared_at IS NULL OR pe.occurred_at > u.history_cleared_at)
      GROUP BY pe.artist_id ORDER BY count(*) DESC LIMIT ${limit}`;
    return rows.map((r) => r.artist_id);
  }

  private async similarTracks(
    artistIds: string[],
    pool: number,
    exclude: string[],
  ): Promise<string[]> {
    if (!artistIds.length) return [];
    const lists = await Promise.all(
      artistIds.slice(0, 5).map((a) => this.neighbours.artistNeighbours(a, 10)),
    );
    const own = new Set(artistIds);
    const related = [...new Set(lists.flat().map((n) => n.id))]
      .filter((id) => !own.has(id))
      .slice(0, 20);
    return related.length
      ? this.popularity.popularTrackIds({
          days: 90,
          limit: pool,
          artistIds: related,
          excludeIds: exclude,
        })
      : [];
  }

  private async neighbourTracks(seedIds: string[], pool: number): Promise<string[]> {
    const seeds = [...new Set(seedIds)].slice(0, 10);
    if (!seeds.length) return [];
    const lists = await Promise.all(seeds.map((id) => this.neighbours.trackNeighbours(id, 50)));
    const acc = new Map<string, number>();
    // Sessiyadagi yangi ijobiy signallar (ro'yxat boshida) kuchliroq.
    lists.forEach((l, i) =>
      l.forEach((n) => acc.set(n.id, (acc.get(n.id) ?? 0) + n.score / (1 + i * 0.5))),
    );
    return [...acc.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, pool)
      .map(([id]) => id);
  }

  private async newReleases(artistIds: string[], pool: number): Promise<string[]> {
    if (!artistIds.length) return [];
    const rows = await this.prisma.track.findMany({
      where: {
        artists: { some: { artistId: { in: artistIds } } },
        status: 'published',
        deletedAt: null,
        publishedAt: { gte: new Date(Date.now() - 45 * 86_400_000) },
      },
      orderBy: { publishedAt: 'desc' },
      take: pool,
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  private async popularTracks(
    moodIds: string[],
    pool: number,
    exclude: string[],
    seedGenreId: string | null = null,
  ): Promise<string[]> {
    const tagged = await Promise.all(
      moodIds.slice(0, 6).map((moodId) =>
        this.popularity.popularTrackIds({
          days: 28,
          limit: Math.ceil(pool / 2),
          moodId,
          excludeIds: exclude,
        }),
      ),
    );
    // Urug' trek janri — kayfiyat teglari bilan bir qatorda.
    if (seedGenreId)
      tagged.unshift(
        await this.popularity.popularTrackIds({
          days: 28,
          limit: Math.ceil(pool / 2),
          genreId: seedGenreId,
          excludeIds: exclude,
        }),
      );
    const global = await this.popularity.popularTrackIds({
      days: 7,
      limit: pool,
      excludeIds: exclude,
    });
    return [...new Set([...interleave(...tagged), ...global])].slice(0, pool * 2);
  }

  /**
   * Kashfiyot: filtrlarga xususiyat/teg bo'yicha mos treklar (tasodifiy tartib) + umuman tasodifiy treklar.
   * TABLESAMPLE — katta jadvalda ham arzon (to'liq skan yo'q).
   */
  private async exploreTracks(s: OqimSettings, cfg: OqimConfig, pool: number): Promise<string[]> {
    const profiles = [
      ...(s.activity ? [cfg.activities[s.activity]] : []),
      ...s.moods.map((m) => cfg.moods[m]),
    ];
    const matched: string[] = [];
    for (const p of profiles.slice(0, 3)) {
      const energy = p.energy
        ? Prisma.sql`AND f.energy BETWEEN ${p.energy[0]} AND ${p.energy[1]}`
        : Prisma.empty;
      const tempo = p.tempo
        ? Prisma.sql`AND (f.tempo_bpm IS NULL OR f.tempo_bpm BETWEEN ${p.tempo[0] / 2} AND ${p.tempo[1] * 2})`
        : Prisma.empty;
      const rows = await this.prisma.$queryRaw<{ id: string }[]>`
        SELECT t.id::text AS id FROM track_audio_features f JOIN tracks t ON t.id = f.track_id
        WHERE t.status = 'published' AND t.deleted_at IS NULL ${energy} ${tempo}
        ORDER BY random() LIMIT ${Math.ceil(pool / 2)}`;
      matched.push(...rows.map((r) => r.id));
    }
    if (s.activity) {
      const rows = await this.prisma.trackActivity.findMany({
        where: { activity: s.activity, track: { status: 'published', deletedAt: null } },
        select: { trackId: true },
        take: pool,
      });
      matched.push(...shuffle(rows.map((r) => r.trackId)));
    }
    const [{ n }] = await this.prisma.$queryRaw<
      { n: number }[]
    >`SELECT GREATEST(reltuples, 0)::float8 AS n FROM pg_class WHERE relname = 'tracks'`;
    const pct = n > 0 ? Math.min(100, Math.max(0.01, (pool * 300) / n)) : 100;
    const random = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT id::text AS id FROM tracks TABLESAMPLE SYSTEM (${pct})
      WHERE status = 'published' AND deleted_at IS NULL ORDER BY random() LIMIT ${pool}`;
    return [...new Set([...matched, ...random.map((r) => r.id)])];
  }

  // ---------------------------------------------------------------- fikr-mulohaza
  async feedback(
    sid: string,
    input: { trackId: string; kind: OqimFeedbackKind; positionMs: number },
    userId: string,
  ): Promise<OqimFeedbackResult> {
    const cfg = await this.settings.get('oqim_config');
    await this.load(userId, sid, cfg);
    if (
      !(await this.redis.sismember(k.seen(userId, sid), input.trackId)) &&
      !(await this.inRecent(userId, sid, input.trackId))
    ) {
      throw Errors.notFound("Trek bu oqimda yo'q", 'OQIM_TRACK_NOT_IN_SESSION');
    }
    const earlySkip = input.kind === 'skip' && input.positionMs < cfg.earlySkipSec * 1000;
    const excluded = input.kind === 'dislike' || input.kind === 'less_like_this';
    // Bir trek + tur bo'yicha bir marta (qayta yuborish og'irlikni "pompa" qilmasin).
    const fresh = await this.redis.sadd(k.feedback(userId, sid), `${input.trackId}:${input.kind}`);
    await this.redis.expire(k.feedback(userId, sid), cfg.sessionTtlHours * 3600);
    if (input.kind === 'dislike') await this.dislikes.add(userId, input.trackId, 'oqim');
    if (!fresh) return { accepted: true, excluded, earlySkip };

    const row = await this.prisma.track.findUnique({
      where: { id: input.trackId },
      select: META_SELECT,
    });
    // Shaxsiy tavsiyalar o'chiq — xatti-harakat eslab qolinmaydi (aniq "kerak emas" sessiyada baribir chiqariladi).
    if (row && !(await this.recs.personalized(userId))) {
      if (excluded)
        await this.redis
          .multi()
          .sadd(k.excluded(userId, sid), input.trackId)
          .expire(k.excluded(userId, sid), cfg.sessionTtlHours * 3600)
          .exec();
    } else if (row) {
      const c = toCandidate(row, false);
      const next = applyDeltas(
        await this.weights(userId, sid),
        feedbackDeltas(input.kind, earlySkip, c, cfg),
        cfg.weightDecay,
      );
      const ttl = cfg.sessionTtlHours * 3600;
      const m = this.redis.multi().del(k.weights(userId, sid));
      if (Object.keys(next).length)
        m.hset(k.weights(userId, sid), next).expire(k.weights(userId, sid), ttl);
      if (excluded)
        m.sadd(k.excluded(userId, sid), input.trackId).expire(k.excluded(userId, sid), ttl);
      if (input.kind === 'like' || input.kind === 'complete')
        m.lpush(k.positive(userId, sid), input.trackId)
          .ltrim(k.positive(userId, sid), 0, 19)
          .expire(k.positive(userId, sid), ttl);
      await m.exec();
    }
    return { accepted: true, excluded, earlySkip };
  }

  private async inRecent(userId: string, sid: string, trackId: string): Promise<boolean> {
    return (await this.redis.lrange(k.recent(userId, sid), 0, 99)).includes(trackId);
  }
}

function interleave(...lists: string[][]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (let i = 0; lists.some((l) => i < l.length); i++) {
    for (const l of lists) {
      const id = l[i];
      if (id && !seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
  }
  return out;
}

function shuffle<T>(xs: T[]): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
