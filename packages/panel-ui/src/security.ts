/**
 * Panellar xavfsizligi: cookie nomlari, CSP va xavfsizlik sarlavhalari.
 * Bu fayl Edge middleware'da ham ishlaydi — React importlari yo'q.
 *
 * Tokenlar faqat API o'rnatadigan httpOnly + Secure cookie'larda (domain .zornavo.com) saqlanadi.
 * Brauzer JS ularni o'qiy olmaydi va hech qachon saqlamaydi; auth so'rovlarida doim
 * `X-Auth-Transport: cookie` yuboriladi. Mutatsiyalarda CSRF uchun double-submit: CSRF cookie
 * qiymati `X-CSRF-Token` sarlavhasida yuboriladi. Nomlar API bilan yagona kelishuvdan (@zornavo/shared).
 */
import { AUTH_COOKIES, AUTH_HEADERS, AUTH_TRANSPORT_COOKIE } from '@zornavo/shared';

export const ACCESS_COOKIE = AUTH_COOKIES.access;
export const REFRESH_COOKIE = AUTH_COOKIES.refresh;
export const CSRF_COOKIE = AUTH_COOKIES.csrf;
export const CSRF_HEADER = AUTH_HEADERS.csrf;
export const TRANSPORT_HEADER = AUTH_HEADERS.transport;
export const TRANSPORT_COOKIE = AUTH_TRANSPORT_COOKIE;
/** Faqat mock rejimda (API yo'q paytda) ishlatiladigan sessiya belgisi. Unda token yo'q. */
export const MOCK_SESSION_COOKIE = 'zn_mock_session';
export const LOCALE_COOKIE = 'zn_locale';

export interface CspOptions {
  nonce: string;
  isDev: boolean;
  apiUrl: string;
  cdnUrl?: string;
  turnstile?: boolean;
  /** Xatolarni kuzatish (Sentry/GlitchTip) DSN manbasi — brauzer SDK hodisalarni shu manzilga yuboradi. */
  observabilityOrigin?: string | null;
  /**
   * Brauzer to'g'ridan-to'g'ri murojaat qiladigan storage (R2/S3 API) origin'lari: presigned PUT (yuklash,
   * multipart) va presigned GET (yuklangan rasm/audio ko'rinishi). Odatda `parseOriginList(process.env.STORAGE_ORIGINS)`.
   */
  storageOrigins?: string[];
}

/** Vergul bilan ajratilgan URL ro'yxatidan origin'lar (noto'g'ri qiymatlar tashlab yuboriladi, takrorlar olib tashlanadi). */
export function parseOriginList(value: string | undefined | null): string[] {
  const out: string[] = [];
  for (const raw of (value ?? '').split(',')) {
    const o = origin(raw.trim());
    if (o && o !== 'null' && !out.includes(o)) out.push(o);
  }
  return out;
}

function origin(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

/** Nonce asosidagi qat'iy CSP. `'strict-dynamic'` — faqat nonce'li skriptlar yuklagan skriptlarga ruxsat. */
export function buildCsp({
  nonce,
  isDev,
  apiUrl,
  cdnUrl,
  turnstile,
  observabilityOrigin,
  storageOrigins = [],
}: CspOptions): string {
  const api = origin(apiUrl);
  const storage = storageOrigins.filter(Boolean);
  const cdn = origin(cdnUrl);
  const sentry = origin(observabilityOrigin ?? undefined);
  const cf = 'https://challenges.cloudflare.com';
  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],
    'script-src': [
      "'self'",
      `'nonce-${nonce}'`,
      "'strict-dynamic'",
      ...(isDev ? ["'unsafe-eval'"] : []),
    ],
    // Recharts va Radix inline style atributlaridan foydalanadi; style nonce atributlarga ta'sir qilmaydi.
    'style-src': ["'self'", "'unsafe-inline'"],
    // i.ytimg.com — YouTube kliplar muqovasi (studio kliplar ro'yxati, admin moderatsiya).
    'img-src': [
      "'self'",
      'data:',
      'blob:',
      'https://i.ytimg.com',
      ...(cdn ? [cdn] : []),
      ...storage,
    ],
    'media-src': ["'self'", 'blob:', ...(cdn ? [cdn] : []), ...storage],
    'font-src': ["'self'", 'data:'],
    'connect-src': [
      "'self'",
      'blob:',
      ...(api ? [api] : []),
      ...(cdn ? [cdn] : []),
      ...(turnstile ? [cf] : []),
      ...(sentry ? [sentry] : []),
      ...storage,
      ...(isDev ? ['ws:', 'wss:'] : []),
    ],
    'frame-src': turnstile ? [cf] : ["'none'"],
    'worker-src': ["'self'", 'blob:'],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
  };
  if (!isDev) directives['upgrade-insecure-requests'] = [];
  return Object.entries(directives)
    .map(([k, v]) => (v.length ? `${k} ${v.join(' ')}` : k))
    .join('; ');
}

export function securityHeaders(isDev: boolean): Record<string, string> {
  return {
    'X-Frame-Options': 'DENY',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
    ...(isDev
      ? {}
      : { 'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload' }),
  };
}

/** Kriptografik tasodifiy nonce (Edge va brauzerda Web Crypto mavjud). */
export function createNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let bin = '';
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin);
}

const UNSAFE_NEXT = /[\u0000-\u001f\u007f-\u009f\\]/;

/**
 * Login'dan keyingi ichki yo'naltirish manzilini tekshirish (open redirect'ga qarshi).
 * Brauzerlar URL'dagi tab/qator ko'chirishni olib tashlaydi va `\` ni `/` deb o'qiydi, shuning uchun
 * `/%09/evil.com`, `/\evil.com` kabi qiymatlar tashqi saytga olib ketishi mumkin. Qoida:
 *  - boshqaruv belgilari (shu jumladan foiz bilan kodlangan) yoki `\` bo'lsa — rad;
 *  - `new URL(next, origin)` bilan hal qilinadi va origin aynan bir xil bo'lishi shart;
 *  - natija faqat `pathname + search + hash` (sxema/host hech qachon qaytmaydi).
 */
export function safeNextPath(
  next: string | null | undefined,
  fallback = '/',
  origin = 'https://panel.invalid',
): string {
  if (!next || next.length > 2048 || !next.startsWith('/')) return fallback;
  let decoded = next;
  try {
    // Ikki marta kodlangan (%2509) variantlar ham ushlanadi.
    for (let i = 0; i < 3; i++) {
      const d = decodeURIComponent(decoded);
      if (d === decoded) break;
      decoded = d;
    }
  } catch {
    return fallback;
  }
  if (UNSAFE_NEXT.test(next) || UNSAFE_NEXT.test(decoded)) return fallback;
  if (next.startsWith('//') || decoded.startsWith('//')) return fallback;
  let url: URL;
  try {
    url = new URL(next, origin);
  } catch {
    return fallback;
  }
  if (url.origin !== new URL(origin).origin) return fallback;
  const out = `${url.pathname}${url.search}${url.hash}`;
  return out.startsWith('/') && !out.startsWith('//') ? out : fallback;
}
