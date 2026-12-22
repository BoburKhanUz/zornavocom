/**
 * Panellar xavfsizligi: cookie nomlari, CSP va xavfsizlik sarlavhalari.
 * Bu fayl Edge middleware'da ham ishlaydi — React importlari yo'q.
 *
 * Tokenlar faqat API o'rnatadigan httpOnly + Secure cookie'larda (domain .zornavo.com) saqlanadi.
 * Brauzer JS ularni o'qiy olmaydi; mutatsiyalarda CSRF uchun double-submit: `zn_csrf` cookie qiymati
 * `X-CSRF-Token` sarlavhasida yuboriladi.
 */
export const ACCESS_COOKIE = 'zn_at';
export const REFRESH_COOKIE = 'zn_rt';
export const CSRF_COOKIE = 'zn_csrf';
export const CSRF_HEADER = 'X-CSRF-Token';
/** Faqat mock rejimda (API yo'q paytda) ishlatiladigan sessiya belgisi. Unda token yo'q. */
export const MOCK_SESSION_COOKIE = 'zn_mock_session';
export const LOCALE_COOKIE = 'zn_locale';

export interface CspOptions {
  nonce: string;
  isDev: boolean;
  apiUrl: string;
  cdnUrl?: string;
  turnstile?: boolean;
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
export function buildCsp({ nonce, isDev, apiUrl, cdnUrl, turnstile }: CspOptions): string {
  const api = origin(apiUrl);
  const cdn = origin(cdnUrl);
  const cf = 'https://challenges.cloudflare.com';
  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],
    'script-src': ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", ...(isDev ? ["'unsafe-eval'"] : [])],
    // Recharts va Radix inline style atributlaridan foydalanadi; style nonce atributlarga ta'sir qilmaydi.
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'blob:', ...(cdn ? [cdn] : [])],
    'media-src': ["'self'", 'blob:', ...(cdn ? [cdn] : [])],
    'font-src': ["'self'", 'data:'],
    'connect-src': ["'self'", 'blob:', ...(api ? [api] : []), ...(cdn ? [cdn] : []), ...(turnstile ? [cf] : []), ...(isDev ? ['ws:', 'wss:'] : [])],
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
    ...(isDev ? {} : { 'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload' }),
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

/** Ichki yo'naltirish manzilini tekshirish (open redirect'ga qarshi). */
export function safeNextPath(next: string | null | undefined, fallback = '/'): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return fallback;
  return next;
}
