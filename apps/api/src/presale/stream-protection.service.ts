import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { STREAM_PROTECTION_ERROR_CODES, type StreamKeyToken } from '@zornavo/shared';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type Redis from 'ioredis';
import { AppException, Errors } from '../common/errors/app-exception';
import { AppConfig } from '../config/app-config.service';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS } from '../redis/redis.module';
import { SettingsService } from '../settings/settings.service';
import { PresaleConfig } from './presale.config';

/** Token kimga bog'langan: kirgan foydalanuvchi (sessiya bilan) yoki anonim preview tinglovchisi. */
export interface KeyTokenSubject {
  /** Foydalanuvchi ID yoki anonim `viewerKey`. */
  sub: string;
  /** Sessiya ID (anonim uchun `anon`). */
  sid: string;
  /** Qurilma (X-Device-Id) — bo'lsa token shu qurilmaga bog'lanadi. */
  device: string | null;
}

interface TokenBody {
  v: 1;
  s: string;
  i: string;
  d: string | null;
  /** Resurs: `t:<trackId>` (to'liq oqim) yoki `p:<assetId>` (preview). */
  r: string;
  e: number;
}

const dayKey = (d = new Date()) => d.toISOString().slice(0, 10).replace(/-/g, '');
const hashId = (v: string) => createHash('sha256').update(v).digest('hex').slice(0, 24);

/**
 * Oqim himoyasi (shifrlangan HLS kaliti uchun) — docs/PRESALE.md "Kontent himoyasi":
 * - **kalit tokeni**: HMAC(foydalanuvchi + sessiya + qurilma + resurs + muddat), TTL `stream_key_token_ttl_sec`;
 *   player kalit so'roviga `x-zn-key-token` sarlavhasida qo'shadi va muddati tugashidan oldin yangilaydi;
 * - **rate limit**: foydalanuvchi × trek bo'yicha daqiqasiga `stream_key_rate_per_minute` kalit so'rovi;
 * - **bir vaqtdagi qurilmalar** (presale): `stream_presale_max_devices` — token berish/yangilashda tekshiriladi;
 * - **anomaliyalar**: sutkada ko'p qurilma/IP yoki kalit so'rovlari portlashi → `fraud_flags` (admin "Firibgarlik").
 * Bu DRM emas: AES-128 HLS faylni yashiradi va oddiy nusxalashni to'xtatadi, lekin qat'iyatli foydalanuvchi
 * dekodlangan ovozni yozib olishi mumkin (hujjatda ochiq aytilgan).
 */
@Injectable()
export class StreamProtectionService {
  private readonly logger = new Logger(StreamProtectionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly appConfig: AppConfig,
    private readonly config: PresaleConfig,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  private secret(): Buffer {
    const own = this.config.env.STREAM_KEY_TOKEN_SECRET;
    return own
      ? Buffer.from(own)
      : createHmac('sha256', this.appConfig.get('CDN_SIGNING_SECRET'))
          .update('stream-key-token:v1')
          .digest();
  }

  private sign(body: string): string {
    return createHmac('sha256', this.secret()).update(body).digest('base64url');
  }

  async issue(
    subject: KeyTokenSubject,
    resource: string,
    now = Date.now(),
  ): Promise<StreamKeyToken> {
    const ttl = await this.settings.get('stream_key_token_ttl_sec');
    const body: TokenBody = {
      v: 1,
      s: subject.sub,
      i: subject.sid,
      d: subject.device,
      r: resource,
      e: Math.floor(now / 1000) + ttl,
    };
    const enc = Buffer.from(JSON.stringify(body)).toString('base64url');
    return { token: `${enc}.${this.sign(enc)}`, expiresAt: new Date(body.e * 1000).toISOString() };
  }

  /** Tokenni tekshiradi (imzo, muddat, egasi, sessiya, qurilma, resurs). Mos kelmasa 403 STREAM_KEY_TOKEN_INVALID. */
  verify(
    token: string | null | undefined,
    subject: KeyTokenSubject,
    resource: string,
    now = Date.now(),
  ): void {
    const fail = () =>
      Errors.forbidden(
        "Kalit tokeni yaroqsiz yoki muddati o'tgan",
        STREAM_PROTECTION_ERROR_CODES.keyTokenInvalid,
      );
    if (!token || token.length > 512) throw fail();
    const [enc, sig] = token.split('.');
    if (!enc || !sig) throw fail();
    const expected = Buffer.from(this.sign(enc));
    const given = Buffer.from(sig);
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) throw fail();
    let body: TokenBody;
    try {
      body = JSON.parse(Buffer.from(enc, 'base64url').toString('utf8')) as TokenBody;
    } catch {
      throw fail();
    }
    if (
      body.v !== 1 ||
      body.e * 1000 < now ||
      body.s !== subject.sub ||
      body.i !== subject.sid ||
      body.r !== resource
    )
      throw fail();
    if (body.d && subject.device && body.d !== subject.device) throw fail();
  }

