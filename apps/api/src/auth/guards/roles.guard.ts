import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { PATH_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import type { AdminPermission, Role } from '@zornavo/shared';
import {
  PERMISSIONS_KEY,
  REQUIRE_MFA_KEY,
  ROLES_KEY,
  ROUTINE_STEP_UP_KEY,
  STEP_UP_KEY,
} from '../../common/decorators/auth.decorators';
import { Errors } from '../../common/errors/app-exception';
import { isStaff, type AuthUser } from '../../common/security/auth-user';
import { PrismaService } from '../../prisma/prisma.service';
import { PermissionService } from '../../rbac/permission.service';
import { SettingsService } from '../../settings/settings.service';

/** Sessiyadagi 2FA tasdig'i shuncha vaqt amal qiladi (AuthService bilan bir xil). */
const MFA_VALIDITY_MS = 12 * 3600 * 1000;

/** Admin panel kontrolleri: `@Controller('admin')` yoki `@Controller('admin/...')`. */
function isAdminController(cls: object): boolean {
  const path: unknown = Reflect.getMetadata(PATH_METADATA, cls);
  return typeof path === 'string' && /^\/?admin(\/|$)/.test(path);
}

/**
 * Rollar (RBAC), admin ruxsatlari, 2FA va qayta tasdiqlash (step-up) tekshiruvi.
 * - `@RequirePermission(...)`: `staff` roli + AdminRole orqali ruxsat (yoki grantsAll).
 * - 2FA ixtiyoriy: foydalanuvchi (xodim ham) o'zi yoqqan bo'lsa, sessiya 2FA bilan tasdiqlangan bo'lishi shart.
 * - Step-up hammaga: 2FA yoqqanlarda kod, qolganlarda parol/SMS; `RoutineStepUp` — faqat 2FA yoqqanlarga.
 * - Admin panel (`admin/...` kontrollerlari): qayta tasdiqlash `admin_step_up_enabled` yoqilgandagina so'raladi.
 * - Resurs egaligi (IDOR) bu yerda emas — PolicyService'da tekshiriladi.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
    private readonly permissions: PermissionService,
    private readonly settings: SettingsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, targets);
    const perms = this.reflector.getAllAndOverride<AdminPermission[] | undefined>(
      PERMISSIONS_KEY,
      targets,
    );
    const requireMfa = this.reflector.getAllAndOverride<boolean | undefined>(
      REQUIRE_MFA_KEY,
      targets,
    );
    const stepUp = this.reflector.getAllAndOverride<number | undefined>(STEP_UP_KEY, targets);
    if (!roles?.length && !perms?.length && !requireMfa && stepUp === undefined) return true;

    const user = context.switchToHttp().getRequest<{ user?: AuthUser }>().user;
    if (!user) throw Errors.unauthorized();

    if (roles?.length && !roles.some((r) => user.roles.includes(r))) throw Errors.forbidden();
    if (perms?.length && !isStaff(user.roles)) throw Errors.forbidden();

    if ((requireMfa || user.mfaEnabled) && !user.mfa) {
      throw Errors.forbidden('2FA tasdiqlash talab qilinadi', 'MFA_REQUIRED');
    }

    // Ruxsat 2FA'dan keyin tekshiriladi: 2FA'siz sessiya qaysi ruxsatlar borligini bilib ololmaydi.
    if (perms?.length && !(await this.permissions.has(user, ...perms))) throw Errors.forbidden();

    if (stepUp !== undefined) {
      const session = await this.prisma.session.findUnique({
        where: { id: user.sessionId },
        select: {
          reauthenticatedAt: true,
          mfaVerifiedAt: true,
          user: { select: { mfaEnabled: true } },
        },
      });
      // 2FA yoqilgan foydalanuvchi uchun step-up marshrutlari 2FA tasdiqlangan sessiyani ham talab qiladi
      // (holat DB'dan: JWT'dagi belgi step-up'dan keyin yangilanmagan bo'lishi mumkin).
      const mfaFresh = Boolean(
        session?.mfaVerifiedAt && Date.now() - session.mfaVerifiedAt.getTime() < MFA_VALIDITY_MS,
      );
      if ((session?.user.mfaEnabled || user.mfaEnabled) && !mfaFresh && !user.mfa) {
        throw Errors.forbidden('2FA tasdiqlash talab qilinadi', 'MFA_REQUIRED');
      }
      const routine = this.reflector.getAllAndOverride<boolean | undefined>(
        ROUTINE_STEP_UP_KEY,
        targets,
      );
      if (routine && session && !session.user.mfaEnabled) return true;
      if (
        session &&
        isAdminController(context.getClass()) &&
        !(await this.settings.get('admin_step_up_enabled'))
      )
        return true;
      const at = session?.reauthenticatedAt?.getTime() ?? 0;
      if (Date.now() - at > stepUp * 1000) {
        throw Errors.forbidden('Bu amal uchun qayta tasdiqlash kerak', 'STEP_UP_REQUIRED');
      }
    }
    return true;
  }
}
