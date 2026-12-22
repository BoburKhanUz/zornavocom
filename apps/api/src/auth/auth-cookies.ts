import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AppConfig } from '../config/app-config.service';
import { Errors } from '../common/errors/app-exception';
import { randomToken, safeEqual } from '../common/security/crypto.util';

export const ACCESS_COOKIE = 'zv_at';
export const REFRESH_COOKIE = 'zv_rt';
export const CSRF_COOKIE = 'zv_csrf';
export const CSRF_HEADER = 'x-csrf-token';
export const TRANSPORT_HEADER = 'x-auth-transport';

/** Web klient `X-Auth-Transport: cookie` yuborsa tokenlar httpOnly cookie'da beriladi. */
export function wantsCookieTransport(req: FastifyRequest): boolean {
  return String(req.headers[TRANSPORT_HEADER] ?? '').toLowerCase() === 'cookie';
}

function baseOptions(config: AppConfig) {
  const domain = config.get('COOKIE_DOMAIN');
  return {
    secure: config.get('COOKIE_SECURE'),
    sameSite: 'lax' as const,
    ...(domain ? { domain } : {}),
  };
}

/** Access + refresh (httpOnly) va CSRF (JS o'qiy oladigan, double-submit) cookie'larini o'rnatadi. */
export function setAuthCookies(
  reply: FastifyReply,
  config: AppConfig,
  tokens: { accessToken: string; refreshToken: string; accessTtl: number; refreshTtl: number },
): string {
  const base = baseOptions(config);
  const csrf = randomToken(24);
  void reply.setCookie(ACCESS_COOKIE, tokens.accessToken, { ...base, httpOnly: true, path: '/', maxAge: tokens.accessTtl });
  // Refresh token faqat /auth yo'llariga yuboriladi.
  void reply.setCookie(REFRESH_COOKIE, tokens.refreshToken, { ...base, httpOnly: true, path: '/auth', maxAge: tokens.refreshTtl });
  void reply.setCookie(CSRF_COOKIE, csrf, { ...base, httpOnly: false, path: '/', maxAge: tokens.refreshTtl });
  return csrf;
}

export function clearAuthCookies(reply: FastifyReply, config: AppConfig): void {
  const base = baseOptions(config);
  void reply.clearCookie(ACCESS_COOKIE, { ...base, path: '/' });
  void reply.clearCookie(REFRESH_COOKIE, { ...base, path: '/auth' });
  void reply.clearCookie(CSRF_COOKIE, { ...base, path: '/' });
}

/** Double-submit CSRF: `X-CSRF-Token` sarlavhasi `zv_csrf` cookie bilan mos kelishi shart. */
export function assertCsrf(req: FastifyRequest): void {
  const header = req.headers[CSRF_HEADER];
  const cookie = req.cookies?.[CSRF_COOKIE];
  if (typeof header !== 'string' || !cookie || !safeEqual(header, cookie)) {
    throw Errors.forbidden('CSRF tokeni noto\'g\'ri yoki yo\'q', 'CSRF_INVALID');
  }
}
