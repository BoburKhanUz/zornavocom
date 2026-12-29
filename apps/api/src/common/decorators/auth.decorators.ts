import {
  applyDecorators,
  createParamDecorator,
  ExecutionContext,
  SetMetadata,
} from '@nestjs/common';
import type { AdminPermission, Role } from '@zornavo/shared';
import type { AuthUser } from '../security/auth-user';

export const IS_PUBLIC_KEY = 'zv:isPublic';
export const ROLES_KEY = 'zv:roles';
export const PERMISSIONS_KEY = 'zv:permissions';
export const STEP_UP_KEY = 'zv:stepUp';
export const ROUTINE_STEP_UP_KEY = 'zv:routineStepUp';
export const REQUIRE_MFA_KEY = 'zv:requireMfa';
export const SKIP_CSRF_KEY = 'zv:skipCsrf';
export const ALLOW_MFA_PENDING_KEY = 'zv:allowMfaPending';
export const GUEST_ALLOWED_KEY = 'zv:guestAllowed';

/** Avtorizatsiyasiz ochiq marshrut (token bo'lsa ham o'qiladi — ixtiyoriy foydalanuvchi). */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/** Kamida bitta rol talab qilinadi. `staff` roli uchun 2FA majburiy. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

/**
 * Admin ruxsati(lar) talab qilinadi (hammasi). `staff` roli + 2FA + AdminRole orqali berilgan ruxsat
 * (yoki grantsAll). Admin endpointlari faqat shu dekorator bilan himoyalanadi.
 */
export const RequirePermission = (...permissions: AdminPermission[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);

/** 2FA tasdiqlangan sessiya talab qilinadi. */
export const RequireMfa = () => SetMetadata(REQUIRE_MFA_KEY, true);

/**
 * Qayta tasdiqlash (step-up): oxirgi `maxAgeSec` soniya ichida parol/TOTP/SMS bilan tasdiqlangan bo'lishi kerak.
 * Rollarni o'zgartirish, to'lov rekvizitlari, chiqarib olish kabi harakatlar uchun.
 */
export const StepUp = (maxAgeSec = 300) => SetMetadata(STEP_UP_KEY, maxAgeSec);

/**
 * Kundalik kontent ishi (katalog, moderatsiya, bosh sahifa) uchun step-up: 2FA yoqqan xodimdan so'raladi, 2FA'ni
 * o'zi o'chirgan xodimdan — yo'q. Pul, huquqlar, shaxsiy ma'lumot va kalitlar uchun ISHLATILMAYDI (u yerda `StepUp`).
 */
export const RoutineStepUp = (maxAgeSec = 1800) =>
  applyDecorators(SetMetadata(STEP_UP_KEY, maxAgeSec), SetMetadata(ROUTINE_STEP_UP_KEY, true));

/**
 * 2FA yoqilgan foydalanuvchining sessiyasi hali 2FA bilan tasdiqlanmagan bo'lsa ham ruxsat (faqat 2FA'ni yakunlash
 * uchun kerakli marshrutlar: `/auth/mfa/verify`, `/auth/logout`, `GET /me`). Qolgan barcha marshrutlar — `403 MFA_REQUIRED`.
 */
export const AllowMfaPending = () => SetMetadata(ALLOW_MFA_PENDING_KEY, true);

/**
 * "Faqat akkaunt bilan" (`guest_access_web` / `guest_access_mobile` = false) rejimida ham mehmonlarga ochiq qoladigan
 * `@Public()` marshrut: kirish/ro'yxatdan o'tish, huquqiy hujjatlar, health/metrics, to'lov va do'kon webhook'lari,
 * klientlar o'qiydigan sozlamalar/bayroqlar/ilova versiyasi. Qolgan barcha ochiq marshrutlar mehmonga `401 LOGIN_REQUIRED`.
 */
export const GuestAllowed = () => SetMetadata(GUEST_ALLOWED_KEY, true);

/** CSRF tekshiruvini o'tkazib yuborish (faqat tashqi webhook'lar uchun). */
export const SkipCsrf = () => SetMetadata(SKIP_CSRF_KEY, true);

/** Joriy foydalanuvchi (JWT'dan). Ochiq marshrutda token bo'lmasa `undefined`. */
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthUser | undefined => {
    const req = ctx.switchToHttp().getRequest<{ user?: AuthUser }>();
    return req.user;
  },
);
