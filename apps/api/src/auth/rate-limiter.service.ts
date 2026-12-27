import { Inject, Injectable } from '@nestjs/common';
import Redis from 'ioredis';
import { REDIS } from '../redis/redis.module';

export interface HitResult {
  allowed: boolean;
  count: number;
  retryAfterSec: number;
}

/** Redis asosidagi oddiy fixed-window hisoblagich (telefon/IP/qurilma bo'yicha cheklovlar uchun). */
@Injectable()
export class RateLimiterService {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async hit(key: string, limit: number, windowSec: number): Promise<HitResult> {
    const k = `rl:${key}:${windowSec}`;
    const res = await this.redis.multi().incr(k).ttl(k).exec();
    const count = Number(res?.[0]?.[1] ?? 0);
    let ttl = Number(res?.[1]?.[1] ?? -1);
    if (ttl < 0) {
      await this.redis.expire(k, windowSec);
      ttl = windowSec;
    }
    return { allowed: count <= limit, count, retryAfterSec: ttl };
  }

  async peek(key: string, windowSec: number): Promise<number> {
    return Number((await this.redis.get(`rl:${key}:${windowSec}`)) ?? 0);
  }

  async reset(key: string, windowSec: number): Promise<void> {
    await this.redis.del(`rl:${key}:${windowSec}`);
  }

  async setLock(key: string, seconds: number): Promise<void> {
    await this.redis.set(`lock:${key}`, '1', 'EX', seconds);
  }

  /** Qolgan bloklash vaqti (soniya), bloklanmagan bo'lsa 0. */
  async lockTtl(key: string): Promise<number> {
    const ttl = await this.redis.ttl(`lock:${key}`);
    return ttl > 0 ? ttl : 0;
  }
}
