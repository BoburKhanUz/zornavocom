import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { config, middleware } from './middleware';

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
