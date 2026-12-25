import { Inject, Injectable } from '@nestjs/common';
import Redis from 'ioredis';
import { Errors } from '../common/errors/app-exception';
import { randomToken, sha256Hex } from '../common/security/crypto.util';
import { REDIS } from '../redis/redis.module';

export type EmailTokenPurpose = 'verify' | 'reset' | 'change';

export interface EmailTokenPayload {
  userId: string;
  /** Tasdiqlanayotgan / yangi email (kichik harf). */
  email: string;
  identityId?: string;
}

/**
 * Email havolalari uchun bir martalik tokenlar.
 * Token — 32 bayt tasodifiy (base64url); Redis'da faqat sha256 xeshi saqlanadi (TTL = muddat).
 * Iste'mol `GETDEL` bilan atomar — token faqat bir marta ishlaydi. Foydalanuvchi uchun har maqsadda faqat
 * oxirgi token amal qiladi (yangisi berilganda eskisi o'chiriladi).
 */
@Injectable()
export class EmailTokenService {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async issue(
    purpose: EmailTokenPurpose,
    payload: EmailTokenPayload,
    ttlSec: number,
  ): Promise<string> {
    const token = randomToken(32);
    const hash = sha256Hex(`zv-email:${purpose}:${token}`);
    const lastKey = `etok:last:${purpose}:${payload.userId}`;
    try {
      const prev = await this.redis.get(lastKey);
      const tx = this.redis.multi();
      if (prev) tx.del(this.key(purpose, prev));
      tx.set(this.key(purpose, hash), JSON.stringify(payload), 'EX', ttlSec);
      tx.set(lastKey, hash, 'EX', ttlSec);
      await tx.exec();
    } catch {
      throw Errors.serviceUnavailable('EMAIL_TOKEN_UNAVAILABLE', 'Xizmat vaqtincha mavjud emas');
    }
    return token;
  }

  /** Tokenni iste'mol qiladi (bir martalik). Noto'g'ri/eskirgan/ishlatilgan — `400 INVALID_EMAIL_TOKEN`. */
  async consume(purpose: EmailTokenPurpose, token: string): Promise<EmailTokenPayload> {
    const hash = sha256Hex(`zv-email:${purpose}:${token}`);
    let raw: string | null;
    try {
      raw = await this.redis.getdel(this.key(purpose, hash));
    } catch {
      throw Errors.serviceUnavailable('EMAIL_TOKEN_UNAVAILABLE', 'Xizmat vaqtincha mavjud emas');
    }
    if (!raw)
      throw Errors.badRequest('INVALID_EMAIL_TOKEN', "Havola noto'g'ri yoki muddati tugagan");
    const payload = JSON.parse(raw) as EmailTokenPayload;
    await this.redis.del(`etok:last:${purpose}:${payload.userId}`).catch(() => undefined);
    return payload;
  }

  /** Foydalanuvchining shu maqsaddagi amaldagi tokenini bekor qiladi (masalan parol o'zgarganda). */
  async revokeFor(purpose: EmailTokenPurpose, userId: string): Promise<void> {
    const lastKey = `etok:last:${purpose}:${userId}`;
    const prev = await this.redis.get(lastKey);
    if (prev) await this.redis.del(this.key(purpose, prev), lastKey);
  }

  private key(purpose: EmailTokenPurpose, hash: string) {
    return `etok:${purpose}:${hash}`;
  }
}
