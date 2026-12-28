import { sentryDsnOrigin } from '@zornavo/shared';
import { NextResponse, type NextRequest } from 'next/server';
import {
  ACCESS_COOKIE,
  CSRF_COOKIE,
  MOCK_SESSION_COOKIE,
  REFRESH_COOKIE,
  buildCsp,
  createNonce,
  parseOriginList,
  securityHeaders,
} from '@zornavo/panel-ui/security';
import { readServerRuntimeConfig } from '@zornavo/panel-ui/env';
import {
  MODE_COOKIE,
  canonicalHostRedirect,
  isLocalHost,
  modeFromHost,
  parseMode,
  resolveMode,
} from '@/lib/mode';

const PUBLIC_PATHS = ['/login', '/access-denied', '/health'];
const isDev = process.env.NODE_ENV !== 'production';

/**
 * Fayllar to'g'ridan-to'g'ri storage'ga yuklanadi (presigned PUT) va ko'rsatiladi (presigned GET): storage origin(lar)i
 * CSP connect-src/img-src/media-src'ga qo'shiladi. STORAGE_ORIGINS (barcha panellar uchun umumiy) yoki eski nomi.
 */
const storageOrigins = () =>
  parseOriginList(process.env.STORAGE_ORIGINS || process.env.STUDIO_UPLOAD_ORIGINS);

export function middleware(req: NextRequest) {
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? '';

  // label.zornavo.com -> leybl.zornavo.com
  const canonical = canonicalHostRedirect(host);
  if (canonical) {
    const url = new URL(req.nextUrl.pathname + req.nextUrl.search, `https://${canonical}`);
    return NextResponse.redirect(url, 308);
  }

  // Rejim: host, lokal ishlab chiqishda ?mode= yoki cookie
  const queryMode = parseMode(req.nextUrl.searchParams.get('mode'));
  const cookieMode = parseMode(req.cookies.get(MODE_COOKIE)?.value);
  const mode = resolveMode(host, queryMode ?? cookieMode);

  const rc = readServerRuntimeConfig();
  const useMocks = rc.useMocks;
  const nonce = createNonce();
  const csp = buildCsp({
    nonce,
    isDev,
    apiUrl: rc.apiUrl,
    cdnUrl: rc.cdnUrl,
    turnstile: !!rc.turnstileSiteKey,
    observabilityOrigin: sentryDsnOrigin(process.env.NEXT_PUBLIC_SENTRY_DSN),
    storageOrigins: storageOrigins(),
  });
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('x-studio-mode', mode);
  requestHeaders.set('content-security-policy', csp);

  const path = req.nextUrl.pathname;
  const isPublic = PUBLIC_PATHS.some((p) => path === p || path.startsWith(`${p}/`));
  // Access cookie 15 daqiqa yashaydi, refresh cookie esa faqat `/auth` yo'liga yuboriladi — sahifa so'rovida ikkisi ham
  // bo'lmasligi mumkin. Sessiya belgisi — u bilan bir muddatli CSRF cookie; haqiqiy holatni API (401 → refresh) hal qiladi.
  const hasSession =
    req.cookies.has(ACCESS_COOKIE) ||
    req.cookies.has(REFRESH_COOKIE) ||
    req.cookies.has(CSRF_COOKIE) ||
    (useMocks && req.cookies.has(MOCK_SESSION_COOKIE));

  let res: NextResponse;
  if (!isPublic && !hasSession) {
    const url = req.nextUrl.clone();
    url.pathname = '/login';
    url.search = path === '/' ? '' : `?next=${encodeURIComponent(path + req.nextUrl.search)}`;
    res = NextResponse.redirect(url);
  } else {
    res = NextResponse.next({ request: { headers: requestHeaders } });
  }
  res.headers.set('Content-Security-Policy', csp);
  for (const [k, v] of Object.entries(securityHeaders(isDev))) res.headers.set(k, v);
  if (queryMode && (isLocalHost(host) || !modeFromHost(host)))
    res.cookies.set(MODE_COOKIE, queryMode, { path: '/', sameSite: 'lax', httpOnly: true });
  return res;
}

// SEC2-N06: prefetch (RSC) so'rovlari ham middleware'dan o'tadi — CSP va xavfsizlik sarlavhalari har javobda.
// Statik fayllar uchun sarlavhalar next.config `headers()` da.
export const config = {
  matcher: [
    {
      source:
        '/((?!_next/static|_next/image|favicon.ico|icon.svg|apple-touch-icon.png|robots.txt|health).*)',
    },
  ],
};