  /**
   * Token egasi (imzo tekshirilmagan — faqat qaysi sub'ni tekshirishni aniqlash uchun; keyin albatta `verify`).
   * Native pleyerlar (AVPlayer/ExoPlayer) kalit so'roviga bearer qo'sha olmaydi — kalit tokeni ularda autentifikatsiya.
   */
  peek(
    token: string | null | undefined,
  ): { sub: string; sid: string; device: string | null; resource: string } | null {
    const enc = token?.split('.')[0];
    if (!enc || token!.length > 512) return null;
    try {
      const b = JSON.parse(Buffer.from(enc, 'base64url').toString('utf8')) as TokenBody;
      return typeof b.s === 'string' && typeof b.i === 'string' && typeof b.r === 'string'
        ? { sub: b.s, sid: b.i, device: b.d ?? null, resource: b.r }
        : null;
    } catch {
      return null;
    }
  }

  /** Anonim preview tokeni (sessiya `anon`): imzo, muddat, resurs, qurilma. Egasining `viewerKey` ini qaytaradi. */
  verifyAnonymous(
    token: string | null | undefined,
    resource: string,
    device: string | null,
    now = Date.now(),
  ): string {
    const enc = token?.split('.')[0] ?? '';
    let sub = '';
    try {
      sub = (JSON.parse(Buffer.from(enc, 'base64url').toString('utf8')) as TokenBody).s ?? '';
    } catch {
      /* verify() rad etadi */
    }
    this.verify(token, { sub, sid: 'anon', device }, resource, now);
    return sub;
  }

  /** Kalit so'rovlari chastotasi (foydalanuvchi × resurs, daqiqa). Oshsa 429 + anomaliya belgisi. */
  async rateLimit(sub: string, resource: string, ip: string | null): Promise<void> {
    const limit = await this.settings.get('stream_key_rate_per_minute');
    const minute = Math.floor(Date.now() / 60_000);
    const key = `stream:keyrate:${hashId(sub)}:${hashId(resource)}:${minute}`;
    const [[, n]] = (await this.redis.multi().incr(key).expire(key, 120).exec()) as [
      [unknown, number],
      unknown,
    ];
    if (n > limit) {
      if (n === limit + 1) await this.flag(sub, 'stream_key_burst', { resource, perMinute: n, ip });
      throw Errors.tooManyRequests(
        60,
        STREAM_PROTECTION_ERROR_CODES.keyRateLimited,
        "Juda ko'p kalit so'rovi",
      );
    }
  }

  /**
   * Bir vaqtdagi qurilmalar (presale). Har bir token berish/yangilash — qurilmaning "heartbeat"i. Faol qurilmalar
   * soni limitda bo'lsa va bu qurilma ular orasida bo'lmasa — 409 STREAM_CONCURRENCY_LIMIT.
   */
  async touchDevice(userId: string, scope: string, deviceKey: string): Promise<void> {
    const max = await this.settings.get('stream_presale_max_devices');
    const ttl = await this.settings.get('stream_key_token_ttl_sec');
    const key = `stream:conc:${hashId(userId)}:${hashId(scope)}`;
    const now = Date.now();
    const staleBefore = now - ttl * 1000 * 1.5;
    await this.redis.zremrangebyscore(key, 0, staleBefore);
    const member = hashId(deviceKey);
    const active = await this.redis.zrange(key, 0, -1);
    if (!active.includes(member) && active.length >= max) {
      throw new AppException(
        HttpStatus.CONFLICT,
        STREAM_PROTECTION_ERROR_CODES.concurrencyLimit,
        'Bu trek boshqa qurilmalarda tinglanmoqda',
        { maxDevices: max },
      );
    }
    await this.redis
      .multi()
      .zadd(key, now, member)
      .pexpire(key, Math.ceil(ttl * 1000 * 2))
      .exec();
  }

  /** Sutkalik qurilma/IP xilma-xilligi: chegaradan oshsa bir marta fraud flag. */
  async observe(userId: string, device: string | null, ip: string | null): Promise<void> {
    const threshold = await this.settings.get('stream_key_anomaly_threshold');
    const key = `stream:anom:${hashId(userId)}:${dayKey()}`;
    const members = [device ? `d:${hashId(device)}` : null, ip ? `i:${hashId(ip)}` : null].filter(
      (x): x is string => Boolean(x),
    );
    if (!members.length) return;
    const [, , [, size]] = (await this.redis
      .multi()
      .sadd(key, ...members)
      .expire(key, 2 * 86_400)
      .scard(key)
      .exec()) as [unknown, unknown, [unknown, number]];
    if (size >= threshold)
      await this.flag(userId, 'presale_key_many_devices', {
        distinctDevicesAndIps: size,
        day: dayKey(),
      });
  }

  /** Admin uchun belgi (`fraud_flags`, kuniga bir qoida bir marta). Royaltidan chiqarmaydi. */
  private async flag(sub: string, rule: string, details: Record<string, unknown>): Promise<void> {
    const once = `stream:flag:${rule}:${hashId(sub)}:${dayKey()}`;
    if ((await this.redis.set(once, '1', 'EX', 2 * 86_400, 'NX')) !== 'OK') return;
    const isUser = /^[0-9a-f-]{36}$/i.test(sub);
    try {
      await this.prisma.fraudFlag.create({
        data: {
          targetType: isUser ? 'user' : 'device',
          targetId: isUser ? sub : null,
          rule,
          score: 50,
          excludeFromRoyalty: false,
          details: details as object,
        },
      });
      this.logger.warn({ rule, userId: isUser ? sub : undefined }, 'Oqim himoyasi anomaliyasi');
    } catch (err) {
      this.logger.error({ err, rule }, 'fraud flag yozilmadi');
    }
  }
}
