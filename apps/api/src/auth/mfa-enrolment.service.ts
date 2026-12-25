import { Inject, Injectable, Logger } from '@nestjs/common';
import Redis from 'ioredis';
import { Errors } from '../common/errors/app-exception';
import { randomToken, safeEqual, sha256Hex } from '../common/security/crypto.util';
import { REDIS } from '../redis/redis.module';

/** Bir martalik enrolment tokeni amal qilish muddati. */
export const MFA_ENROLMENT_TTL_SEC = 24 * 3600;

const key = (userId: string) => `mfa:enrol:${userId}`;

/**
 * Xodimning BIRINCHI 2FA omilini ro'yxatdan o'tkazish uchun admin beradigan bir martalik token.
 * Redis'da faqat sha256 xeshi saqlanadi; token foydalanuvchiga boshqa kanal orqali (shaxsan) beriladi.
 */
@Injectable()
export class MfaEnrolmentService {
  private readonly logger = new Logger(MfaEnrolmentService.name);

  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async issue(userId: string): Promise<{ token: string; expiresAt: string }> {
    const token = randomToken(32);
    try {
      await this.redis.set(
        key(userId),
        sha256Hex(`zv-mfa-enrol:${token}`),
        'EX',
        MFA_ENROLMENT_TTL_SEC,
      );
    } catch (err) {
      this.logger.error({ err }, 'Redis: enrolment token yozilmadi');
      throw Errors.serviceUnavailable(
        'MFA_ENROLMENT_UNAVAILABLE',
        "Hozir token berib bo'lmadi. Keyinroq urinib ko'ring",
      );
    }
    return { token, expiresAt: new Date(Date.now() + MFA_ENROLMENT_TTL_SEC * 1000).toISOString() };
  }

  async check(userId: string, token: string | undefined): Promise<boolean> {
    if (!token) return false;
    const stored = await this.redis.get(key(userId));
    return Boolean(stored && safeEqual(stored, sha256Hex(`zv-mfa-enrol:${token}`)));
  }

  /** Muvaffaqiyatli tasdiqlangandan keyin token yo'q qilinadi. */
  async consume(userId: string): Promise<void> {
    await this.redis
      .del(key(userId))
      .catch((err) => this.logger.error({ err }, "Redis: enrolment token o'chirilmadi"));
  }
}
