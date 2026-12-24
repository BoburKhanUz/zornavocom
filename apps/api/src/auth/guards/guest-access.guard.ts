import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AUTH_HEADERS, guestAccessScopeOf, LOGIN_REQUIRED_CODE, type GuestAccessScope } from '@zornavo/shared';
import type { FastifyRequest } from 'fastify';
import { GUEST_ALLOWED_KEY, IS_PUBLIC_KEY } from '../../common/decorators/auth.decorators';
import { Errors } from '../../common/errors/app-exception';
import type { AuthUser } from '../../common/security/auth-user';
import { SettingsService } from '../../settings/settings.service';

/** So'rov qaysi klient doirasidan: `X-Client-Platform: ios|android` — mobil, qolgani (yo'q/noma'lum) — web. */
export function guestScopeOfRequest(req: Pick<FastifyRequest, 'headers'>): GuestAccessScope {
  const raw = req.headers[AUTH_HEADERS.clientPlatform];
  return guestAccessScopeOf(Array.isArray(raw) ? raw[0] : raw);
}

/**
 * "Faqat akkaunt bilan" rejimi (`guest_access_web` / `guest_access_mobile`, web va mobil uchun alohida).
 * Doira yopiq bo'lsa kirmagan foydalanuvchining `@Public()` marshrutlarga so'rovi `401 LOGIN_REQUIRED` oladi
 * (katalog, qidiruv, chartlar, pleylistlar, presale, ijtimoiy, ulashish havolalari...). Istisno — `@GuestAllowed()`
 * (auth, huquqiy hujjatlar, health/metrics, webhook'lar, ochiq sozlamalar). Avtorizatsiyali marshrutlarga ta'sir qilmaydi:
 * ular baribir token talab qiladi (studio, admin, xodimlar marshrutlari shu jumladan).
 * JwtAuthGuard'dan keyin ishlaydi — `req.user` aniqlangan bo'ladi.
 */
@Injectable()
export class GuestAccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly settings: SettingsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const targets = [context.getHandler(), context.getClass()];
    if (!this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets)) return true;
    if (this.reflector.getAllAndOverride<boolean>(GUEST_ALLOWED_KEY, targets)) return true;
    const req = context.switchToHttp().getRequest<FastifyRequest & { user?: AuthUser }>();
    if (req.user) return true;
    const scope = guestScopeOfRequest(req);
    const allowed = await this.settings.get(scope === 'mobile' ? 'guest_access_mobile' : 'guest_access_web');
    if (allowed) return true;
    throw Errors.unauthorized('Davom etish uchun akkauntingizga kiring', LOGIN_REQUIRED_CODE);
  }
}
