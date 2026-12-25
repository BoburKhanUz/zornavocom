import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createSecretKey, type KeyObject } from 'node:crypto';
import type { Role } from '@zornavo/shared';
import { AppConfig } from '../config/app-config.service';
import { randomToken, sha256Hex } from '../common/security/crypto.util';

export interface AccessPayload {
  sub: string;
  sid: string;
  roles: Role[];
  mfa: boolean;
  mfae: boolean;
  /** Foydalanuvchi tokenVersion'i (berilgan paytdagi). Joriy qiymatdan farq qilsa token rad etiladi. */
  tv: number;
  typ: 'access';
}

const ISSUER = 'zornavo-api';
const AUDIENCE = 'zornavo';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Access token: JWT HS256, 15 daqiqa. Refresh token: `<sessionId>.<32 bayt tasodifiy>`, bazada sha256(secret).
 * Refresh token JWT emas — uni faqat server tekshiradi, shuning uchun qisqa va bekor qilinadigan.
 */
@Injectable()
export class TokenService {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: AppConfig,
  ) {}

  get accessTtl(): number {
    return this.config.get('JWT_ACCESS_TTL');
  }

  get refreshTtl(): number {
    return this.config.get('JWT_REFRESH_TTL');
  }

  signAccess(p: Omit<AccessPayload, 'typ'>): string {
    return this.jwt.sign(
      { ...p, typ: 'access' },
      {
        secret: this.config.get('JWT_ACCESS_SECRET'),
        expiresIn: this.accessTtl,
        issuer: ISSUER,
        audience: AUDIENCE,
        algorithm: 'HS256',
      },
    );
  }

  /**
   * Tekshirish kaliti KeyObject sifatida bir marta yaratiladi. Satr berilsa, jsonwebtoken har so'rovda avval
   * `createPublicKey(satr)` ni sinaydi (istisno tashlaydi), keyin `createSecretKey` — yuk sinovida bu autentifikatsiyali
   * so'rov CPU vaqtining ~8% edi. Algoritm cheklovi (faqat HS256), issuer/audience tekshiruvi o'zgarmaydi.
   */
  private verifyKey?: { secret: string; key: KeyObject };

  private accessVerifyKey(): KeyObject {
    const secret = this.config.get('JWT_ACCESS_SECRET');
    if (this.verifyKey?.secret !== secret)
      this.verifyKey = { secret, key: createSecretKey(Buffer.from(secret)) };
    return this.verifyKey.key;
  }

  verifyAccess(token: string): AccessPayload | null {
    try {
      const p = this.jwt.verify<AccessPayload>(token, {
        // @nestjs/jwt turi `string | Buffer`, lekin qiymat jsonwebtoken'ga o'zgarishsiz uzatiladi (u KeyObject'ni qabul qiladi).
        secret: this.accessVerifyKey() as unknown as string,
        issuer: ISSUER,
        audience: AUDIENCE,
        algorithms: ['HS256'],
      });
      return p.typ === 'access' && typeof p.sub === 'string' && typeof p.sid === 'string'
        ? p
        : null;
    } catch {
      return null;
    }
  }

  /** Yangi refresh secret va uning xeshi. Xesh JWT_REFRESH_SECRET bilan "qalampirlanadi". */
  newRefreshSecret(): { secret: string; hash: string } {
    const secret = randomToken(32);
    return { secret, hash: this.hashRefresh(secret) };
  }

  hashRefresh(secret: string): string {
    return sha256Hex(`${this.config.get('JWT_REFRESH_SECRET')}:${secret}`);
  }

  formatRefresh(sessionId: string, secret: string): string {
    return `${sessionId}.${secret}`;
  }

  parseRefresh(token: string): { sessionId: string; secret: string } | null {
    const idx = token.indexOf('.');
    if (idx <= 0) return null;
    const sessionId = token.slice(0, idx);
    const secret = token.slice(idx + 1);
    if (!UUID_RE.test(sessionId) || secret.length < 20 || secret.length > 128) return null;
    return { sessionId, secret };
  }
}
