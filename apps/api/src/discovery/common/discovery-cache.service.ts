import { Inject, Injectable, Logger } from '@nestjs/common';
import Redis from 'ioredis';
import { createHash } from 'node:crypto';
import { REDIS } from '../../redis/redis.module';

const PREFIX = 'dc:v1';
const TAG_PREFIX = 'dc:tag:';

/**
 * Issiq o'qish endpointlari uchun Redis kesh — **tag versiyalash** bilan:
 * kalit = `dc:v1:<nom>:<tag versiyalari xeshi>`. `invalidate(['catalog'])` tag versiyasini oshiradi —
 * eski kalitlar endi o'qilmaydi va TTL bilan o'z-o'zidan o'chadi (SCAN/DEL kerak emas, klaster uchun xavfsiz).
 *
 * Invalidatsiya ilgaklari: katalog/moderatsiya/admin modullari `DiscoveryCacheService.invalidate()` ni chaqiradi
 * yoki worker `discovery` navbatiga `{type:'cache.invalidate', tags}` qo'yadi. Tag'lar: `DISCOVERY_CACHE_TAGS` (shared).
 * Redis ishlamasa kesh chetlab o'tiladi (so'rov DB'dan bajariladi).
 */
@Injectable()
export class DiscoveryCacheService {
  private readonly logger = new Logger(DiscoveryCacheService.name);

  /**
   * Single-flight: bir instansiyada bir kalit uchun bir vaqtda faqat BITTA hisoblash (kesh "stampede"ga qarshi).
   * Yuk sinovida (docs/LOAD-TESTING.md) kesh bo'sh paytda yuzlab parallel so'rov bir xil og'ir so'rovni
   * (bosh sahifa, mashhurlik) qayta-qayta bajarib, DB pulini to'ldirib qo'yardi.
   */
  private readonly inflight = new Map<string, Promise<unknown>>();

  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async wrap<T>(name: string, tags: readonly string[], ttlSec: number, compute: () => Promise<T>): Promise<T> {
    let key: string | null = null;
    try {
      const versions = tags.length ? await this.redis.mget(...tags.map((t) => TAG_PREFIX + t)) : [];
      const v = createHash('sha1')
        .update(tags.map((t, i) => `${t}=${versions[i] ?? 0}`).join('|'))
        .digest('hex')
        .slice(0, 12);
      key = `${PREFIX}:${name}:${v}`;
      const hit = await this.redis.get(key);
      if (hit !== null) return JSON.parse(hit) as T;
    } catch (err) {
      this.logger.debug({ err }, 'Kesh o\'qilmadi');
      key = null;
    }
    const flightKey = key ?? `nokey:${name}`;
    const pending = this.inflight.get(flightKey);
    if (pending) return pending as Promise<T>;
    const run = (async () => {
      const value = await compute();
      if (key) await this.redis.set(key, JSON.stringify(value), 'EX', ttlSec).catch(() => undefined);
      return value;
    })();
    this.inflight.set(flightKey, run);
    try {
      return await run;
    } finally {
      this.inflight.delete(flightKey);
    }
  }

  /** Tag'lar bo'yicha keshni bekor qilish (versiyani oshirish). */
  async invalidate(tags: readonly string[]): Promise<void> {
    if (!tags.length) return;
    const pipe = this.redis.pipeline();
    for (const t of tags) pipe.incr(TAG_PREFIX + t);
    await pipe.exec().catch((err) => this.logger.warn({ err, tags }, 'Kesh invalidatsiyasi bajarilmadi'));
  }
}
