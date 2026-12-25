import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import { SKIP_CSRF_KEY } from '../../common/decorators/auth.decorators';
import type { AuthUser } from '../../common/security/auth-user';
import { AppConfig } from '../../config/app-config.service';
import { assertCsrf } from '../auth-cookies';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Cookie orqali avtorizatsiya qilingan holatni o'zgartiruvchi so'rovlar uchun CSRF tekshiruvi.
 * Token sessiyaga bog'langan (HMAC(sid)) — boshqa subdomendan o'rnatilgan cookie bilan chetlab bo'lmaydi.
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly config: AppConfig,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<FastifyRequest & { user?: AuthUser }>();
    if (SAFE_METHODS.has(req.method)) return true;
    if (
      this.reflector.getAllAndOverride<boolean>(SKIP_CSRF_KEY, [
        context.getHandler(),
        context.getClass(),
      ])
    )
      return true;
    if (req.user?.via === 'cookie') assertCsrf(req, this.config, req.user.sessionId);
    return true;
  }
}
