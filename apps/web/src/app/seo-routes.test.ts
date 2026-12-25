import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { resolveSitemap } from 'next/dist/build/webpack/loaders/metadata/resolve-route-data';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetGuestAccessCache } from '@/lib/guest-access-server';
import { PRIVATE_PATHS, SITEMAP_PATHS } from '@/lib/seo';
import robots from './robots';
import sitemap from './sitemap';

describe('robots.txt / sitemap.xml', () => {
  it('robots: sitemap manzili va shaxsiy sahifalar yopiq', () => {
    const r = robots();
    expect(r.sitemap).toMatch(/^https?:\/\/[^/]+\/sitemap\.xml$/);
    const rule = Array.isArray(r.rules) ? r.rules[0]! : r.rules;
    expect(rule.disallow).toEqual(expect.arrayContaining(['/library', '/settings', '/login']));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    resetGuestAccessCache();
  });

  it('sitemap: "faqat akkaunt bilan" rejimida faqat huquqiy sahifalar', async () => {
    vi.stubEnv('NEXT_PUBLIC_API_URL', 'https://api.zornavo.test');
    vi.stubEnv('NEXT_PUBLIC_USE_MOCKS', 'false');
    vi.stubEnv('USE_MOCKS', 'false');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ guest_access_web: false }), { status: 200 })),
    );
    const urls = (await sitemap()).map((i) => new URL(i.url).pathname);
    expect(urls).toEqual(expect.arrayContaining(['/terms', '/privacy']));
    for (const p of ['/', '/charts', '/search', '/genres', '/premium'])
      expect(urls).not.toContain(p);
  });

  it('sitemap: har sahifa x-default + 4 til manzili, har birida 5 ta hreflang (xhtml:link)', async () => {
    const items = await sitemap();
    const site = new URL(items[0]!.url).origin;
    const charts = items.filter((i) => new URL(i.url).pathname === '/charts').map((i) => i.url);
    expect(charts).toEqual([
      `${site}/charts`,
      `${site}/charts?lang=uz`,
      `${site}/charts?lang=uz-Cyrl`,
      `${site}/charts?lang=ru`,
      `${site}/charts?lang=en`,
    ]);
    const home = items.find((i) => i.url === `${site}/?lang=ru`)!;
    expect(home.alternates?.languages).toEqual({
      uz: `${site}/?lang=uz`,
      'uz-Cyrl': `${site}/?lang=uz-Cyrl`,
      ru: `${site}/?lang=ru`,
      en: `${site}/?lang=en`,
      'x-default': site,
    });
    for (const it of items) expect(Object.keys(it.alternates?.languages ?? {})).toHaveLength(5);
  });

  it('sitemap.xml: Next serializatori xhtml:link hreflang teglarini chiqaradi', async () => {
    const xml = resolveSitemap(await sitemap());
    expect(xml).toContain('xmlns:xhtml="http://www.w3.org/1999/xhtml"');
    const site = new URL((await sitemap())[0]!.url).origin;
    expect(xml).toContain(
      `<xhtml:link rel="alternate" hreflang="uz-Cyrl" href="${site}/terms?lang=uz-Cyrl" />`,
    );
    expect(xml).toContain(
      `<xhtml:link rel="alternate" hreflang="x-default" href="${site}/terms" />`,
    );
    expect(xml).toContain(`<loc>${site}/terms?lang=en</loc>`);
  });

  it("sitemap: mutlaq URL, shaxsiy sahifa yo'q, har biri mavjud sahifa", async () => {
    const items = await sitemap();
    expect(items.length).toBe(SITEMAP_PATHS.length * 5);
    for (const it of items) expect(it.url).toMatch(/^https?:\/\//);
    for (const { path } of SITEMAP_PATHS) {
      expect(PRIVATE_PATHS.some((p) => path.startsWith(p))).toBe(false);
      const dir = join(__dirname, '(main)', path === '/' ? '' : path);
      const billing = join(__dirname, '(billing)', path);
      expect(existsSync(join(dir, 'page.tsx')) || existsSync(join(billing, 'page.tsx')), path).toBe(
        true,
      );
    }
  });
});
