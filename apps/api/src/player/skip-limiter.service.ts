import { Inject, Injectable } from '@nestjs/common';
import type Redis from 'ioredis';
import { randomUUID } from 'node:crypto';
import { REDIS } from '../redis/redis.module';

const WINDOW_MS = 3600_000;
/** Sirpanuvchi 1 soatlik oyna (sorted set). Atomar: tekshirish + qo'shish bitta Lua skriptda. */
const CONSUME = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local win = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
redis.call('ZREMRANGEBYSCORE', key, 0, now - win)
local n = redis.call('ZCARD', key)
if limit > 0 and n >= limit then
  local o = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  return {0, n, tonumber(o[2])}
end
redis.call('ZADD', key, now, ARGV[4])
redis.call('PEXPIRE', key, win)
return {1, n + 1, 0}
`;

export interface SkipResult {
  allowed: boolean;
  used: number;
  /** Rad etilganda: keyingi skip qachon mumkin (soniya). */
  retryAfterSec: number;
}

/** Bepul foydalanuvchilar uchun skip limiti (server tomonda, Redis). */
@Injectable()
export class SkipLimiterService {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  private key(userId: string) {
    return `skip:v1:${userId}`;
  }

  async consume(userId: string, limit: number, now = Date.now()): Promise<SkipResult> {
    const [ok, used, oldest] = (await this.redis.eval(
      CONSUME,
      1,
      this.key(userId),
      now,
      WINDOW_MS,
      limit,
      `${now}:${randomUUID()}`,
    )) as [number, number, number];
    return {
      allowed: ok === 1,
      used,
      retryAfterSec: ok === 1 ? 0 : Math.max(1, Math.ceil((oldest + WINDOW_MS - now) / 1000)),
    };
  }

  async used(userId: string, now = Date.now()): Promise<number> {
    return this.redis.zcount(this.key(userId), now - WINDOW_MS, '+inf');
  }
}
