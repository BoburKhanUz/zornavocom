import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Role } from '@zornavo/shared';
import type { AuthUser } from '../security/auth-user';

export const IS_PUBLIC_KEY = 'zv:isPublic';
export const ROLES_KEY = 'zv:roles';
export const STEP_UP_KEY = 'zv:stepUp';
export const REQUIRE_MFA_KEY = 'zv:requireMfa';
export const SKIP_CSRF_KEY = 'zv:skipCsrf';

/** Avtorizatsiyasiz ochiq marshrut (token bo'lsa ham o'qiladi — ixtiyoriy foydalanuvchi). */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/** Kamida bitta rol talab qilinadi. Xodim rollari (moderator/admin/super_admin) uchun 2FA majburiy. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

/** 2FA tasdiqlangan sessiya talab qilinadi. */
export const RequireMfa = () => SetMetadata(REQUIRE_MFA_KEY, true);

/**
 * Qayta tasdiqlash (step-up): oxirgi `maxAgeSec` soniya ichida parol/TOTP/SMS bilan tasdiqlangan bo'lishi kerak.
 * Rollarni o'zgartirish, to'lov rekvizitlari, chiqarib olish kabi harakatlar uchun.
 */
export const StepUp = (maxAgeSec = 300) => SetMetadata(STEP_UP_KEY, maxAgeSec);

/** CSRF tekshiruvini o'tkazib yuborish (faqat tashqi webhook'lar uchun). */
export const SkipCsrf = () => SetMetadata(SKIP_CSRF_KEY, true);

/** Joriy foydalanuvchi (JWT'dan). Ochiq marshrutda token bo'lmasa `undefined`. */
export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): AuthUser | undefined => {
  const req = ctx.switchToHttp().getRequest<{ user?: AuthUser }>();
  return req.user;
});
