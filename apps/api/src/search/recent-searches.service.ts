import { Inject, Injectable } from '@nestjs/common';
import type { RecentSearches, RecordRecentSearch } from '@zornavo/shared';
import Redis from 'ioredis';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS } from '../redis/redis.module';
import { SettingsService } from '../settings/settings.service';
import { normalizeQuery } from './transliterate';

const TTL_SEC = 90 * 24 * 3600;
const zkey = (userId: string) => `search:recent:${userId}`;
const hkey = (userId: string) => `search:recent:meta:${userId}`;

/**
 * Foydalanuvchining so'nggi qidiruvlari — Redis (ZSET: normallashgan so'rov → vaqt, HASH: tafsilot), cheklangan
 * (`search_config.recentLimit`), 90 kun TTL. Analitika uchun `search_history` jadvaliga ham yoziladi;
 * tozalashda ikkalasi ham o'chiriladi. Kalit foydalanuvchi ID'si bilan — boshqa foydalanuvchi ko'ra olmaydi.
 */
@Injectable()
export class RecentSearchesService {
  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  async list(userId: string): Promise<RecentSearches> {
    const { recentLimit } = await this.settings.get('search_config');
    const members = await this.redis.zrevrange(zkey(userId), 0, recentLimit - 1);
    if (!members.length) return { items: [] };
    const metas = await this.redis.hmget(hkey(userId), ...members);
    const items = metas.flatMap((m) => {
      if (!m) return [];
      try {
        const v = JSON.parse(m) as RecentSearches['items'][number];
        return [
          {
            query: v.query,
            clickedType: v.clickedType ?? null,
            clickedId: v.clickedId ?? null,
            at: v.at,
          },
        ];
      } catch {
        return [];
      }
    });
    return { items };
  }

  async record(userId: string, input: RecordRecentSearch): Promise<RecentSearches> {
    const { recentLimit } = await this.settings.get('search_config');
    const member = normalizeQuery(input.query);
    const now = Date.now();
    const meta = JSON.stringify({
      query: input.query,
      clickedType: input.clickedType ?? null,
      clickedId: input.clickedId ?? null,
      at: new Date(now).toISOString(),
    });
    const removed = await this.redis
      .multi()
      .zadd(zkey(userId), now, member)
      .hset(hkey(userId), member, meta)
      .zrange(zkey(userId), 0, -(recentLimit + 1))
      .zremrangebyrank(zkey(userId), 0, -(recentLimit + 1))
      .expire(zkey(userId), TTL_SEC)
      .expire(hkey(userId), TTL_SEC)
      .exec();
    const overflow = (removed?.[2]?.[1] as string[] | undefined) ?? [];
    if (overflow.length) await this.redis.hdel(hkey(userId), ...overflow);
    await this.prisma.searchHistory.create({
      data: {
        userId,
        query: input.query,
        clickedType: input.clickedType ?? null,
        clickedId: input.clickedId ?? null,
      },
    });
    return this.list(userId);
  }

  async remove(userId: string, query?: string): Promise<void> {
    if (!query) {
      await this.redis.del(zkey(userId), hkey(userId));
      await this.prisma.searchHistory.deleteMany({ where: { userId } });
      return;
    }
    const member = normalizeQuery(query);
    await this.redis.multi().zrem(zkey(userId), member).hdel(hkey(userId), member).exec();
    await this.prisma.searchHistory.deleteMany({
      where: { userId, query: { equals: query, mode: 'insensitive' } },
    });
  }

  async queries(userId: string): Promise<string[]> {
    return (await this.list(userId)).items.map((i) => i.query);
  }
}
