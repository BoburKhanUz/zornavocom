import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTH_COOKIES, AUTH_HEADERS, AUTH_TRANSPORT_COOKIE } from '@zornavo/shared';
import { authHeaders, createHttpApi } from './http';

type Call = { url: string; init: RequestInit };

describe('web HTTP klienti — API auth kelishuvi', () => {
  let calls: Call[];
  beforeEach(() => {
    calls = [];
    document.cookie = `${AUTH_COOKIES.csrf}=tok123; path=/`;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response(JSON.stringify({ retryAfterSec: 60, expiresInSec: 300 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    document.cookie = `${AUTH_COOKIES.csrf}=; max-age=0; path=/`;
  });

  it('nomlar @zornavo/shared dan: zv_* cookie, x-csrf-token, x-auth-transport', () => {
    const h = authHeaders('POST');
    expect(h[AUTH_HEADERS.transport]).toBe(AUTH_TRANSPORT_COOKIE);
    expect(h[AUTH_HEADERS.csrf]).toBe('tok123');
    expect(AUTH_COOKIES.csrf.startsWith('zn_')).toBe(false);
    expect(authHeaders('GET')[AUTH_HEADERS.csrf]).toBeUndefined();
    expect(authHeaders('GET')[AUTH_HEADERS.transport]).toBe(AUTH_TRANSPORT_COOKIE);
  });

  it('captcha JSON body\'da captchaToken; X-Turnstile-Token yo\'q; transport doim cookie', async () => {
    const api = createHttpApi('https://api.test');
    await api.auth.requestPhoneOtp({ phone: '+998901234567', captchaToken: 'cf-token' });
    expect(calls).toHaveLength(1);
    const { init, url } = calls[0]!;
    expect(url).toBe('https://api.test/auth/phone/request');
    const headers = init.headers as Record<string, string>;
    expect(headers[AUTH_HEADERS.transport]).toBe(AUTH_TRANSPORT_COOKIE);
    expect(headers[AUTH_HEADERS.csrf]).toBe('tok123');
    expect(Object.keys(headers).map((k) => k.toLowerCase())).not.toContain('x-turnstile-token');
    expect(JSON.parse(String(init.body))).toEqual({ phone: '+998901234567', captchaToken: 'cf-token' });
    expect(init.credentials).toBe('include');
  });

  it('captcha bo\'lmasa body\'da captchaToken maydoni yo\'q', async () => {
    const api = createHttpApi('https://api.test');
    await api.auth.requestPhoneOtp({ phone: '+998901234567' });
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ phone: '+998901234567' });
  });
});

describe('ro\'yxatdan o\'tish (API: doim 202, sessiyasiz)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('202 dan keyin kirish; kirish o\'xshamasa REGISTRATION_ACCEPTED', async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        calls.push(new URL(url).pathname);
        if (url.endsWith('/auth/email/register'))
          return new Response(JSON.stringify({ status: 'accepted' }), { status: 202 });
        return new Response(
          JSON.stringify({ statusCode: 401, code: 'INVALID_CREDENTIALS', message: 'x' }),
          { status: 401 },
        );
      }),
    );
    const api = createHttpApi('https://api.test');
    await expect(
      api.auth.emailRegister({ email: 'a@b.uz', password: 'parol12345', displayName: 'A' }),
    ).rejects.toMatchObject({ code: 'REGISTRATION_ACCEPTED' });
    expect(calls).toEqual(['/auth/email/register', '/auth/email/login']);
  });
});
