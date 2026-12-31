import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import Redis from 'ioredis';
import { Errors } from '../common/errors/app-exception';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS } from '../redis/redis.module';
import { recordStandardShare } from '../royalty/platform-share-rules';
import { isSettingKey, SETTINGS, type SettingKey, type SettingValue } from './settings.registry';

const REDIS_HASH = 'settings:v1';
const INVALIDATE_CHANNEL = 'settings:invalidate';
const MEMORY_TTL_MS = 10_000;

/**
 * Tiplangan sozlamalar servisi.
 * O'qish: xotira (10 s) → Redis hash → PostgreSQL → registry default.
 * Yozish: DB → Redis keshni o'chirish → boshqa instansiyalarga pub/sub orqali xabar.
 */
@Injectable()
export class SettingsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SettingsService.name);
  private memory = new Map<string, { value: unknown; expiresAt: number }>();
  private subscriber?: Redis;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  async onModuleInit(): Promise<void> {
    try {
      this.subscriber = this.redis.duplicate();
      await this.subscriber.subscribe(INVALIDATE_CHANNEL);
      this.subscriber.on('message', (_ch, key: string) => {
        if (key === '*') this.memory.clear();
        else this.memory.delete(key);
      });
    } catch (err) {
      this.logger.warn({ err }, 'Sozlamalar pub/sub ulanmadi — faqat TTL bilan ishlaydi');
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.subscriber?.quit().catch(() => undefined);
  }

  async get<K extends SettingKey>(key: K): Promise<SettingValue<K>> {
    const def = SETTINGS[key];
    const now = Date.now();
    const cached = this.memory.get(key);
    if (cached && cached.expiresAt > now) return cached.value as SettingValue<K>;

    let raw: unknown = undefined;
    try {
      const fromRedis = await this.redis.hget(REDIS_HASH, key);
      if (fromRedis !== null) raw = JSON.parse(fromRedis);
    } catch {
      /* Redis ishlamasa DB'dan o'qiymiz */
    }
    if (raw === undefined) {
      const row = await this.prisma.setting.findUnique({ where: { key } });
      raw = row ? row.value : null;
      await this.redis.hset(REDIS_HASH, key, JSON.stringify(raw)).catch(() => undefined);
    }

    let value: SettingValue<K>;
    if (raw === null || raw === undefined) {
      value = def.default as SettingValue<K>;
    } else {
      const parsed = def.schema.safeParse(raw);
      if (parsed.success) value = parsed.data as SettingValue<K>;
      else {
        this.logger.error(
          { key, issues: parsed.error.issues },
          "Sozlama qiymati noto'g'ri — default ishlatiladi",
        );
        value = def.default as SettingValue<K>;
      }
    }
    this.memory.set(key, { value, expiresAt: now + MEMORY_TTL_MS });
    return value;
  }

  /** Qiymatni sxema bo'yicha tekshiradi (yozmaydi). Noto'g'ri bo'lsa 400 INVALID_SETTING_VALUE. */
  validate<K extends SettingKey>(key: K, value: unknown): SettingValue<K> {
    const parsed = SETTINGS[key].schema.safeParse(value);
    if (!parsed.success) {
      throw Errors.badRequest(
        'INVALID_SETTING_VALUE',
        "Sozlama qiymati noto'g'ri",
        parsed.error.issues,
      );
    }
    return parsed.data as SettingValue<K>;
  }

  async set<K extends SettingKey>(
    key: K,
    value: unknown,
    actorUserId?: string,
  ): Promise<SettingValue<K>> {
    const data = this.validate(key, value);
    const json = data as Prisma.InputJsonValue;
    const write = (db: Prisma.TransactionClient) =>
      db.setting.upsert({
        where: { key },
        create: { key, value: json, isPublic: SETTINGS[key].public, updatedById: actorUserId },
        update: { value: json, updatedById: actorUserId },
      });
    if (key === 'platform_share_bps') {
      // Standart ulush hisobga sozlamadan emas, oylik tarixdan o'qiladi: oshish oldindan xabar muddatidan keyin.
      const noticeDays = await this.get('platform_share_notice_days');
      await this.prisma.$transaction(async (tx) => {
        await recordStandardShare(tx, {
          target: data as number,
          fallbackBps: SETTINGS.platform_share_bps.default,
          noticeDays,
          actorUserId,
        });
        await write(tx);
      });
    } else await write(this.prisma);
    await this.invalidate(key);
    return data;
  }

  async invalidate(key: SettingKey | '*'): Promise<void> {
    if (key === '*') {
      this.memory.clear();
      await this.redis.del(REDIS_HASH).catch(() => undefined);
    } else {
      this.memory.delete(key);
      await this.redis.hdel(REDIS_HASH, key).catch(() => undefined);
    }
    await this.redis.publish(INVALIDATE_CHANNEL, key).catch(() => undefined);
  }

  /** Barcha sozlamalar (admin uchun) yoki faqat ochiqlari (klientlar uchun). */
  async getAll(onlyPublic: boolean): Promise<Record<string, unknown>> {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(SETTINGS) as SettingKey[]) {
      if (onlyPublic && !SETTINGS[key].public) continue;
      out[key] = await this.get(key);
    }
    return out;
  }

  isKnownKey(key: string): key is SettingKey {
    return isSettingKey(key);
  }
}
