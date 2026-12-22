import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import { SKIP_CSRF_KEY } from '../../common/decorators/auth.decorators';
import type { AuthUser } from '../../common/security/auth-user';
import { assertCsrf } from '../auth-cookies';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Cookie orqali avtorizatsiya qilingan holatni o'zgartiruvchi so'rovlar uchun double-submit CSRF tekshiruvi. */
@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<FastifyRequest & { user?: AuthUser }>();
    if (SAFE_METHODS.has(req.method)) return true;
    if (this.reflector.getAllAndOverride<boolean>(SKIP_CSRF_KEY, [context.getHandler(), context.getClass()])) return true;
    if (req.user?.via === 'cookie') assertCsrf(req);
    return true;
  }
}
