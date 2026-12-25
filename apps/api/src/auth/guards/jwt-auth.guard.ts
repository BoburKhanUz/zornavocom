import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import { ALLOW_MFA_PENDING_KEY, IS_PUBLIC_KEY } from '../../common/decorators/auth.decorators';
import { Errors } from '../../common/errors/app-exception';
import type { AuthUser } from '../../common/security/auth-user';
import { AppConfig } from '../../config/app-config.service';
import { readAccessCookie } from '../auth-cookies';
import { RevocationService } from '../revocation.service';
import { TokenService } from '../token.service';

/**
 * Global JWT guard: standart bo'yicha har bir marshrut avtorizatsiya talab qiladi (`@Public()` bundan mustasno).
 * Token: `Authorization: Bearer` (mobil) yoki `AUTH_COOKIES.access` httpOnly cookie (web).
 * Access token muddati tugamagan bo'lsa ham rad etiladi, agar: sessiya bekor qilingan (Redis belgisi, Redis
 * ishlamasa DB) yoki JWT'dagi `tv` foydalanuvchining joriy tokenVersion'iga teng emas (blok, ban, o'chirish).
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    private readonly revocation: RevocationService,
    private readonly config: AppConfig,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const req = context.switchToHttp().getRequest<FastifyRequest & { user?: AuthUser }>();

    const header = req.headers.authorization;
    let token: string | undefined;
    let via: AuthUser['via'] = 'bearer';
    if (typeof header === 'string' && header.startsWith('Bearer ')) {
      token = header.slice(7).trim();
    } else {
      token = readAccessCookie(req, this.config);
      if (token) via = 'cookie';
    }

    if (!token) {
      if (isPublic) return true;
      throw Errors.unauthorized();
    }

    const payload = this.tokens.verifyAccess(token);
    if (!payload || !(await this.isCurrent(payload.sub, payload.sid, payload.tv))) {
      if (isPublic) return true; // ochiq marshrutda yaroqsiz token — anonim sifatida davom etamiz
      throw Errors.unauthorized('Token yaroqsiz yoki muddati tugagan', 'INVALID_ACCESS_TOKEN');
    }

    req.user = {
      id: payload.sub,
      sessionId: payload.sid,
      roles: payload.roles ?? [],
      mfa: payload.mfa === true,
      mfaEnabled: payload.mfae === true,
      via,
    };

    // 2FA yoqilgan, lekin sessiya hali 2FA bilan tasdiqlanmagan: parol/SMS bilan kirgan hujumchi akkauntdan
    // foydalana olmasin (to'lov usullari, oila obunasi, eksport...). Faqat 2FA'ni yakunlash marshrutlari ochiq;
    // ochiq (`@Public`) marshrutlarda foydalanuvchi anonim hisoblanadi (shaxsiy ma'lumot qaytmaydi).
    if (req.user.mfaEnabled && !req.user.mfa) {
      const allowed = this.reflector.getAllAndOverride<boolean>(ALLOW_MFA_PENDING_KEY, [
        context.getHandler(),
        context.getClass(),
      ]);
      if (!allowed) {
        if (isPublic) {
          req.user = undefined;
          return true;
        }
        throw Errors.forbidden('2FA tasdiqlash talab qilinadi', 'MFA_REQUIRED');
      }
    }
    return true;
  }

  private async isCurrent(userId: string, sessionId: string, tv: unknown): Promise<boolean> {
    if (await this.revocation.isSessionRevoked(sessionId)) return false;
    const current = await this.revocation.currentTokenVersion(userId);
    // `tv` bo'lmagan eski tokenlar 0 deb hisoblanadi.
    return current !== null && (typeof tv === 'number' ? tv : 0) === current;
  }
}
