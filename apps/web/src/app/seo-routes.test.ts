import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetGuestAccessCache } from '@/lib/guest-access-server';
import { PRIVATE_PATHS, SITEMAP_PATHS } from '@/lib/seo';
import { staticSitemapUrls } from '@/lib/sitemap';
import robots from './robots';
import { GET as sitemapFile } from './sitemaps/[name]/route';
import { GET as sitemapIndex } from './sitemap.xml/route';

describe('robots.txt / sitemap.xml', () => {
  it('robots: sitemap manzili va shaxsiy sahifalar yopiq', () => {
    const r = robots();
    expect(r.sitemap).toMatch(/^https?:\/\/[^/]+\/sitemap\.xml$/);
    const rule = Array.isArray(r.rules) ? r.rules[0]! : r.rules;
    expect(rule.disallow).toEqual(expect.arrayContaining(['/library', '/settings', '/login']));
  });

  const locs = (xml: string) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]!);
  const file = (name: string) =>
    sitemapFile(new Request('https://zornavo.test'), { params: Promise.resolve({ name }) });
  /** Soxta API: `/settings/public` va `/sitemap*`. */
  const stubApi = (routes: Record<string, unknown>) => {
    vi.stubEnv('NEXT_PUBLIC_API_URL', 'https://api.zornavo.test');
    vi.stubEnv('NEXT_PUBLIC_USE_MOCKS', 'false');
    vi.stubEnv('USE_MOCKS', 'false');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const body = routes[url.replace('https://api.zornavo.test', '')];
        return new Response(JSON.stringify(body ?? {}), { status: body ? 200 : 503 });
      }),
    );
  };

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    resetGuestAccessCache();
  });

  it('"faqat akkaunt bilan" rejimida: faqat huquqiy sahifalar, katalog fayli yo\'q', async () => {
    stubApi({ '/settings/public': { guest_access_web: false } });
    const urls = (await staticSitemapUrls()).map((i) => new URL(i.loc).pathname);
    expect(urls).toEqual(expect.arrayContaining(['/terms', '/privacy']));
    for (const p of ['/', '/charts', '/genres', '/premium']) expect(urls).not.toContain(p);
    expect(locs(await (await sitemapIndex()).text())).toHaveLength(1);
    expect((await file('track-1.xml')).status).toBe(404);
  });

  it("indeks: statik fayl va katalog fayllari (sahifalarga bo'lingan)", async () => {
    stubApi({
      '/settings/public': { guest_access_web: true },
      '/sitemap': {
        pageSize: 100,
        counts: { track: 201, album: 1, artist: 0, playlist: 0, genre: 0, video: 0 },
      },
    });
    const res = await sitemapIndex();
    expect(res.headers.get('content-type')).toContain('application/xml');
    expect(locs(await res.text()).map((u) => new URL(u).pathname)).toEqual([
      '/sitemaps/pages.xml',
      '/sitemaps/track-1.xml',
      '/sitemaps/track-2.xml',
      '/sitemaps/track-3.xml',
      '/sitemaps/album-1.xml',
    ]);
  });

  it('katalog fayli: manzil va lastmod, maxsus belgilar qochiriladi; API ishlamasa 503', async () => {
    stubApi({
      '/settings/public': { guest_access_web: true },
      '/sitemap/video?page=1': { items: [{ ref: 'a&b', updatedAt: '2026-12-28T00:00:00.000Z' }] },
    });
    const xml = await (await file('video-1.xml')).text();
    expect(new URL(locs(xml)[0]!).pathname).toBe('/video/a%26b');
    expect(xml).toContain('<lastmod>2026-12-28T00:00:00.000Z</lastmod>');
    expect((await file('track-1.xml')).status).toBe(503);
    expect((await file('user-1.xml')).status).toBe(404);
    expect((await file('../x.xml')).status).toBe(404);
  });

  it('indeks: katalog API ishlamasa statik sahifalar baribir beriladi', async () => {
    stubApi({ '/settings/public': { guest_access_web: true } });
    expect(locs(await (await sitemapIndex()).text())).toHaveLength(1);
  });

  it('statik sahifa x-default + 4 til manzili, har birida 5 ta hreflang', async () => {
    const items = await staticSitemapUrls();
    const site = new URL(items[0]!.loc).origin;
    expect(items.filter((i) => new URL(i.loc).pathname === '/charts').map((i) => i.loc)).toEqual([
      `${site}/charts`,
      `${site}/charts?lang=uz`,
      `${site}/charts?lang=uz-Cyrl`,
      `${site}/charts?lang=ru`,
      `${site}/charts?lang=en`,
    ]);
    for (const it of items) expect(Object.keys(it.alternates ?? {})).toHaveLength(5);
    const xml = await (await file('pages.xml')).text();
    expect(xml).toContain('xmlns:xhtml="http://www.w3.org/1999/xhtml"');
    expect(xml).toContain(
      `<xhtml:link rel="alternate" hreflang="uz-Cyrl" href="${site}/terms?lang=uz-Cyrl" />`,
    );
    expect(xml).toContain(
      `<xhtml:link rel="alternate" hreflang="x-default" href="${site}/terms" />`,
    );
  });

  it("shaxsiy sahifa va ichki qidiruv yo'q, har biri mavjud sahifa", async () => {
    expect((await staticSitemapUrls()).length).toBe(SITEMAP_PATHS.length * 5);
    for (const { path } of SITEMAP_PATHS) {
      expect(path).not.toBe('/search');
      expect(PRIVATE_PATHS.some((p) => path.startsWith(p))).toBe(false);
      const dir = join(__dirname, '(main)', path === '/' ? '' : path);
      const billing = join(__dirname, '(billing)', path);
      expect(existsSync(join(dir, 'page.tsx')) || existsSync(join(billing, 'page.tsx')), path).toBe(
        true,
      );
    }
  });
});
