import { createHmac } from 'node:crypto';
import { AUTH_COOKIES, AUTH_HEADERS, AUTH_TRANSPORT_COOKIE } from '@zornavo/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AppConfig } from '../config/app-config.service';
import { Errors } from '../common/errors/app-exception';
import { safeEqual } from '../common/security/crypto.util';

/**
 * Cookie va sarlavha nomlari — yagona kelishuv `@zornavo/shared` (`AUTH_COOKIES`, `AUTH_HEADERS`).
 * Bu yerda faqat qayta eksport qilinadi (qiymatlarni shu faylda o'zgartirmang).
 */
export const ACCESS_COOKIE = AUTH_COOKIES.access;
export const REFRESH_COOKIE = AUTH_COOKIES.refresh;
export const CSRF_COOKIE = AUTH_COOKIES.csrf;
export const CSRF_HEADER = AUTH_HEADERS.csrf;
export const TRANSPORT_HEADER = AUTH_HEADERS.transport;

/** Web klient `X-Auth-Transport: cookie` yuborsa tokenlar httpOnly cookie'da beriladi. */
export function wantsCookieTransport(req: FastifyRequest): boolean {
  return String(req.headers[TRANSPORT_HEADER] ?? '').toLowerCase() === AUTH_TRANSPORT_COOKIE;
}

/** So'rov uchun cookie nomlari va domeni. */
export interface CookieScope {
  access: string;
  refresh: string;
  csrf: string;
  domain?: string;
  admin: boolean;
}

/**
 * Cookie doirasi. Standart: `AUTH_COOKIES` nomlari, `COOKIE_DOMAIN` (masalan `.zornavo.com`).
 * Admin API alohida hostda (`ADMIN_API_HOST`) bo'lsa — `ADMIN_COOKIE_DOMAIN` ishlatiladi; u bo'sh bo'lsa
 * cookie'lar host-only va (Secure bo'lsa) `__Host-` / `__Secure-` prefiksli: boshqa subdomen ularni
 * o'rnata ham, o'qiy ham olmaydi.
 */
export function cookieScope(req: FastifyRequest | undefined, config: AppConfig): CookieScope {
  const adminHost = config.get('ADMIN_API_HOST');
  const host = (req?.hostname ?? '').toLowerCase().replace(/:\d+$/, '');
  if (adminHost && host === adminHost.toLowerCase()) {
    const domain = config.get('ADMIN_COOKIE_DOMAIN') || undefined;
    const prefixed = !domain && config.get('COOKIE_SECURE');
    return {
      access: prefixed ? `__Host-${AUTH_COOKIES.access}` : AUTH_COOKIES.access,
      // __Host- faqat Path=/ bilan; refresh cookie /auth yo'liga cheklangani uchun __Secure- (host-only baribir).
      refresh: prefixed ? `__Secure-${AUTH_COOKIES.refresh}` : AUTH_COOKIES.refresh,
      csrf: prefixed ? `__Host-${AUTH_COOKIES.csrf}` : AUTH_COOKIES.csrf,
      domain,
      admin: true,
    };
  }
  const domain = config.get('COOKIE_DOMAIN') || undefined;
  return {
    access: AUTH_COOKIES.access,
    refresh: AUTH_COOKIES.refresh,
    csrf: AUTH_COOKIES.csrf,
    domain,
    admin: false,
  };
}

function baseOptions(scope: CookieScope, config: AppConfig) {
  return {
    secure: config.get('COOKIE_SECURE'),
    sameSite: 'lax' as const,
    ...(scope.domain ? { domain: scope.domain } : {}),
  };
}

/**
 * Sessiyaga bog'langan CSRF tokeni: base64url(HMAC-SHA256(kalit, "zv-csrf:v1:" + sid)).
 * Boshqa subdomendan "tashlangan" cookie ishlamaydi: sarlavha qiymati joriy sessiya ID'siga mos bo'lishi shart,
 * uni esa server kalitisiz hisoblab bo'lmaydi.
 */
export function csrfTokenFor(sessionId: string, config: AppConfig): string {
  const key = createHmac('sha256', config.get('JWT_ACCESS_SECRET'))
    .update('zv-csrf-key:v1')
    .digest();
  return createHmac('sha256', key).update(`zv-csrf:v1:${sessionId}`).digest('base64url');
}

/** Access + refresh (httpOnly) va CSRF (JS o'qiy oladigan) cookie'larini o'rnatadi. CSRF tokenini qaytaradi. */
export function setAuthCookies(
  req: FastifyRequest,
  reply: FastifyReply,
  config: AppConfig,
  tokens: {
    sessionId: string;
    accessToken: string;
    refreshToken: string;
    accessTtl: number;
    refreshTtl: number;
  },
): string {
  const scope = cookieScope(req, config);
  const base = baseOptions(scope, config);
  const csrf = csrfTokenFor(tokens.sessionId, config);
  void reply.setCookie(scope.access, tokens.accessToken, {
    ...base,
    httpOnly: true,
    path: '/',
    maxAge: tokens.accessTtl,
  });
  // Refresh token faqat /auth yo'llariga yuboriladi.
  void reply.setCookie(scope.refresh, tokens.refreshToken, {
    ...base,
    httpOnly: true,
    path: '/auth',
    maxAge: tokens.refreshTtl,
  });
  void reply.setCookie(scope.csrf, csrf, {
    ...base,
    httpOnly: false,
    path: '/',
    maxAge: tokens.refreshTtl,
  });
  return csrf;
}

export function clearAuthCookies(
  req: FastifyRequest,
  reply: FastifyReply,
  config: AppConfig,
): void {
  const scope = cookieScope(req, config);
  const base = baseOptions(scope, config);
  void reply.clearCookie(scope.access, { ...base, path: '/' });
  void reply.clearCookie(scope.refresh, { ...base, path: '/auth' });
  void reply.clearCookie(scope.csrf, { ...base, path: '/' });
}

export function readAccessCookie(req: FastifyRequest, config: AppConfig): string | undefined {
  return req.cookies?.[cookieScope(req, config).access];
}

export function readRefreshCookie(req: FastifyRequest, config: AppConfig): string | undefined {
  return req.cookies?.[cookieScope(req, config).refresh];
}

/**
 * CSRF: `X-CSRF-Token` sarlavhasi ham, CSRF cookie ham joriy sessiyaning HMAC tokeniga teng bo'lishi shart.
 * `sessionId` — access token (`sid`) yoki refresh cookie'dagi sessiya ID.
 */
export function assertCsrf(
  req: FastifyRequest,
  config: AppConfig,
  sessionId: string | undefined,
): void {
  const header = req.headers[CSRF_HEADER];
  const cookie = req.cookies?.[cookieScope(req, config).csrf];
  const expected = sessionId ? csrfTokenFor(sessionId, config) : '';
  if (
    !expected ||
    typeof header !== 'string' ||
    !cookie ||
    !safeEqual(header, expected) ||
    !safeEqual(cookie, expected)
  ) {
    throw Errors.forbidden("CSRF tokeni noto'g'ri yoki yo'q", 'CSRF_INVALID');
  }
}
