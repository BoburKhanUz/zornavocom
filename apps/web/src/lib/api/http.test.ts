import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTH_COOKIES, AUTH_HEADERS, AUTH_TRANSPORT_COOKIE } from '@zornavo/shared';
import { authHeaders, createHttpApi, onLoginRequired } from './http';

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

  it("har so'rovda X-Client-Platform: web (API mehmon doirasi)", async () => {
    expect(authHeaders('GET')[AUTH_HEADERS.clientPlatform]).toBe('web');
    expect(authHeaders('POST')[AUTH_HEADERS.clientPlatform]).toBe('web');
    const api = createHttpApi('https://api.test');
    await api.auth.requestPhoneOtp({ phone: '+998901234567' }).catch(() => undefined);
    expect((calls[0]!.init.headers as Record<string, string>)['x-client-platform']).toBe('web');
  });

  it('401 LOGIN_REQUIRED — onLoginRequired tinglovchilari chaqiriladi', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ statusCode: 401, code: 'LOGIN_REQUIRED', message: 'kiring' }),
            { status: 401, headers: { 'Content-Type': 'application/json' } },
          ),
      ),
    );
    const seen = vi.fn();
    const off = onLoginRequired(seen);
    const api = createHttpApi('https://api.test');
    await expect(api.listener.publicSettings()).rejects.toMatchObject({ code: 'LOGIN_REQUIRED' });
    expect(seen).toHaveBeenCalledTimes(1);
    off();
  });

  it("captcha JSON body'da captchaToken; X-Turnstile-Token yo'q; transport doim cookie", async () => {
    const api = createHttpApi('https://api.test');
    await api.auth.requestPhoneOtp({ phone: '+998901234567', captchaToken: 'cf-token' });
    expect(calls).toHaveLength(1);
    const { init, url } = calls[0]!;
    expect(url).toBe('https://api.test/auth/phone/request');
    const headers = init.headers as Record<string, string>;
    expect(headers[AUTH_HEADERS.transport]).toBe(AUTH_TRANSPORT_COOKIE);
    expect(headers[AUTH_HEADERS.csrf]).toBe('tok123');
    expect(Object.keys(headers).map((k) => k.toLowerCase())).not.toContain('x-turnstile-token');
    expect(JSON.parse(String(init.body))).toEqual({
      phone: '+998901234567',
      captchaToken: 'cf-token',
    });
    expect(init.credentials).toBe('include');
  });

  it("captcha bo'lmasa body'da captchaToken maydoni yo'q", async () => {
    const api = createHttpApi('https://api.test');
    await api.auth.requestPhoneOtp({ phone: '+998901234567' });
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ phone: '+998901234567' });
  });
});

