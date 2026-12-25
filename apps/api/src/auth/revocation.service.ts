import { Global, Inject, Injectable, Logger, Module } from '@nestjs/common';
import Redis from 'ioredis';
import { AppConfig } from '../config/app-config.service';
import { Errors } from '../common/errors/app-exception';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS } from '../redis/redis.module';

/** tokenVersion keshi (Redis) — qisqa, chunki manba DB. */
const TV_CACHE_SEC = 300;
/** O'chirilgan/topilmagan foydalanuvchi keshdagi belgisi. */
const TV_GONE = '-1';

const revokedKey = (sid: string) => `sess:revoked:${sid}`;
const tvKey = (userId: string) => `user:tv:${userId}`;

/**
 * Access tokenlarni muddatidan oldin bekor qilish.
 * - Sessiya: `sess:revoked:<sid>` (access token TTL davomida). Yozib bo'lmasa — 503 (yolg'on "bekor qilindi" yo'q).
 * - Foydalanuvchi: JWT'dagi `tv` foydalanuvchining joriy `tokenVersion`iga teng bo'lishi shart
 *   (Redis kesh, kesh bo'lmasa yoki Redis ishlamasa — DB).
 */
@Injectable()
export class RevocationService {
  private readonly logger = new Logger(RevocationService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly config: AppConfig,
  ) {}

  private get markerTtl(): number {
    return this.config.get('JWT_ACCESS_TTL') + 60;
  }

  /** Redis'ga "bekor qilingan" belgilarini yozadi. Muvaffaqiyatsiz bo'lsa 503 (fail closed). */
  async markSessionsRevoked(ids: string[]): Promise<void> {
    if (!ids.length) return;
    try {
      const pipeline = this.redis.pipeline();
      for (const id of ids) pipeline.set(revokedKey(id), '1', 'EX', this.markerTtl);
      const res = await pipeline.exec();
      const failed = res?.find(([err]) => err);
      if (!res || failed) throw failed?.[0] ?? new Error("pipeline natijasi yo'q");
    } catch (err) {
      this.logger.error(
        { err, count: ids.length },
        "Redis: revoked belgisi yozilmadi — so'rov 503 bilan rad etildi",
      );
      throw Errors.serviceUnavailable(
        'REVOCATION_UNAVAILABLE',
        "Sessiyani hozir bekor qilib bo'lmadi. Qayta urinib ko'ring",
      );
    }
  }

  async isSessionRevoked(sessionId: string): Promise<boolean> {
    try {
      return (await this.redis.exists(revokedKey(sessionId))) === 1;
    } catch {
      // Redis ishlamasa — DB'dan tekshiramiz (xavfsiz tomonga).
      const s = await this.prisma.session.findUnique({
        where: { id: sessionId },
        select: { revokedAt: true },
      });
      return !s || Boolean(s.revokedAt);
    }
  }

  /** Joriy tokenVersion; foydalanuvchi o'chirilgan/topilmagan bo'lsa null. */
  async currentTokenVersion(userId: string): Promise<number | null> {
    let cached: string | null = null;
    let redisOk = true;
    try {
      cached = await this.redis.get(tvKey(userId));
    } catch {
      redisOk = false;
    }
    if (cached !== null) return cached === TV_GONE ? null : Number(cached);
    const u = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { tokenVersion: true, deletedAt: true },
    });
    const version = u && !u.deletedAt ? u.tokenVersion : null;
    if (redisOk) {
      // NX: parallel `publishTokenVersion` yozgan yangi qiymatni eski DB o'qishi bilan bosib ketmaslik uchun.
      await this.redis
        .set(tvKey(userId), version === null ? TV_GONE : String(version), 'EX', TV_CACHE_SEC, 'NX')
        .catch(() => undefined);
    }
    return version;
  }

  /** DB'dagi joriy tokenVersion'ni Redis'ga yozadi. Yozib bo'lmasa 503. */
  async publishTokenVersion(userId: string): Promise<void> {
    const u = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { tokenVersion: true, deletedAt: true },
    });
    const value = u && !u.deletedAt ? String(u.tokenVersion) : TV_GONE;
    try {
      await this.redis.set(tvKey(userId), value, 'EX', TV_CACHE_SEC);
    } catch (err) {
      this.logger.error({ err, userId }, 'Redis: tokenVersion yozilmadi');
      throw Errors.serviceUnavailable(
        'REVOCATION_UNAVAILABLE',
        "Tokenlarni hozir bekor qilib bo'lmadi. Qayta urinib ko'ring",
      );
    }
  }

  /**
   * Foydalanuvchining barcha access tokenlarini bekor qiladi: tokenVersion++ va barcha faol sessiyalar.
   * Avval Redis belgilari (muvaffaqiyatsiz bo'lsa hech narsa o'zgarmaydi va 503), keyin DB.
   */
  async revokeUser(
    userId: string,
    reason:
      'account_blocked' | 'user_revoked' | 'admin_revoked' | 'password_changed' = 'admin_revoked',
  ): Promise<void> {
    const sessions = await this.prisma.session.findMany({
      where: { userId, revokedAt: null },
      select: { id: true },
    });
    await this.markSessionsRevoked(sessions.map((s) => s.id));
    await this.prisma.$transaction([
      this.prisma.session.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date(), revokeReason: reason },
      }),
      this.prisma.user.update({ where: { id: userId }, data: { tokenVersion: { increment: 1 } } }),
    ]);
    await this.publishTokenVersion(userId);
  }
}

@Global()
@Module({ providers: [RevocationService], exports: [RevocationService] })
export class RevocationModule {}
