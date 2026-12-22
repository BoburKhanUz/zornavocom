import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Redis } from 'ioredis';
import { PrismaService } from '../../../api/src/prisma/prisma.service';
import { REDIS } from '../../../api/src/redis/redis.module';

/**
 * Tungi tavsiyalar vazifasi uchun integratsiya nuqtasi. Discovery jamoasi o'z dvigatelini shu token bilan
 * almashtiradi (`{ provide: RECOMMENDATIONS_ENGINE, useClass: ... }`). Standart dvigatel — oddiy, lekin haqiqiy:
 * birgalikda tinglash (co-listening) bo'yicha "o'xshash artistlar" (oxirgi 30 kun) → Redis
 * `reco:similar-artists:<artistId>` (JSON massiv: [{ artistId, score }], 48 soat TTL).
 */
export interface RecommendationsEngine {
  runNightly(date: string): Promise<Record<string, number>>;
}
export const RECOMMENDATIONS_ENGINE = Symbol('RECOMMENDATIONS_ENGINE');

export const SIMILAR_ARTISTS_KEY = (artistId: string) => `reco:similar-artists:${artistId}`;

@Injectable()
export class CoListeningRecommendations implements RecommendationsEngine {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  async runNightly(date: string): Promise<Record<string, number>> {
    const until = new Date(`${date}T00:00:00Z`);
    const from = new Date(until.getTime() - 30 * 86400_000 + 86400_000);
    // Har artist uchun: uning tinglovchilari boshqa qaysi artistlarni tinglagan (Jaccard'ga yaqin normallash).
    const rows = await this.prisma.$queryRaw<{ a: string; b: string; score: number }[]>(Prisma.sql`
      WITH ua AS (
        SELECT DISTINCT user_id, artist_id FROM play_events
        WHERE occurred_at >= ${from} AND occurred_at < ${new Date(until.getTime() + 86400_000)}
          AND artist_id IS NOT NULL AND counted AND NOT fraud_flagged
      ),
      sizes AS (SELECT artist_id, count(*)::float n FROM ua GROUP BY 1 HAVING count(*) >= 5),
      pairs AS (
        SELECT x.artist_id a, y.artist_id b, count(*)::float c
        FROM ua x JOIN ua y ON x.user_id = y.user_id AND x.artist_id <> y.artist_id
        JOIN sizes sx ON sx.artist_id = x.artist_id JOIN sizes sy ON sy.artist_id = y.artist_id
        GROUP BY 1, 2 HAVING count(*) >= 3
      ),
      scored AS (
        SELECT p.a, p.b, p.c / sqrt(sa.n * sb.n) AS score,
               row_number() OVER (PARTITION BY p.a ORDER BY p.c / sqrt(sa.n * sb.n) DESC) rn
        FROM pairs p JOIN sizes sa ON sa.artist_id = p.a JOIN sizes sb ON sb.artist_id = p.b
      )
      SELECT a::text, b::text, round(score::numeric, 4)::float AS score FROM scored WHERE rn <= 20`);
    const byArtist = new Map<string, { artistId: string; score: number }[]>();
    for (const r of rows) {
      const list = byArtist.get(r.a) ?? [];
      list.push({ artistId: r.b, score: r.score });
      byArtist.set(r.a, list);
    }
    const pipe = this.redis.pipeline();
    for (const [a, list] of byArtist) pipe.set(SIMILAR_ARTISTS_KEY(a), JSON.stringify(list), 'EX', 48 * 3600);
    if (byArtist.size) await pipe.exec();
    return { artists: byArtist.size, pairs: rows.length };
  }
}