describe("ro'yxatdan o'tish (API: doim 202, sessiyasiz)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("202 qabul qilindi: avtomatik kirish yo'q (email tasdiqlangach kiriladi)", async () => {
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
          new Response(
            JSON.stringify({ statusCode: 403, code: 'EMAIL_NOT_VERIFIED', message: 'x' }),
            {
              status: 403,
            },
          ),
      ),
    );
    const api = createHttpApi('https://api.test');
    await expect(
      api.auth.emailLogin({ email: 'a@b.uz', password: 'parol12345' }),
    ).rejects.toMatchObject({
      code: 'EMAIL_NOT_VERIFIED',
      statusCode: 403,
    });
  });

  it("sessiyalar va hamma joydan chiqish yo'llari", async () => {
    const calls: Array<[string, string]> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push([String(init.method), new URL(url).pathname]);
        if (url.endsWith('/auth/sessions') && init.method === 'GET')
          return new Response('[]', { status: 200 });
        if (init.method === 'DELETE' && url.includes('/auth/sessions/'))
          return new Response(null, { status: 204 });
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

  it("ro'yxatlar: API sahifalangan {items} ham, massiv ham qabul qilinadi", async () => {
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
      vi.fn(
        async () =>
          new Response(JSON.stringify(paged ? { items: [track], nextCursor: 'c' } : [track]), {
            status: 200,
          }),
      ),
    );
    const api = createHttpApi('https://api.test');
    expect((await api.library.likedTracks()).map((t) => t.id)).toEqual([track.id]);
    paged = false;
    expect((await api.library.likedTracks()).map((t) => t.id)).toEqual([track.id]);
  });

  it("pleylist 404 bo'lsa tahririyat to'plami (/collections/:id) so'raladi", async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const path = new URL(url).pathname;
        calls.push(path);
        if (path.startsWith('/playlists/')) {
          return new Response(
            JSON.stringify({ statusCode: 404, code: 'NOT_FOUND', message: 'x' }),
            { status: 404 },
          );
        }
        return new Response(JSON.stringify({ statusCode: 500, code: 'X', message: 'stop' }), {
          status: 500,
        });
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

describe('SEC2-N01: 2FA — global MFA_REQUIRED va /auth/mfa/verify', () => {
  afterEach(() => vi.unstubAllGlobals());
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const user = {
    id: '00000000-0000-4000-8000-000000000001',
    displayName: 'Ali',
    phone: null,
    email: null,
    avatarUrl: null,
    locale: 'uz-Latn',
    roles: ['listener'],
    hideExplicit: false,
    createdAt: '2026-01-01T00:00:00Z',
  };

  it("401 → refresh server xatosi: sessiya tugagan deb hisoblanmaydi; 401 bo'lsa — tugagan", async () => {
    let refreshStatus = 500;
    const seen: Array<[string, boolean | undefined]> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        seen.push([url, init.keepalive]);
        return new Response('{}', { status: url.endsWith('/auth/refresh') ? refreshStatus : 401 });
      }),
    );
    const api = createHttpApi('https://api.test');
    await expect(api.me()).rejects.toMatchObject({ statusCode: 500 });
    expect(seen.at(-1)).toEqual(['https://api.test/auth/refresh', true]);
    refreshStatus = 401;
    await expect(api.me()).rejects.toMatchObject({ statusCode: 401 });
  });

  it("token muddati o'tgani ma'lum bo'lsa avval yangilanadi (ortiqcha 401 yo'q)", async () => {
    localStorage.setItem('zn-session-at', String(Date.now() - 20 * 60_000));
    document.cookie = `${AUTH_COOKIES.csrf}=tok123; path=/`;
    const urls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(url);
        return new Response('{}', { status: 200 });
      }),
    );
    const api = createHttpApi('https://api.test');
    await api.me().catch(() => undefined);
    await api.me().catch(() => undefined);
    expect(urls).toEqual([
      'https://api.test/auth/refresh',
      'https://api.test/me',
      'https://api.test/me',
    ]);
    localStorage.clear();
    document.cookie = `${AUTH_COOKIES.csrf}=; max-age=0; path=/`;
  });

  it("403 MFA_REQUIRED → listener chaqiriladi; tasdiqdan keyin so'rov o'tadi", async () => {
    const { onMfaRequired } = await import('../auth/mfa');
    const seen: string[] = [];
    const responses = [json(403, { statusCode: 403, code: 'MFA_REQUIRED', message: '2FA' })];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        seen.push(`${init.method} ${url} ${String(init.body ?? '')}`);
        return responses.shift() ?? json(200, { user, mfaRequired: false });
      }),
    );
    const listener = vi.fn();
    const off = onMfaRequired(listener);
    const api = createHttpApi('https://api.test');
    await expect(api.library.playlists()).rejects.toMatchObject({
      statusCode: 403,
      code: 'MFA_REQUIRED',
    });
    expect(listener).toHaveBeenCalledTimes(1);
    // Tasdiqlash endpointining o'z xatosi global oynani qayta ochmaydi
    responses.push(json(403, { statusCode: 403, code: 'MFA_REQUIRED', message: '2FA' }));
    await expect(api.auth.verifyMfa('123456')).rejects.toMatchObject({ code: 'MFA_REQUIRED' });
    expect(listener).toHaveBeenCalledTimes(1);
    const res = await api.auth.verifyMfa('123456');
    expect(res.mfaRequired).toBe(false);
    expect(seen.at(-1)).toBe('POST https://api.test/auth/mfa/verify {"code":"123456"}');
    off();
  });
});
