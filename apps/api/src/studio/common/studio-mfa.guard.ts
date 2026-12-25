import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Errors } from '../../common/errors/app-exception';
import type { AuthUser } from '../../common/security/auth-user';

/**
 * Kabinet marshrutlari: foydalanuvchi 2FA yoqqan bo'lsa, sessiya 2FA bilan tasdiqlangan bo'lishi shart.
 * (`@Roles` ishlatilmaydi: rol JWT'da — ariza tasdiqlangach/taklif qabul qilingach token yangilanguncha eskirgan
 * bo'ladi; resurs ruxsati baribir PolicyService orqali a'zolikdan tekshiriladi.)
 */
@Injectable()
export class StudioMfaGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const user = context.switchToHttp().getRequest<{ user?: AuthUser }>().user;
    if (!user) throw Errors.unauthorized();
    if (user.mfaEnabled && !user.mfa)
      throw Errors.forbidden('2FA tasdiqlash talab qilinadi', 'MFA_REQUIRED');
    return true;
  }
}
