import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { buildCsp, config, middleware } from './middleware';

describe('middleware — SEC2-N06', () => {
  it('prefetch (RSC) so\'rovlari ham nonce\'li CSP oladi', () => {
    const req = new NextRequest(new URL('/search', 'https://zornavo.localhost'), {
      headers: { 'next-router-prefetch': '1', rsc: '1', purpose: 'prefetch' },
    });
    const res = middleware(req);
    expect(res.headers.get('content-security-policy')).toMatch(/script-src [^;]*'nonce-[^']+'/);
    expect(res.headers.get('content-security-policy')).toMatch(/frame-ancestors 'none'/);
  });

  it('matcher prefetch so\'rovlarini chiqarib tashlamaydi', () => {
    expect(JSON.stringify(config.matcher)).not.toMatch(/prefetch|missing/);
  });
});

describe('CSP — xatolarni kuzatish (Sentry/GlitchTip)', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('DSN berilsa — uning manbasi connect-src ga qo\'shiladi (kalitsiz)', () => {
    vi.stubEnv('NEXT_PUBLIC_SENTRY_DSN', 'https://pubkey@glitchtip.zornavo.uz/3');
    const csp = buildCsp('n', false);
    const connect = csp.split('; ').find((d) => d.startsWith('connect-src '))!;
    expect(connect).toContain('https://glitchtip.zornavo.uz');
    expect(csp).not.toContain('pubkey');
  });

  it('DSN bo\'sh — connect-src o\'zgarmaydi', () => {
    vi.stubEnv('NEXT_PUBLIC_SENTRY_DSN', '');
    expect(buildCsp('n', false)).not.toMatch(/glitchtip|sentry/);
  });
});
