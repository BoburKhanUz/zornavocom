import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { buildCsp, config, middleware } from './middleware';

describe('middleware — SEC2-N06', () => {
  it("prefetch (RSC) so'rovlari ham nonce'li CSP oladi", async () => {
    const req = new NextRequest(new URL('/search', 'https://zornavo.localhost'), {
      headers: { 'next-router-prefetch': '1', rsc: '1', purpose: 'prefetch' },
    });
    const res = await middleware(req);
    expect(res.headers.get('content-security-policy')).toMatch(/script-src [^;]*'nonce-[^']+'/);
    expect(res.headers.get('content-security-policy')).toMatch(/frame-ancestors 'none'/);
  });

  it("matcher prefetch so'rovlarini chiqarib tashlamaydi", () => {
    expect(JSON.stringify(config.matcher)).not.toMatch(/prefetch|missing/);
  });
});

describe('CSP — xatolarni kuzatish (Sentry/GlitchTip)', () => {
  afterEach(() => vi.unstubAllEnvs());

  it("DSN berilsa — uning manbasi connect-src ga qo'shiladi (kalitsiz)", () => {
    vi.stubEnv('NEXT_PUBLIC_SENTRY_DSN', 'https://pubkey@glitchtip.zornavo.uz/3');
    const csp = buildCsp('n', false);
    const connect = csp.split('; ').find((d) => d.startsWith('connect-src '))!;
    expect(connect).toContain('https://glitchtip.zornavo.uz');
    expect(csp).not.toContain('pubkey');
  });

  it("DSN bo'sh — connect-src o'zgarmaydi", () => {
    vi.stubEnv('NEXT_PUBLIC_SENTRY_DSN', '');
    expect(buildCsp('n', false)).not.toMatch(/glitchtip|sentry/);
  });
});

describe('CSP — storage (R2) va CDN', () => {
  afterEach(() => vi.unstubAllEnvs());

  it("STORAGE_ORIGINS connect-src va img-src ga qo'shiladi (presigned PUT/GET)", () => {
    vi.stubEnv(
      'STORAGE_ORIGINS',
      'https://acc.r2.cloudflarestorage.com/zornavo-uploads, not a url',
    );
    const csp = buildCsp('n', false);
    const dir = (name: string) => csp.split('; ').find((d) => d.startsWith(`${name} `))!;
    expect(dir('connect-src')).toContain('https://acc.r2.cloudflarestorage.com');
    expect(dir('img-src')).toContain('https://acc.r2.cloudflarestorage.com');
    expect(csp).not.toContain('zornavo-uploads');
    expect(csp).not.toContain('not a url');
  });

  it('brauzer YouTube muqovasini toʻgʻridan-toʻgʻri yuklay olmaydi (muqova API orqali)', () => {
    const csp = buildCsp('n', false);
    expect(csp).not.toMatch(/ytimg|googlevideo|\/\/(www\.)?youtube\.com/);
    expect(csp.match(/youtube/g)).toHaveLength(1); // faqat frame-src: youtube-nocookie
  });

  it('NEXT_PUBLIC_CDN_URL ishga tushish vaqtida media-src va connect-src ga tushadi', () => {
    vi.stubEnv('NEXT_PUBLIC_CDN_URL', 'https://cdn.zornavo.com');
    const csp = buildCsp('n', false);
    expect(csp.split('; ').find((d) => d.startsWith('media-src '))).toContain(
      'https://cdn.zornavo.com',
    );
    expect(csp.split('; ').find((d) => d.startsWith('connect-src '))).toContain(
      'https://cdn.zornavo.com',
    );
  });
});

describe('middleware — ?lang= (hreflang manzillari)', () => {
  it("to'g'ri qiymat: so'rov sarlavhasi va til cookie'si", async () => {
    const req = new NextRequest(new URL('/track/t1?lang=uz-cyrl', 'https://zornavo.localhost'));
    const res = await middleware(req);
    expect(res.headers.get('x-middleware-request-x-zornavo-lang')).toBe('uz-Cyrl');
    expect(res.cookies.get('NEXT_LOCALE')?.value).toBe('uz-Cyrl');
  });

  it("noto'g'ri qiymat va klient soxtalashtirgan sarlavha e'tiborsiz", async () => {
    const req = new NextRequest(new URL('/track/t1?lang=de', 'https://zornavo.localhost'), {
      headers: { 'x-zornavo-lang': 'ru' },
    });
    const res = await middleware(req);
    expect(res.headers.get('x-middleware-request-x-zornavo-lang')).toBeNull();
    expect(res.cookies.get('NEXT_LOCALE')).toBeUndefined();
  });

  it("cookie allaqachon shu til bo'lsa — qayta yozilmaydi", async () => {
    const req = new NextRequest(new URL('/?lang=ru', 'https://zornavo.localhost'), {
      headers: { cookie: 'NEXT_LOCALE=ru' },
    });
    const res = await middleware(req);
    expect(res.headers.get('x-middleware-request-x-zornavo-lang')).toBe('ru');
    expect(res.headers.get('set-cookie')).toBeNull();
  });
});
