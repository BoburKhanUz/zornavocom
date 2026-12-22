import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import { IS_PUBLIC_KEY } from '../../common/decorators/auth.decorators';
import { Errors } from '../../common/errors/app-exception';
import type { AuthUser } from '../../common/security/auth-user';
import { ACCESS_COOKIE } from '../auth-cookies';
import { SessionService } from '../session.service';
import { TokenService } from '../token.service';

/**
 * Global JWT guard: standart bo'yicha har bir marshrut avtorizatsiya talab qiladi (`@Public()` bundan mustasno).
 * Token: `Authorization: Bearer` (mobil) yoki `zv_at` httpOnly cookie (web).
 * Sessiya bekor qilingan bo'lsa (Redis belgisi) access token muddati tugamagan bo'lsa ham rad etiladi.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    private readonly sessions: SessionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [context.getHandler(), context.getClass()]);
    const req = context.switchToHttp().getRequest<FastifyRequest & { user?: AuthUser }>();

    const header = req.headers.authorization;
    let token: string | undefined;
    let via: AuthUser['via'] = 'bearer';
    if (typeof header === 'string' && header.startsWith('Bearer ')) {
      token = header.slice(7).trim();
    } else if (req.cookies?.[ACCESS_COOKIE]) {
      token = req.cookies[ACCESS_COOKIE];
      via = 'cookie';
    }

    if (!token) {
      if (isPublic) return true;
      throw Errors.unauthorized();
    }

    const payload = this.tokens.verifyAccess(token);
    if (!payload || (await this.sessions.isRevoked(payload.sid))) {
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
    return true;
  }
}
