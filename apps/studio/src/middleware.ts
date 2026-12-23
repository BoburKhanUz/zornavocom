import { sentryDsnOrigin } from '@zornavo/shared';
import { NextResponse, type NextRequest } from 'next/server';
import { ACCESS_COOKIE, MOCK_SESSION_COOKIE, REFRESH_COOKIE, buildCsp, createNonce, securityHeaders } from '@zornavo/panel-ui/security';
import { readServerRuntimeConfig } from '@zornavo/panel-ui/env';
import { MODE_COOKIE, canonicalHostRedirect, isLocalHost, modeFromHost, parseMode, resolveMode } from '@/lib/mode';

const PUBLIC_PATHS = ['/login', '/access-denied', '/health'];
const isDev = process.env.NODE_ENV !== 'production';

/** Fayllar to'g'ridan-to'g'ri storage'ga yuklanadi (presigned PUT): uning origin(lar)i CSP connect-src'ga qo'shiladi. */
function withUploadOrigins(csp: string): string {
  const origins = (process.env.STUDIO_UPLOAD_ORIGINS ?? '')
    .split(',')
    .map((o) => {
      try {
        return new URL(o.trim()).origin;
      } catch {
        return null;
      }
    })
    .filter((o): o is string => Boolean(o));
  return origins.length ? csp.replace(/connect-src ([^;]*)/, (_m, v: string) => `connect-src ${v} ${origins.join(' ')}`) : csp;
}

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
  const csp = withUploadOrigins(buildCsp({ nonce, isDev, apiUrl: rc.apiUrl, cdnUrl: rc.cdnUrl, turnstile: !!rc.turnstileSiteKey, observabilityOrigin: sentryDsnOrigin(process.env.NEXT_PUBLIC_SENTRY_DSN) }));
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('x-studio-mode', mode);
  requestHeaders.set('content-security-policy', csp);

  const path = req.nextUrl.pathname;
  const isPublic = PUBLIC_PATHS.some((p) => path === p || path.startsWith(`${p}/`));
  const hasSession = req.cookies.has(ACCESS_COOKIE) || req.cookies.has(REFRESH_COOKIE) || (useMocks && req.cookies.has(MOCK_SESSION_COOKIE));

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
  if (queryMode && (isLocalHost(host) || !modeFromHost(host))) res.cookies.set(MODE_COOKIE, queryMode, { path: '/', sameSite: 'lax', httpOnly: true });
  return res;
}

// SEC2-N06: prefetch (RSC) so'rovlari ham middleware'dan o'tadi — CSP va xavfsizlik sarlavhalari har javobda.
// Statik fayllar uchun sarlavhalar next.config `headers()` da.
export const config = {
  matcher: [{ source: '/((?!_next/static|_next/image|favicon.ico|icon.svg|apple-touch-icon.png|robots.txt|health).*)' }],
};
