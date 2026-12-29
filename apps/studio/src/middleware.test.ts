import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { AUTH_COOKIES } from '@zornavo/shared';
import { ACCESS_COOKIE, MOCK_SESSION_COOKIE, REFRESH_COOKIE } from '@zornavo/panel-ui/security';
import { config as middlewareConfig, middleware } from './middleware';
import { securityHeaders } from '@zornavo/panel-ui/security';
import { staticSecurityHeaders } from '../next.config';

const HOST = 'artist.localhost';
const req = (path: string, cookies: Record<string, string> = {}) =>
  new NextRequest(new URL(path, `https://${HOST}`), {
    headers: {
      host: HOST,
      cookie: Object.entries(cookies)
        .map(([k, v]) => `${k}=${v}`)
        .join('; '),
    },
  });
const isLoginRedirect = (res: Response) =>
  res.status >= 300 && res.status < 400 && (res.headers.get('location') ?? '').includes('/login');

describe('middleware — sessiya cookie kelishuvi (@zornavo/shared)', () => {
  const saved = { ...process.env };
  beforeEach(() => {
    process.env = { ...saved, USE_MOCKS: 'false', NODE_ENV: 'test' };
  });
  afterEach(() => {
    process.env = { ...saved };
  });

  it('cookie nomlari shared konstantalaridan', () => {
    expect(ACCESS_COOKIE).toBe(AUTH_COOKIES.access);
    expect(REFRESH_COOKIE).toBe(AUTH_COOKIES.refresh);
  });

  it('sessiyasiz — /login ga', () => {
    expect(isLoginRedirect(middleware(req('/releases')))).toBe(true);
  });

  it("API access yoki refresh cookie bilan — o'tkaziladi", () => {
    expect(isLoginRedirect(middleware(req('/releases', { [AUTH_COOKIES.access]: 'x' })))).toBe(
      false,
    );
    expect(isLoginRedirect(middleware(req('/releases', { [AUTH_COOKIES.refresh]: 'x' })))).toBe(
      false,
    );
  });

  it('access cookie muddati tugagan, sessiya tirik (faqat CSRF cookie qolgan) — /login ga chiqarilmaydi', () => {
    expect(isLoginRedirect(middleware(req('/releases', { [AUTH_COOKIES.csrf]: 'x' })))).toBe(false);
  });

  it('eski zn_at/zn_rt nomlari sessiya hisoblanmaydi', () => {
    expect(isLoginRedirect(middleware(req('/releases', { zn_at: 'x', zn_rt: 'x' })))).toBe(true);
  });

  it("mock sessiya cookie'si mock rejim o'chiq bo'lsa qabul qilinmaydi", () => {
    expect(
      isLoginRedirect(middleware(req('/releases', { [MOCK_SESSION_COOKIE]: 'super_admin' }))),
    ).toBe(true);
  });

  it('mock rejim (dev) yoqilganda mock sessiya qabul qilinadi', () => {
    process.env.USE_MOCKS = 'true';
    expect(
      isLoginRedirect(middleware(req('/releases', { [MOCK_SESSION_COOKIE]: 'super_admin' }))),
    ).toBe(false);
  });

  it("productionda USE_MOCKS=true — so'rov xizmat qilinmaydi (fail closed)", () => {
    process.env = { ...saved, USE_MOCKS: 'true', NODE_ENV: 'production' };
    delete process.env.ALLOW_MOCKS_IN_PROD;
    expect(() => middleware(req('/releases', { [MOCK_SESSION_COOKIE]: 'super_admin' }))).toThrow(
      /rad etildi/,
    );
  });

  it("SEC2-N06: prefetch so'rovlari ham CSP va xavfsizlik sarlavhalarini oladi", () => {
    const r = new NextRequest(new URL('/releases', `https://${HOST}`), {
      headers: {
        host: HOST,
        cookie: `${AUTH_COOKIES.access}=x`,
        'next-router-prefetch': '1',
        rsc: '1',
        purpose: 'prefetch',
      },
    });
    const res = middleware(r);
    expect(res.headers.get('content-security-policy')).toMatch(/script-src [^;]*'nonce-/);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(JSON.stringify(middlewareConfig.matcher)).not.toMatch(/prefetch|missing/);
  });

  it('SEC2-N06: next.config statik sarlavhalari middleware bilan bir xil', () => {
    for (const dev of [true, false]) {
      expect(Object.fromEntries(staticSecurityHeaders(dev).map((h) => [h.key, h.value]))).toEqual(
        securityHeaders(dev),
      );
    }
  });
});

describe('CSP — xatolarni kuzatish (Sentry/GlitchTip)', () => {
  it("NEXT_PUBLIC_SENTRY_DSN manbasi connect-src da; bo'sh bo'lsa — yo'q", () => {
    const prev = process.env.NEXT_PUBLIC_SENTRY_DSN;
    try {
      process.env.NEXT_PUBLIC_SENTRY_DSN = 'https://pubkey@sentry.zornavo.uz/5';
      const withDsn = middleware(
        new NextRequest(new URL('/login', 'http://localhost:3002')),
      ).headers.get('content-security-policy')!;
      expect(withDsn.split('; ').find((d) => d.startsWith('connect-src '))).toContain(
        'https://sentry.zornavo.uz',
      );
      expect(withDsn).not.toContain('pubkey');
      process.env.NEXT_PUBLIC_SENTRY_DSN = '';
      const without = middleware(
        new NextRequest(new URL('/login', 'http://localhost:3002')),
      ).headers.get('content-security-policy')!;
      expect(without).not.toContain('sentry.zornavo.uz');
    } finally {
      if (prev === undefined) delete process.env.NEXT_PUBLIC_SENTRY_DSN;
      else process.env.NEXT_PUBLIC_SENTRY_DSN = prev;
    }
  });
});
