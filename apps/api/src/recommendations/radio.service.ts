import { Inject, Injectable } from '@nestjs/common';
import type { RadioBatch, StartRadio, TrackSummary } from '@zornavo/shared';
import Redis from 'ioredis';
import { randomUUID } from 'node:crypto';
import { Errors } from '../common/errors/app-exception';
import { CatalogReadService } from '../discovery/common/catalog-read.service';
import type { Viewer } from '../discovery/common/viewer';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS } from '../redis/redis.module';
import { SettingsService } from '../settings/settings.service';
import { NeighboursStore } from './neighbours.store';
import { DislikesService } from './oqim/dislikes.service';
import { PopularityService } from './popularity.service';

const SESSION_TTL_SEC = 6 * 3600;
const MAX_SEEN = 2000;
/** Qayta aylanishda darhol takrorlanmaydigan oxirgi treklar soni (katalog katta bo'lganda). */
const RECENT_KEEP = 50;
const sessionKey = (userId: string, sid: string) => `radio:${userId}:${sid}`;
const seenKey = (userId: string, sid: string) => `radio:${userId}:${sid}:seen`;
const recentKey = (userId: string, sid: string) => `radio:${userId}:${sid}:recent`;

interface RadioSession {
  seedType: 'track' | 'artist' | 'album';
  seedId: string;
  title: string;
  genreId: string | null;
  artistIds: string[];
  /** Albom radiosi: albom treklari — co-occurrence urug'lari. */
  seedTrackIds?: string[];
}

/** Bo'lak ichida aralashtirish (har safar bir xil tartib bo'lmasin, lekin relevantlik saqlansin). */
function shuffleWithin<T>(xs: T[], chunk = 8): T[] {
  const out: T[] = [];
  for (let i = 0; i < xs.length; i += chunk) {
    const part = xs.slice(i, i + chunk);
    for (let j = part.length - 1; j > 0; j--) {
      const k = Math.floor(Math.random() * (j + 1));
      [part[j], part[k]] = [part[k], part[j]];
    }
    out.push(...part);
  }
  return out;
}

/**
 * Trek/artist/albom radiosi — cheksiz navbat (bepul "To'lqin" dvigateli: oqim huquqi bo'lmaganda klient shuni ishlatadi). Sessiya Redis'da (6 soat, kalitda foydalanuvchi ID'si — boshqa
 * foydalanuvchi sessiyasi 404). Nomzodlar: co-occurrence qo'shnilari (urug' + oxirgi ijro etilganlar),
 * o'xshash artistlar, shu artistlar, janr mashhurlari, umumiy mashhurlar. Takrorlanmaydi (seen to'plami),
 * explicit filtri va hudud qoidalari qo'llanadi; bitta paketda bir artistdan `radioMaxPerArtist` dan ko'p emas.
 * Hamma nomzod tugasa, eski "ko'rilgan"lar tozalanadi (oxirgilari saqlanadi) — navbat tugamaydi.
 */
