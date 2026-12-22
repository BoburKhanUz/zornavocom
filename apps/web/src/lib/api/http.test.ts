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
        return new Response(JSON.stringify({ sent: true, retryAfterSec: 60, expiresInSec: 300 }), {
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

  it('202 qabul qilindi: avtomatik kirish yo\'q (email tasdiqlangach kiriladi)', async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        calls.push(new URL(url).pathname);
        return new Response(JSON.stringify({ status: 'accepted' }), { status: 202 });
      }),
    );
    const api = createHttpApi('https://api.test');
    await expect(
      api.auth.emailRegister({ email: 'a@b.uz', password: 'parol12345', displayName: 'A' }),
    ).resolves.toEqual({ status: 'accepted' });
    expect(calls).toEqual(['/auth/email/register']);
  });

  it('EMAIL_NOT_VERIFIED kodi saqlanadi (UI "pochtani tekshiring" ko\'rsatadi)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ statusCode: 403, code: 'EMAIL_NOT_VERIFIED', message: 'x' }), {
            status: 403,
          }),
      ),
    );
    const api = createHttpApi('https://api.test');
    await expect(api.auth.emailLogin({ email: 'a@b.uz', password: 'parol12345' })).rejects.toMatchObject({
      code: 'EMAIL_NOT_VERIFIED',
      statusCode: 403,
    });
  });

  it('sessiyalar va hamma joydan chiqish yo\'llari', async () => {
    const calls: Array<[string, string]> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push([String(init.method), new URL(url).pathname]);
        if (url.endsWith('/auth/sessions') && init.method === 'GET') return new Response('[]', { status: 200 });
        if (init.method === 'DELETE' && url.includes('/auth/sessions/')) return new Response(null, { status: 204 });
        return new Response(JSON.stringify({ revoked: 2 }), { status: 200 });
      }),
    );
    const api = createHttpApi('https://api.test');
    await api.auth.sessions();
    await api.auth.revokeSession('00000000-0000-4000-8000-000000000001');
    await expect(api.auth.revokeOtherSessions()).resolves.toEqual({ revoked: 2 });
    await expect(api.auth.logoutAll()).resolves.toEqual({ revoked: 2 });
    expect(calls).toEqual([
      ['GET', '/auth/sessions'],
      ['DELETE', '/auth/sessions/00000000-0000-4000-8000-000000000001'],
      ['DELETE', '/auth/sessions'],
      ['POST', '/auth/logout/all'],
    ]);
  });

  it('ro\'yxatlar: API sahifalangan {items} ham, massiv ham qabul qilinadi', async () => {
    const track = {
      id: '00000000-0000-4000-8000-000000000001',
      title: 'T',
      durationSec: 100,
      explicit: false,
      coverUrl: null,
      playCount: 0,
      artists: [],
      album: null,
    };
    let paged = true;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(paged ? { items: [track], nextCursor: 'c' } : [track]), { status: 200 })),
    );
    const api = createHttpApi('https://api.test');
    expect((await api.library.likedTracks()).map((t) => t.id)).toEqual([track.id]);
    paged = false;
    expect((await api.library.likedTracks()).map((t) => t.id)).toEqual([track.id]);
  });

  it('pleylist 404 bo\'lsa tahririyat to\'plami (/collections/:id) so\'raladi', async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const path = new URL(url).pathname;
        calls.push(path);
        if (path.startsWith('/playlists/')) {
          return new Response(JSON.stringify({ statusCode: 404, code: 'NOT_FOUND', message: 'x' }), { status: 404 });
        }
        return new Response(JSON.stringify({ statusCode: 500, code: 'X', message: 'stop' }), { status: 500 });
      }),
    );
    const api = createHttpApi('https://api.test');
    await expect(api.playlist('abc')).rejects.toMatchObject({ statusCode: 500 });
    expect(calls).toEqual(['/playlists/abc', '/collections/abc']);
  });

  it('tinglash hodisasi clientEventId bilan yuboriladi (idempotentlik)', async () => {
    const bodies: Record<string, unknown>[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        bodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
        return new Response(null, { status: 204 });
      }),
    );
    const api = createHttpApi('https://api.test');
    await api.library.recordPlay({ trackId: 't', source: 'album', listenedSec: 31 });
    expect(bodies[0]).toMatchObject({ trackId: 't', listenedSec: 31 });
    expect(String(bodies[0]!.clientEventId)).toMatch(/^[0-9a-f-]{36}$/);
  });
});
