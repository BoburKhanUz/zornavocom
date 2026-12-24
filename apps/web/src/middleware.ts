import { NextResponse, type NextRequest } from 'next/server';
import { sentryDsnOrigin } from '@zornavo/shared';
import { readServerRuntimeConfig } from '@/lib/runtime-config';

const origin = (url: string | undefined) => {
  if (!url) return '';
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
};

/**
 * Har so'rov uchun yangi nonce bilan qat'iy Content-Security-Policy.
 * Next.js nonce'ni so'rov sarlavhasidagi CSP'dan o'qib, o'z skriptlariga qo'yadi.
 * 'strict-dynamic' — ishonchli skript yuklagan skriptlar (hls.js chunklari, Turnstile) ham ruxsat etiladi.
 */
export function buildCsp(nonce: string, isDev: boolean): string {
  // Runtime qiymatlar: bitta image turli muhitlarda (staging/production) ishlashi uchun
  const config = readServerRuntimeConfig();
  const api = config.useMocks ? '' : origin(config.apiUrl);
  const cdn = origin(config.cdnUrl);
  const turnstile = 'https://challenges.cloudflare.com';
  const google = 'https://accounts.google.com';
  // YouTube kliplari: privacy-enhanced embed va muqovalar (API `embedUrl` faqat youtube-nocookie.com beradi).
  const youtubeEmbed = 'https://www.youtube-nocookie.com';
  const youtubeThumbs = 'https://i.ytimg.com';
  // Xatolarni kuzatish: brauzer SDK hodisalarni DSN manbasiga yuboradi (build vaqtidagi NEXT_PUBLIC_SENTRY_DSN).
  const sentry = sentryDsnOrigin(process.env.NEXT_PUBLIC_SENTRY_DSN) ?? '';
  // Storage (R2/S3 API): avatar/murojaat ilovalari presigned PUT bilan to'g'ridan-to'g'ri yuklanadi. Vergul bilan.
  const storage = (process.env.STORAGE_ORIGINS ?? '')
    .split(',')
    .map((u) => origin(u.trim()))
    .filter((o) => o && o !== 'null');
  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],
    'script-src': [
      "'self'",
      `'nonce-${nonce}'`,
      "'strict-dynamic'",
      ...(isDev ? ["'unsafe-eval'"] : []),
    ],
    // Inline style atributlari (animatsiya, dinamik ranglar) uchun; skriptlardan farqli o'laroq XSS xavfi past
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'blob:', cdn, api, youtubeThumbs, ...storage].filter(Boolean),
    'font-src': ["'self'", 'data:'],
    'media-src': ["'self'", 'blob:', cdn].filter(Boolean),
    'connect-src': ["'self'", api, cdn, turnstile, google, sentry, ...storage, ...(isDev ? ['ws:', 'wss:'] : [])].filter(
      Boolean,
    ),
    // Kirish provayderlari: Google Identity Services, Telegram Login Widget, Sign in with Apple JS.
    'frame-src': [
      turnstile,
      'https://oauth.telegram.org',
      google,
      'https://appleid.apple.com',
      youtubeEmbed,
    ],
    'worker-src': ["'self'", 'blob:'],
    'manifest-src': ["'self'"],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
  };
  const csp = Object.entries(directives)
    .map(([k, v]) => `${k} ${v.join(' ')}`)
    .join('; ');
  return isDev ? csp : `${csp}; upgrade-insecure-requests`;
}

export function middleware(request: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const csp = buildCsp(nonce, process.env.NODE_ENV !== 'production');

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', csp);
  return response;
}

// SEC2-N06: prefetch (RSC) so'rovlari ham middleware'dan o'tadi — CSP har javobda. Qolgan xavfsizlik
// sarlavhalari next.config `headers()` orqali barcha javoblarga (statik fayllar ham) qo'yiladi.
export const config = {
  matcher: [
    {
      source:
        '/((?!_next/static|_next/image|favicon|icon|covers/|audio/|health|robots.txt|manifest.webmanifest|sw.js|icons/).*)',
    },
  ],
};
