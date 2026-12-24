import { existsSync } from 'node:fs';
import { join } from 'node:path';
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
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ guest_access_web: false }), { status: 200 })));
    const urls = (await sitemap()).map((i) => new URL(i.url).pathname);
    expect(urls).toEqual(expect.arrayContaining(['/terms', '/privacy']));
    for (const p of ['/', '/charts', '/search', '/genres', '/premium']) expect(urls).not.toContain(p);
  });

  it('sitemap: mutlaq URL, shaxsiy sahifa yo\'q, har biri mavjud sahifa', async () => {
    const items = await sitemap();
    expect(items.length).toBe(SITEMAP_PATHS.length);
    for (const it of items) expect(it.url).toMatch(/^https?:\/\//);
    for (const { path } of SITEMAP_PATHS) {
      expect(PRIVATE_PATHS.some((p) => path.startsWith(p))).toBe(false);
      const dir = join(__dirname, '(main)', path === '/' ? '' : path);
      const billing = join(__dirname, '(billing)', path);
      expect(existsSync(join(dir, 'page.tsx')) || existsSync(join(billing, 'page.tsx')), path).toBe(true);
    }
  });
});
