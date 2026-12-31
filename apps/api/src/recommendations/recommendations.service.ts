import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  DISCOVERY_CACHE_TAGS,
  LOCALES,
  type AlbumSummary,
  type CollectionDetail,
  type Locale,
  type Recommendations,
  type TrackSummary,
} from '@zornavo/shared';
import { randomBytes } from 'node:crypto';
import { isoDate, periodContaining } from '../charts/chart-period';
import { CatalogReadService, PLAYLIST_INCLUDE } from '../discovery/common/catalog-read.service';
import { DiscoveryCacheService } from '../discovery/common/discovery-cache.service';
import type { Viewer } from '../discovery/common/viewer';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { recommendationsPersonalized } from '../privacy/preferences';
import { DISCOVER_WEEKLY } from './discover-weekly';
import { NeighboursStore } from './neighbours.store';
import { DislikesService } from './oqim/dislikes.service';
import { PopularityService } from './popularity.service';

/** "Siz uchun" keshi (s). */
const FOR_YOU_TTL_SEC = 300;

const DW_TITLE: Record<Locale, string> = {
  'uz-Latn': 'Haftalik kashfiyot',
  'uz-Cyrl': 'Ҳафталик кашфиёт',
  ru: 'Открытия недели',
  en: 'Discover Weekly',
};
const DW_DESCRIPTION: Record<Locale, string> = {
  'uz-Latn': 'Siz uchun har dushanba yangilanadigan tanlov: yangi qoʻshiqlar va artistlar.',
  'uz-Cyrl': 'Сиз учун ҳар душанба янгиланадиган танлов: янги қўшиқлар ва артистлар.',
  ru: 'Подборка для вас, обновляется каждый понедельник: новые песни и артисты.',
  en: 'Your personal mix of new music, refreshed every Monday.',
};
/** Shaxsiy tavsiyalar o'chirilgan: tarix ishlatilmaydi, tanlov hamma uchun ommabop treklardan. */
const DW_DESCRIPTION_GENERIC: Record<Locale, string> = {
  'uz-Latn': 'Ommabop qoʻshiqlardan haftalik tanlov. Tinglash tarixingiz hisobga olinmaydi.',
  'uz-Cyrl': 'Оммабоп қўшиқлардан ҳафталик танлов. Тинглаш тарихингиз ҳисобга олинмайди.',
  ru: 'Подборка популярных песен недели. Ваша история прослушиваний не учитывается.',
  en: 'A weekly selection of popular songs. Your listening history is not used.',
};

/** Fractional rank (playlist_tracks.rank, "C" collation): tartib bo'yicha o'sib boradigan satrlar. */
export const rankAt = (i: number) => `a${i.toString(36).padStart(5, '0')}`;

/**
 * Tavsiyalar: "siz uchun", "chunki siz tingladingiz", kuzatilgan artistlarning yangi relizlari, Discover Weekly
 * (tizim pleylisti, `playlists.kind = 'system'`, `metadata.system = 'discover_weekly'`, egasi — foydalanuvchi,
 * private), artistlarning oylik tinglovchilari (28 kun noyob, kechasi).
 */
@Injectable()
export class RecommendationsService {
  private readonly logger = new Logger(RecommendationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly read: CatalogReadService,
    private readonly neighbours: NeighboursStore,
    private readonly popularity: PopularityService,
    private readonly settings: SettingsService,
    private readonly cache: DiscoveryCacheService,
    private readonly dislikes: DislikesService,
  ) {}

