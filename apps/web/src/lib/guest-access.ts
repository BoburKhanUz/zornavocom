import { AUTH_COOKIES } from '@zornavo/shared';
import { safeNextPath } from './utils/safe-url';

/**
 * "Faqat akkaunt bilan" (`guest_access_web = false`) rejimida ham mehmonlarga ochiq yo'llar:
 * kirish/ro'yxatdan o'tish, parol va email tiklash, huquqiy hujjatlar, texnik fayllar.
 * Qolgan barcha tinglovchi sahifalari mehmonni `/login?next=...` ga yuboradi.
 */
export const GUEST_OPEN_PATHS = [
  '/login',
  '/auth',
  '/reset-password',
  '/verify-email',
  '/confirm-email',
  '/terms',
  '/privacy',
  '/cookies',
  '/copyright',
  '/community-guidelines',
  '/advertising-policy',
  '/how-recommendations-work',
  '/health',
  '/robots.txt',
  '/sitemap.xml',
  '/sitemaps',
  '/manifest.webmanifest',
  '/opengraph-image',
  '/opengraph-image.png',
  '/brand',
] as const;

/** Yo'l mehmonlarga doim ochiqmi (aniq moslik yoki `/yo'l/...` prefiksi). */
export function isGuestOpenPath(pathname: string): boolean {
  return GUEST_OPEN_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** Kirish sahifasi manzili: kirgandan keyin shu sahifaga qaytadi (faqat ichki yo'l — open redirect'dan himoya). */
export function loginPathFor(pathname: string, search = ''): string {
  const next = safeNextPath(`${pathname}${search}`, '/');
  return next === '/' ? '/login' : `/login?next=${encodeURIComponent(next)}`;
}

/**
 * Sessiya belgisi: access cookie yoki (refresh bilan bir xil muddatli) CSRF cookie bor. Aniq tekshiruv emas —
 * middleware faqat "ehtimol kirgan" foydalanuvchini o'tkazadi; haqiqiy holatni API (401 LOGIN_REQUIRED) va
 * klientdagi GuestGate hal qiladi.
 */
export function hasSessionHint(cookies: { has(name: string): boolean }): boolean {
  return cookies.has(AUTH_COOKIES.access) || cookies.has(AUTH_COOKIES.csrf);
}
