import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { middleware } from './middleware';
import { resetGuestAccessCache } from '@/lib/guest-access-server';
import { isGuestOpenPath, loginPathFor } from '@/lib/guest-access';

const API = 'https://api.zornavo.test';

function req(path: string, cookies: Record<string, string> = {}) {
  const r = new NextRequest(new URL(path, 'https://zornavo.test'));
  for (const [k, v] of Object.entries(cookies)) r.cookies.set(k, v);
  return r;
}

function stubSettings(body: unknown, ok = true) {
  const fetchMock = vi.fn(
    async () =>
      new Response(JSON.stringify(body), {
        status: ok ? 200 : 500,
        headers: { 'content-type': 'application/json' },
      }),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('middleware — mehmonlarga kirish (guest_access_web)', () => {
  beforeEach(() => {
    resetGuestAccessCache();
    vi.stubEnv('NEXT_PUBLIC_API_URL', API);
    vi.stubEnv('NEXT_PUBLIC_USE_MOCKS', 'false');
    vi.stubEnv('USE_MOCKS', 'false');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("ochiq rejim — mehmon sahifani ko'radi, noindex yo'q", async () => {
    stubSettings({ guest_access_web: true });
    const res = await middleware(req('/artist/abc'));
    expect(res.status).toBe(200);
    expect(res.headers.get('location')).toBeNull();
    expect(res.headers.get('x-robots-tag')).toBeNull();
  });

  it('yopiq rejim — mehmon /login?next=... ga (307), CSP va noindex bilan', async () => {
    const f = stubSettings({ guest_access_web: false, guest_access_mobile: true });
    const res = await middleware(req('/artist/abc?tab=albums'));
    expect(res.status).toBe(307);
    const loc = new URL(res.headers.get('location')!);
    expect(loc.pathname).toBe('/login');
    expect(loc.searchParams.get('next')).toBe('/artist/abc?tab=albums');
    expect(res.headers.get('x-robots-tag')).toContain('noindex');
    expect(res.headers.get('content-security-policy')).toMatch(/nonce-/);
    // API'ga `X-Client-Platform: web` bilan so'raladi
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${API}/settings/public`);
    expect((init.headers as Record<string, string>)['x-client-platform']).toBe('web');
  });

  it('yopiq rejim — bosh sahifa ham, next siz /login', async () => {
    stubSettings({ guest_access_web: false });
    const res = await middleware(req('/'));
    expect(new URL(res.headers.get('location')!).href).toBe('https://zornavo.test/login');
  });

  it("yopiq rejim — kirish, tiklash va huquqiy sahifalar ochiq (API so'ralmaydi)", async () => {
    const f = stubSettings({ guest_access_web: false });
    for (const p of [
      '/login',
      '/login?next=/x',
      '/auth/telegram',
      '/reset-password',
      '/verify-email',
      '/confirm-email',
      '/terms',
      '/privacy',
      '/cookies',
      '/copyright',
      '/community-guidelines',
      '/advertising-policy',
      '/how-recommendations-work',
    ]) {
      const res = await middleware(req(p));
      expect({ p, loc: res.headers.get('location') }).toEqual({ p, loc: null });
      expect(res.headers.get('x-robots-tag')).toBeNull();
    }
    expect(f).not.toHaveBeenCalled();
  });

  it("yopiq rejim — sessiya cookie'si bor foydalanuvchi o'tadi (noindex bilan)", async () => {
    stubSettings({ guest_access_web: false });
    for (const c of [{ zv_at: 'x' }, { zv_csrf: 'y' }] as Record<string, string>[]) {
      const res = await middleware(req('/library', c));
      expect(res.headers.get('location')).toBeNull();
      expect(res.headers.get('x-robots-tag')).toContain('noindex');
    }
  });

  it('API ishlamasa — sayt bloklanmaydi (fail-open); qiymat 30 s keshlanadi', async () => {
    const f = stubSettings({}, false);
    expect((await middleware(req('/search'))).headers.get('location')).toBeNull();
    resetGuestAccessCache();
    const g = stubSettings({ guest_access_web: false });
    await middleware(req('/search'));
    await middleware(req('/charts'));
    expect(g).toHaveBeenCalledTimes(1);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("API ichki manzildan so'raladi (web konteyneri internetga chiqmaydi)", async () => {
    vi.stubEnv('API_INTERNAL_URL', 'http://api:4000');
    const f = stubSettings({ guest_access_web: true });
    await middleware(req('/search'));
    expect((f.mock.calls[0] as unknown as [string])[0]).toBe('http://api:4000/settings/public');
  });

  it("API ishlamasa har o'tishda qayta kutilmaydi; parallel so'rovlar bittaga birlashadi", async () => {
    const f = stubSettings({}, false);
    await Promise.all([middleware(req('/search')), middleware(req('/charts'))]);
    await middleware(req('/genres'));
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("mock rejimida server API'ni so'ramaydi", async () => {
    vi.stubEnv('NEXT_PUBLIC_USE_MOCKS', 'true');
    const f = stubSettings({ guest_access_web: false });
    const res = await middleware(req('/artist/abc'));
    expect(res.headers.get('location')).toBeNull();
    expect(f).not.toHaveBeenCalled();
  });
});

describe('guest-access yordamchilari', () => {
  it('isGuestOpenPath: prefiks faqat segment chegarasida', () => {
    expect(isGuestOpenPath('/terms')).toBe(true);
    expect(isGuestOpenPath('/terms/old')).toBe(true);
    expect(isGuestOpenPath('/termsx')).toBe(false);
    expect(isGuestOpenPath('/s/abc')).toBe(false);
    expect(isGuestOpenPath('/presale/1')).toBe(false);
  });

  it("loginPathFor: tashqi manzilga yo'naltirmaydi", () => {
    expect(loginPathFor('/album/1', '?x=1')).toBe('/login?next=%2Falbum%2F1%3Fx%3D1');
    expect(loginPathFor('//evil.com')).toBe('/login');
    expect(loginPathFor('/')).toBe('/login');
  });
});