@Injectable()
export class RadioService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly read: CatalogReadService,
    private readonly neighbours: NeighboursStore,
    private readonly popularity: PopularityService,
    private readonly settings: SettingsService,
    private readonly dislikes: DislikesService,
  ) {}

  async start(input: StartRadio, viewer: Viewer & { userId: string }): Promise<RadioBatch> {
    let session: RadioSession;
    let first: TrackSummary[] = [];
    if (input.seedType === 'track') {
      const [track] = await this.read.tracksByIds([input.seedId], viewer);
      if (!track) throw Errors.notFound('Trek topilmadi');
      const row = await this.prisma.track.findUnique({
        where: { id: input.seedId },
        select: { genreId: true },
      });
      session = {
        seedType: 'track',
        seedId: track.id,
        title: track.title,
        genreId: row?.genreId ?? null,
        artistIds: track.artists.map((a) => a.id),
      };
      first = [track];
    } else if (input.seedType === 'album') {
      // Bepul "Albomdan to'lqin": albom treklarining ijrochilari, eng ko'p janri va qo'shnilari.
      const album = await this.prisma.album.findFirst({
        where: { AND: [{ id: input.seedId }, this.read.visibleAlbumWhere(viewer)] },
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
        select: { id: true, genreId: true, artists: { select: { artistId: true, role: true } } },
        take: 50,
      });
      const count = new Map<string, number>();
      for (const r of rows) if (r.genreId) count.set(r.genreId, (count.get(r.genreId) ?? 0) + 1);
      const genreId = [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
      const artistIds = [
        ...new Set(
          rows.flatMap((r) => r.artists.filter((a) => a.role === 'primary').map((a) => a.artistId)),
        ),
      ];
      session = {
        seedType: 'album',
        seedId: album.id,
        title: album.title,
        genreId,
        artistIds,
        seedTrackIds: rows.slice(0, 5).map((r) => r.id),
      };
    } else {
      const artist = await this.prisma.artist.findFirst({
        where: { id: input.seedId, ...this.read.visibleArtistWhere() },
        select: { id: true, name: true },
      });
      if (!artist) throw Errors.notFound('Artist topilmadi');
      const g = await this.prisma.track.groupBy({
        by: ['genreId'],
        where: {
          artists: { some: { artistId: artist.id } },
          genreId: { not: null },
          status: 'published',
        },
        _count: true,
        orderBy: { _count: { genreId: 'desc' } },
        take: 1,
      });
      session = {
        seedType: 'artist',
        seedId: artist.id,
        title: artist.name,
        genreId: g[0]?.genreId ?? null,
        artistIds: [artist.id],
      };
    }
    const sid = randomUUID();
    await this.redis.set(
      sessionKey(viewer.userId, sid),
      JSON.stringify(session),
      'EX',
      SESSION_TTL_SEC,
    );
    if (first.length)
      await this.markSeen(
        viewer.userId,
        sid,
        first.map((t) => t.id),
      );
    const rest = await this.generate(viewer, sid, session, input.limit - first.length);
    return {
      sessionId: sid,
      seed: { type: session.seedType, id: session.seedId, title: session.title },
      tracks: [...first, ...rest],
    };
  }

  async next(sid: string, limit: number, viewer: Viewer & { userId: string }): Promise<RadioBatch> {
    const raw = /^[0-9a-f-]{36}$/i.test(sid)
      ? await this.redis.get(sessionKey(viewer.userId, sid))
      : null;
    if (!raw)
      throw Errors.notFound('Radio sessiyasi topilmadi yoki muddati tugagan', 'RADIO_NOT_FOUND');
    const session = JSON.parse(raw) as RadioSession;
    await this.redis.expire(sessionKey(viewer.userId, sid), SESSION_TTL_SEC);
    const tracks = await this.generate(viewer, sid, session, limit);
    return {
      sessionId: sid,
      seed: { type: session.seedType, id: session.seedId, title: session.title },
      tracks,
    };
  }

  private async markSeen(userId: string, sid: string, ids: string[]) {
    if (!ids.length) return;
    await this.redis
      .multi()
      .sadd(seenKey(userId, sid), ...ids)
      .expire(seenKey(userId, sid), SESSION_TTL_SEC)
      .lpush(recentKey(userId, sid), ...ids)
      .ltrim(recentKey(userId, sid), 0, RECENT_KEEP - 1)
      .expire(recentKey(userId, sid), SESSION_TTL_SEC)
      .exec();
  }

  private async resetSeen(userId: string, sid: string, keepMax = RECENT_KEEP) {
    const n = Math.min(RECENT_KEEP, keepMax);
    const keep = n > 0 ? await this.redis.lrange(recentKey(userId, sid), 0, n - 1) : [];
    await this.redis
      .multi()
      .del(seenKey(userId, sid))
      .sadd(seenKey(userId, sid), ...(keep.length ? keep : ['-']))
      .expire(seenKey(userId, sid), SESSION_TTL_SEC)
      .exec();
  }

  /** Nomzod manbalari tartib bilan (har biri — ID'lar ro'yxati), dangasa hisoblanadi. */
  private sources(
    session: RadioSession,
    recent: string[],
    seen: Set<string>,
  ): (() => Promise<string[]>)[] {
    const nb = async (ids: string[]) => {
      const lists = await Promise.all(ids.map((id) => this.neighbours.trackNeighbours(id, 100)));
      const acc = new Map<string, number>();
      lists.forEach((l, i) =>
        l.forEach((n) => acc.set(n.id, (acc.get(n.id) ?? 0) + n.score / (i + 1))),
      );
      return shuffleWithin([...acc.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id));
    };
    const relatedArtists = async () => {
      const lists = await Promise.all(
        session.artistIds.map((a) => this.neighbours.artistNeighbours(a, 10)),
      );
      return lists.flat().map((n) => n.id);
    };
    const exclude = () => [...seen].slice(-1000);
    return [
      () =>
        nb(
          session.seedType === 'track'
            ? [session.seedId, ...recent.slice(0, 5)]
            : [...(session.seedTrackIds ?? []), ...recent.slice(0, 5)],
        ),
      async () =>
        shuffleWithin(
          await this.popularity.popularTrackIds({
            days: 90,
            limit: 60,
            artistIds: session.artistIds,
            excludeIds: exclude(),
          }),
        ),
      async () => {
        const related = await relatedArtists();
        return related.length
          ? shuffleWithin(
              await this.popularity.popularTrackIds({
                days: 90,
                limit: 80,
                artistIds: related,
                excludeIds: exclude(),
              }),
            )
          : [];
      },
      async () =>
        session.genreId
          ? shuffleWithin(
              await this.popularity.popularTrackIds({
                days: 28,
                limit: 100,
                genreId: session.genreId,
                excludeIds: exclude(),
              }),
            )
          : [],
      async () =>
        shuffleWithin(
          await this.popularity.popularTrackIds({ days: 28, limit: 100, excludeIds: exclude() }),
        ),
    ];
  }

  private async generate(
    viewer: Viewer & { userId: string },
    sid: string,
    session: RadioSession,
    limit: number,
    retried = false,
  ): Promise<TrackSummary[]> {
    if (limit <= 0) return [];
    const { radioMaxPerArtist } = await this.settings.get('recs_config');
    const seen = new Set(await this.redis.smembers(seenKey(viewer.userId, sid)));
    // Doimiy "yoqmadi" ro'yxati radioga ham kirmaydi (seen to'plamiga yozilmaydi — faqat shu hisobda).
    for (const id of await this.dislikes.ids(viewer.userId)) seen.add(id);
    const recent = await this.redis.lrange(recentKey(viewer.userId, sid), 0, 9);
    const out: TrackSummary[] = [];
    const perArtist = new Map<string, number>();
    for (const source of this.sources(session, recent, seen)) {
      if (out.length >= limit) break;
      const ids = (await source()).filter((id) => !seen.has(id));
      for (let i = 0; i < ids.length && out.length < limit; i += 50) {
        const batch = await this.read.tracksByIds(ids.slice(i, i + 50), viewer);
        for (const t of batch) {
          if (out.length >= limit || seen.has(t.id)) continue;
          const a = t.artists[0]?.id ?? '';
          if ((perArtist.get(a) ?? 0) >= radioMaxPerArtist) continue;
          perArtist.set(a, (perArtist.get(a) ?? 0) + 1);
          seen.add(t.id);
          out.push(t);
        }
      }
    }
    await this.markSeen(
      viewer.userId,
      sid,
      out.map((t) => t.id),
    );
    if (out.length < limit && !retried) {
      // Katalog tugadi: eski "ko'rilgan"larni tozalab qayta aylanamiz.
      // Oxirgi eshitilganlar kutadi, lekin mavjud treklarning yarmidan ko'pi emas — katalog kichik bo'lsa ham to'xtamaydi.
      const available = await this.read.countVisible(
        viewer,
        [...(await this.dislikes.ids(viewer.userId))],
        RECENT_KEEP * 2,
      );
      await this.resetSeen(viewer.userId, sid, Math.floor(available / 2));
      const more = await this.generate(viewer, sid, session, limit - out.length, true);
      out.push(...more);
    }
    if ((await this.redis.scard(seenKey(viewer.userId, sid))) > MAX_SEEN) {
      await this.resetSeen(viewer.userId, sid);
    }
    return out;
  }
}
