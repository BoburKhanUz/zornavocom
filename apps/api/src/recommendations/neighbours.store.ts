import { Inject, Injectable, Logger } from '@nestjs/common';
import Redis from 'ioredis';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS } from '../redis/redis.module';
import { SettingsService } from '../settings/settings.service';

/** Qo'shnilar Redis'da: `recs:nb:t:<trackId>` va `recs:nb:a:<artistId>` — ZSET (qo'shni → cosine ball), TTL 3 kun. */
const TTL_SEC = 3 * 24 * 3600;
export const trackKey = (id: string) => `recs:nb:t:${id}`;
export const artistKey = (id: string) => `recs:nb:a:${id}`;

export interface Neighbour {
  id: string;
  score: number;
}

/**
 * Item-based co-occurrence: oxirgi `windowDays` kun ichida bir foydalanuvchi tinglagan (hisoblangan, firibgarliksiz)
 * treklar juftliklari. Ball — cosine: co(a,b) / sqrt(users(a) · users(b)). Har foydalanuvchidan eng ko'p
 * tinglangan `maxTracksPerUser` trek olinadi (juftliklar portlashiga qarshi). Har trek uchun top-K qo'shni Redis'ga.
 * Xuddi shu hisob artistlar darajasida (track_artists orqali barcha ijrochilar) — "o'xshash artistlar".
 */
@Injectable()
export class NeighboursStore {
  private readonly logger = new Logger(NeighboursStore.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly settings: SettingsService,
  ) {}

  async compute(daysOverride?: number): Promise<{ tracks: number; artists: number }> {
    const cfg = await this.settings.get('recs_config');
    const days = daysOverride ?? cfg.windowDays;
    const trackRows = await this.prisma.$queryRaw<{ a: string; b: string; score: number }[]>`
      WITH ev AS (
        SELECT user_id, track_id, count(*) AS n, max(occurred_at) AS last
        FROM play_events
        WHERE occurred_at >= now() - make_interval(days => ${days}::int) AND counted AND NOT fraud_flagged
        GROUP BY user_id, track_id
      ), ut AS (
        SELECT user_id, track_id FROM (
          SELECT ev.*, row_number() OVER (PARTITION BY user_id ORDER BY n DESC, last DESC) AS rn FROM ev
        ) x WHERE rn <= ${cfg.maxTracksPerUser}::int
      ), tc AS (SELECT track_id, count(*)::float8 AS c FROM ut GROUP BY track_id),
      pairs AS (
        SELECT a.track_id AS ta, b.track_id AS tb, count(*)::float8 AS co
        FROM ut a JOIN ut b ON a.user_id = b.user_id AND a.track_id <> b.track_id
        GROUP BY 1, 2 HAVING count(*) >= ${cfg.minCooccurrence}::int
      ), scored AS (
        SELECT p.ta, p.tb, p.co / sqrt(ca.c * cb.c) AS score,
               row_number() OVER (PARTITION BY p.ta ORDER BY p.co / sqrt(ca.c * cb.c) DESC, p.co DESC, p.tb) AS rn
        FROM pairs p JOIN tc ca ON ca.track_id = p.ta JOIN tc cb ON cb.track_id = p.tb
      )
      SELECT ta::text AS a, tb::text AS b, score::float8 AS score FROM scored WHERE rn <= ${cfg.neighbours}::int`;
    const artistRows = await this.prisma.$queryRaw<{ a: string; b: string; score: number }[]>`
      WITH ev AS (
        SELECT pe.user_id, ta.artist_id, count(*) AS n
        FROM play_events pe JOIN track_artists ta ON ta.track_id = pe.track_id
        WHERE pe.occurred_at >= now() - make_interval(days => ${days}::int) AND pe.counted AND NOT pe.fraud_flagged
        GROUP BY pe.user_id, ta.artist_id
      ), ua AS (
        SELECT user_id, artist_id FROM (
          SELECT ev.*, row_number() OVER (PARTITION BY user_id ORDER BY n DESC) AS rn FROM ev
        ) x WHERE rn <= ${cfg.maxTracksPerUser}::int
      ), ac AS (SELECT artist_id, count(*)::float8 AS c FROM ua GROUP BY artist_id),
      pairs AS (
        SELECT a.artist_id AS aa, b.artist_id AS ab, count(*)::float8 AS co
        FROM ua a JOIN ua b ON a.user_id = b.user_id AND a.artist_id <> b.artist_id
        GROUP BY 1, 2 HAVING count(*) >= ${cfg.minCooccurrence}::int
      ), scored AS (
        SELECT p.aa, p.ab, p.co / sqrt(ca.c * cb.c) AS score,
               row_number() OVER (PARTITION BY p.aa ORDER BY p.co / sqrt(ca.c * cb.c) DESC, p.co DESC, p.ab) AS rn
        FROM pairs p JOIN ac ca ON ca.artist_id = p.aa JOIN ac cb ON cb.artist_id = p.ab
      )
      SELECT aa::text AS a, ab::text AS b, score::float8 AS score FROM scored WHERE rn <= ${cfg.neighbours}::int`;
    const tracks = await this.write(trackRows, trackKey);
    const artists = await this.write(artistRows, artistKey);
    this.logger.log({ tracks, artists, days }, "Tavsiya qo'shnilari hisoblandi");
    return { tracks, artists };
  }

  private async write(
    rows: { a: string; b: string; score: number }[],
    key: (id: string) => string,
  ): Promise<number> {
    const grouped = new Map<string, (string | number)[]>();
    for (const r of rows) {
      const arr = grouped.get(r.a) ?? [];
      arr.push(Number(r.score), r.b);
      grouped.set(r.a, arr);
    }
    let pipe = this.redis.pipeline();
    let n = 0;
    for (const [id, members] of grouped) {
      pipe
        .del(key(id))
        .zadd(key(id), ...members)
        .expire(key(id), TTL_SEC);
      if (++n % 500 === 0) {
        await pipe.exec();
        pipe = this.redis.pipeline();
      }
    }
    await pipe.exec();
    return grouped.size;
  }

  async trackNeighbours(id: string, k = 50): Promise<Neighbour[]> {
    return this.read(trackKey(id), k);
  }

  async artistNeighbours(id: string, k = 20): Promise<Neighbour[]> {
    return this.read(artistKey(id), k);
  }

  private async read(key: string, k: number): Promise<Neighbour[]> {
    try {
      const flat = await this.redis.zrevrange(key, 0, k - 1, 'WITHSCORES');
      const out: Neighbour[] = [];
      for (let i = 0; i < flat.length; i += 2)
        out.push({ id: flat[i], score: Number(flat[i + 1]) });
      return out;
    } catch {
      return [];
    }
  }
}