  /** Foydalanuvchi shaxsiy tavsiyalarga ruxsat berganmi (`users.preferences.personalizedRecommendations`). */
  async personalized(userId: string): Promise<boolean> {
    const u = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { preferences: true },
    });
    return recommendationsPersonalized(u?.preferences);
  }

  /** Foydalanuvchining oxirgi `days` kunda eng ko'p tinglagan treklari (urug'lar). */
  async seeds(
    userId: string,
    days: number,
    limit: number,
  ): Promise<{ trackId: string; n: number }[]> {
    const rows = await this.prisma.$queryRaw<{ track_id: string; n: number }[]>`
      SELECT pe.track_id::text AS track_id, count(*)::int AS n
      FROM play_events pe
      JOIN users u ON u.id = pe.user_id
      WHERE pe.user_id = ${userId}::uuid AND pe.occurred_at >= now() - make_interval(days => ${days}::int)
        AND (u.history_cleared_at IS NULL OR pe.occurred_at > u.history_cleared_at)
      GROUP BY pe.track_id ORDER BY n DESC, max(pe.occurred_at) DESC LIMIT ${limit}`;
    return rows.map((r) => ({ trackId: r.track_id, n: Number(r.n) }));
  }

  async playedSet(userId: string, days: number): Promise<Set<string>> {
    const rows = await this.prisma.$queryRaw<{ track_id: string }[]>`
      SELECT DISTINCT track_id::text AS track_id FROM play_events
      WHERE user_id = ${userId}::uuid AND occurred_at >= now() - make_interval(days => ${days}::int)`;
    return new Set(rows.map((r) => r.track_id));
  }

  /** Urug'lar qo'shnilarini og'irlik bilan yig'adi (seed og'irligi = log(1 + tinglashlar)). */
  async scoreCandidates(
    seeds: { trackId: string; n: number }[],
    exclude: Set<string>,
  ): Promise<string[]> {
    const acc = new Map<string, number>();
    const lists = await Promise.all(
      seeds.map((s) => this.neighbours.trackNeighbours(s.trackId, 50)),
    );
    seeds.forEach((s, i) => {
      const w = Math.log1p(s.n);
      for (const nb of lists[i]) {
        if (exclude.has(nb.id)) continue;
        acc.set(nb.id, (acc.get(nb.id) ?? 0) + w * nb.score);
      }
    });
    return [...acc.entries()]
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
      .map(([id]) => id);
  }

  /** Urug' treklar janrlari (sovuq start zaxirasi uchun). */
  private async seedGenres(trackIds: string[]): Promise<string[]> {
    if (!trackIds.length) return [];
    const rows = await this.prisma.track.groupBy({
      by: ['genreId'],
      where: { id: { in: trackIds }, genreId: { not: null } },
      _count: true,
      orderBy: { _count: { genreId: 'desc' } },
      take: 3,
    });
    return rows.flatMap((r) => (r.genreId ? [r.genreId] : []));
  }

  /**
   * "Siz uchun". Kirgan foydalanuvchi uchun natija (liked belgisisiz) 5 daqiqa keshlanadi: hisoblash play_events,
   * qo'shnilar va mashhurlik zaxirasi bo'yicha 10+ so'rov — har bosh sahifa ochilishida qayta hisoblash shart emas
   * (docs/LOAD-TESTING.md). `liked` har safar yangidan qo'yiladi. Shaxsiy tavsiyalar o'chirilgan bo'lsa — bo'sh
   * (tekshiruv keshdan oldin: eski shaxsiy natija ham berilmaydi).
   */
  async forYou(viewer: Viewer, limit: number): Promise<TrackSummary[]> {
    if (!viewer.userId) return this.popularity.popularTracks({ days: 7, limit }, viewer);
    const userId = viewer.userId;
    if (!(await this.personalized(userId))) return [];
    const tracks = await this.cache.wrap(
      `recs:fy:${userId}:${limit}:${viewer.country}:${viewer.hideExplicit ? 1 : 0}`,
      [DISCOVERY_CACHE_TAGS.catalog],
      FOR_YOU_TTL_SEC,
      () => this.computeForYou(userId, { ...viewer, userId: undefined }, limit),
    );
    // "Yoqmadi" — keshdan keyin ham filtrlanadi (yangi dislike 5 daqiqa kutmasin).
    const disliked = await this.dislikes.ids(userId);
    return this.read.annotateLiked(
      tracks.filter((t) => !disliked.has(t.id)),
      userId,
    );
  }

  private async computeForYou(
    userId: string,
    viewer: Viewer,
    limit: number,
  ): Promise<TrackSummary[]> {
    const seeds = await this.seeds(userId, 30, 20);
    const recent = await this.playedSet(userId, 14);
    for (const id of await this.dislikes.ids(userId)) recent.add(id);
    const ids = await this.scoreCandidates(seeds, recent);
    const out = (await this.read.tracksByIds(ids.slice(0, limit * 2), viewer)).slice(0, limit);
    if (out.length < limit) {
      const seen = new Set([...recent, ...out.map((t) => t.id)]);
      for (const genreId of [...(await this.seedGenres(seeds.map((s) => s.trackId))), null]) {
        const more = await this.popularity.popularTracks(
          { days: 28, limit: limit - out.length, genreId, excludeIds: seen },
          viewer,
        );
        for (const t of more) {
          seen.add(t.id);
          out.push(t);
        }
        if (out.length >= limit) break;
      }
    }
    return out.slice(0, limit);
  }

  async becauseYouListened(
    viewer: Viewer,
    seedsCount = 3,
    perSeed = 10,
  ): Promise<Recommendations['becauseYouListened']> {
    if (!viewer.userId || !(await this.personalized(viewer.userId))) return [];
    const seeds = await this.seeds(viewer.userId, 14, seedsCount * 2);
    const recent = await this.playedSet(viewer.userId, 7);
    for (const id of await this.dislikes.ids(viewer.userId)) recent.add(id);
    const out: Recommendations['becauseYouListened'] = [];
    for (const s of seeds) {
      if (out.length >= seedsCount) break;
      const [seedTrack] = await this.read.tracksByIds([s.trackId], viewer);
      if (!seedTrack) continue;
      const nb = (await this.neighbours.trackNeighbours(s.trackId, perSeed * 3))
        .map((n) => n.id)
        .filter((id) => !recent.has(id) && id !== s.trackId);
      let tracks = (await this.read.tracksByIds(nb, viewer)).slice(0, perSeed);
      if (!tracks.length) {
        // Qo'shni yo'q (yangi trek) — shu artistlarning boshqa mashhur treklari.
        tracks = await this.popularity.popularTracks(
          {
            days: 28,
            limit: perSeed,
            artistIds: seedTrack.artists.map((a) => a.id),
            excludeIds: [s.trackId, ...recent],
          },
          viewer,
        );
      }
      if (tracks.length) out.push({ seed: seedTrack, tracks });
    }
    return out;
  }

  /** Foydalanuvchi o'zi obuna bo'lgan artistlar (tarix asosidagi tavsiya emas — o'chirilganda ham ko'rinadi): oxirgi 60 kundagi relizlar. */
  async newFromFollowed(viewer: Viewer, limit: number): Promise<AlbumSummary[]> {
    if (!viewer.userId) return [];
    const since = new Date(Date.now() - 60 * 86_400_000);
    return this.read.albums(
      {
        artists: { some: { artist: { followers: { some: { userId: viewer.userId } } } } },
        OR: [{ releaseDate: { gte: since } }, { publishedAt: { gte: since } }],
      },
      viewer,
      { take: limit },
    );
  }

  async recommendations(viewer: Viewer): Promise<Recommendations> {
    const [personalized, forYou, becauseYouListened, newFromFollowed] = await Promise.all([
      viewer.userId ? this.personalized(viewer.userId) : false,
      this.forYou(viewer, 20),
      this.becauseYouListened(viewer),
      this.newFromFollowed(viewer, 20),
    ]);
    return { personalized, forYou, becauseYouListened, newFromFollowed };
  }

  // ---------- Discover Weekly ----------
  private async findDiscoverWeekly(userId: string) {
    return this.prisma.playlist.findFirst({
      where: {
        ownerUserId: userId,
        kind: 'system',
        deletedAt: null,
        metadata: { path: ['system'], equals: DISCOVER_WEEKLY },
      },
      include: PLAYLIST_INCLUDE,
    });
  }

  /** Foydalanuvchi uchun shu haftaning pleylistini yaratadi/yangilaydi (idempotent). */
  async generateDiscoverWeekly(userId: string): Promise<string | null> {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: { id: true, hideExplicit: true, locale: true, preferences: true },
    });
    if (!user) return null;
    const personalized = recommendationsPersonalized(user.preferences);
    const cfg = await this.settings.get('recs_config');
    const viewer: Viewer = {
      userId,
      hideExplicit: user.hideExplicit,
      locale: ((LOCALES as readonly string[]).includes(user.locale)
        ? user.locale
        : 'uz-Latn') as Locale,
      country: await this.settings.get('default_territory'),
    };
    const seeds = personalized ? await this.seeds(userId, 28, 30) : [];
    const heard = personalized ? await this.playedSet(userId, cfg.windowDays) : [];
    const liked = personalized
      ? await this.prisma.trackLike.findMany({ where: { userId }, select: { trackId: true } })
      : [];
    const exclude = new Set([
      ...heard,
      ...liked.map((l) => l.trackId),
      ...(await this.dislikes.ids(userId)),
    ]);
    const ids = await this.scoreCandidates(seeds, exclude);
    const tracks = (
      await this.read.tracksByIds(ids.slice(0, cfg.discoverWeeklySize * 2), viewer)
    ).slice(0, cfg.discoverWeeklySize);
    if (tracks.length < cfg.discoverWeeklySize) {
      const seen = new Set([...exclude, ...tracks.map((t) => t.id)]);
      for (const genreId of [...(await this.seedGenres(seeds.map((s) => s.trackId))), null]) {
        const more = await this.popularity.popularTracks(
          { days: 28, limit: cfg.discoverWeeklySize - tracks.length, genreId, excludeIds: seen },
          viewer,
        );
        more.forEach((t) => {
          seen.add(t.id);
          tracks.push(t);
        });
        if (tracks.length >= cfg.discoverWeeklySize) break;
      }
    }
    // Bir artistdan ko'pi bilan 3 ta — xilma-xillik.
    const perArtist = new Map<string, number>();
    const picked = tracks.filter((t) => {
      const a = t.artists[0]?.id ?? t.id;
      const n = perArtist.get(a) ?? 0;
      perArtist.set(a, n + 1);
      return n < 3;
    });
    const weekStart = isoDate(periodContaining('weekly', new Date()).start);
    const durations = await this.prisma.track.findMany({
      where: { id: { in: picked.map((t) => t.id) } },
      select: { durationMs: true },
    });
    const durationSec = Math.round(durations.reduce((s, t) => s + t.durationMs, 0) / 1000);
    const existing = await this.findDiscoverWeekly(userId);
    const description = personalized ? DW_DESCRIPTION : DW_DESCRIPTION_GENERIC;
    const data = {
      title: DW_TITLE.en,
      titleI18n: DW_TITLE,
      description: description.en,
      descriptionI18n: description,
      coverColor: 'linear-gradient(135deg, #facc15, #09090b)',
      trackCount: picked.length,
      durationSec,
      metadata: {
        system: DISCOVER_WEEKLY,
        weekStart,
        personalized,
        generatedAt: new Date().toISOString(),
      } as Prisma.InputJsonValue,
    };
    return this.prisma.$transaction(async (tx) => {
      const pl = existing
        ? await tx.playlist.update({ where: { id: existing.id }, data })
        : await tx.playlist.create({
            data: {
              ...data,
              ownerUserId: userId,
              kind: 'system',
              visibility: 'private',
              shareToken: randomBytes(12).toString('base64url').slice(0, 16),
            },
          });
      await tx.playlistTrack.deleteMany({ where: { playlistId: pl.id } });
      if (picked.length) {
        await tx.playlistTrack.createMany({
          data: picked.map((t, i) => ({ playlistId: pl.id, trackId: t.id, rank: rankAt(i) })),
        });
      }
      return pl.id;
    });
  }

  /** Joriy haftaning pleylisti (bo'lmasa yoki eskirgan bo'lsa — darhol yaratiladi). Faqat egasi uchun. */
  async discoverWeekly(viewer: Viewer & { userId: string }): Promise<CollectionDetail> {
    const weekStart = isoDate(periodContaining('weekly', new Date()).start);
    let pl = await this.findDiscoverWeekly(viewer.userId);
    const meta = pl?.metadata as { weekStart?: string; personalized?: boolean } | null | undefined;
    if (
      meta?.weekStart !== weekStart ||
      (meta.personalized ?? true) !== (await this.personalized(viewer.userId))
    ) {
      await this.generateDiscoverWeekly(viewer.userId);
      pl = await this.findDiscoverWeekly(viewer.userId);
    }
    if (!pl) throw new Error('Discover Weekly yaratilmadi');
    const items = await this.prisma.playlistTrack.findMany({
      where: { playlistId: pl.id },
      orderBy: { rank: 'asc' },
      select: { trackId: true },
    });
    const tracks = await this.read.tracksByIds(
      items.map((i) => i.trackId),
      viewer,
    );
    const rows = await this.prisma.track.findMany({
      where: { id: { in: tracks.map((t) => t.id) } },
      select: { durationMs: true },
    });
    return {
      ...this.read.toCollection(pl, viewer.locale),
      trackCount: tracks.length,
      tracks,
      totalDurationSec: Math.round(rows.reduce((s, t) => s + t.durationMs, 0) / 1000),
    };
  }

  /** Worker: faol (oxirgi 28 kunda tinglagan) va shaxsiy tavsiyalarni o'chirmagan foydalanuvchilar uchun Discover Weekly. */
  async runDiscoverWeekly(userIds?: string[]): Promise<{ generated: number }> {
    const ids =
      userIds ??
      (
        await this.prisma.$queryRaw<{ user_id: string }[]>`
          SELECT DISTINCT pe.user_id::text AS user_id FROM play_events pe JOIN users u ON u.id = pe.user_id
          WHERE pe.occurred_at >= now() - interval '28 days' AND pe.counted
            AND u.preferences->'personalizedRecommendations' IS DISTINCT FROM 'false'::jsonb`
      ).map((r) => r.user_id);
    let generated = 0;
    for (const id of ids) {
      try {
        if (await this.generateDiscoverWeekly(id)) generated++;
      } catch (err) {
        this.logger.error({ err, userId: id }, 'Discover Weekly yaratilmadi');
      }
    }
    return { generated };
  }

  // ---------- Oylik tinglovchilar ----------
  /**
   * `artists.monthly_listeners` = oxirgi 28 kunda shu artist ijro etgan (track_artists — featured ham) treklarni
   * kamida bir marta hisoblangan tinglashda eshitgan noyob foydalanuvchilar. Har kecha aniq COUNT(DISTINCT)
   * (play_events BRIN + oylik partitsiyalar; ~28 kunlik oyna 1–2 partitsiya). Juda katta hajmda — kunlik
   * HyperLogLog (Redis PFADD `ml:<artist>:<kun>`, PFCOUNT 28 kalit) ga o'tish rejalashtirilgan (README).
   */
  async updateMonthlyListeners(): Promise<{ updated: number }> {
    const updated = await this.prisma.$executeRaw`
      WITH m AS (
        SELECT ta.artist_id, count(DISTINCT pe.user_id)::int AS c
        FROM play_events pe JOIN track_artists ta ON ta.track_id = pe.track_id
        WHERE pe.occurred_at >= now() - interval '28 days' AND pe.counted AND NOT pe.fraud_flagged
        GROUP BY ta.artist_id
      ), v AS (
        SELECT a.id, COALESCE(m.c, 0) AS c FROM artists a LEFT JOIN m ON m.artist_id = a.id
      )
      UPDATE artists a SET monthly_listeners = v.c FROM v WHERE a.id = v.id AND a.monthly_listeners <> v.c`;
    return { updated };
  }
}
