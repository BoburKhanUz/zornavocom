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

const PUBLIC_PATHS = ['/login', '/health'];
const isDev = process.env.NODE_ENV !== 'production';

export function middleware(req: NextRequest) {
  const rc = readServerRuntimeConfig();
  const nonce = createNonce();
  const csp = buildCsp({
    nonce,
    isDev,
    apiUrl: rc.apiUrl,
    cdnUrl: rc.cdnUrl,
    turnstile: !!rc.turnstileSiteKey,
    observabilityOrigin: sentryDsnOrigin(process.env.NEXT_PUBLIC_SENTRY_DSN),
    storageOrigins: parseOriginList(process.env.STORAGE_ORIGINS),
  });
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('content-security-policy', csp);

  const path = req.nextUrl.pathname;
  const isPublic = PUBLIC_PATHS.some((p) => path === p || path.startsWith(`${p}/`));
  // Access cookie 15 daqiqa yashaydi, refresh cookie esa faqat `/auth` yo'liga yuboriladi — sahifa so'rovida ikkisi ham
  // bo'lmasligi mumkin. Sessiya belgisi — u bilan bir muddatli CSRF cookie; haqiqiy holatni API (401 → refresh) hal qiladi.
  const hasSession =
    req.cookies.has(ACCESS_COOKIE) ||
    req.cookies.has(REFRESH_COOKIE) ||
    req.cookies.has(CSRF_COOKIE) ||
    (rc.useMocks && req.cookies.has(MOCK_SESSION_COOKIE));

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
  // Admin sahifalari hech qachon keshlanmasin
  res.headers.set('Cache-Control', 'no-store');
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
