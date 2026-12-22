import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Role } from '@zornavo/shared';
import { REQUIRE_MFA_KEY, ROLES_KEY, STEP_UP_KEY } from '../../common/decorators/auth.decorators';
import { Errors } from '../../common/errors/app-exception';
import { STAFF_ROLES, type AuthUser } from '../../common/security/auth-user';
import { PrismaService } from '../../prisma/prisma.service';

/**
 * Rollar (RBAC), 2FA va qayta tasdiqlash (step-up) tekshiruvi.
 * - Xodim rollari talab qilingan marshrutda sessiya 2FA bilan tasdiqlangan bo'lishi shart.
 * - Foydalanuvchi 2FA'ni o'zi yoqgan bo'lsa, rol talab qiladigan har qanday marshrutda ham 2FA kerak.
 * - Resurs egaligi (IDOR) bu yerda emas — PolicyService'da tekshiriladi.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, targets);
    const requireMfa = this.reflector.getAllAndOverride<boolean | undefined>(REQUIRE_MFA_KEY, targets);
    const stepUp = this.reflector.getAllAndOverride<number | undefined>(STEP_UP_KEY, targets);
    if (!roles?.length && !requireMfa && stepUp === undefined) return true;

    const user = context.switchToHttp().getRequest<{ user?: AuthUser }>().user;
    if (!user) throw Errors.unauthorized();

    if (roles?.length) {
      // super_admin barcha xodim marshrutlariga kira oladi.
      const has = roles.some((r) => user.roles.includes(r)) || (user.roles.includes('super_admin') && roles.some((r) => STAFF_ROLES.includes(r)));
      if (!has) throw Errors.forbidden();
    }

    const staffRoute = roles?.some((r) => STAFF_ROLES.includes(r)) ?? false;
    if ((requireMfa || staffRoute || (roles?.length && user.mfaEnabled)) && !user.mfa) {
      throw Errors.forbidden('2FA tasdiqlash talab qilinadi', 'MFA_REQUIRED');
    }

    if (stepUp !== undefined) {
      const session = await this.prisma.session.findUnique({ where: { id: user.sessionId }, select: { reauthenticatedAt: true } });
      const at = session?.reauthenticatedAt?.getTime() ?? 0;
      if (Date.now() - at > stepUp * 1000) {
        throw Errors.forbidden('Bu amal uchun qayta tasdiqlash kerak', 'STEP_UP_REQUIRED');
      }
    }
    return true;
  }
}
