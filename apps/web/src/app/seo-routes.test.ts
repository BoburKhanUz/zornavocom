import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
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

  it('sitemap: mutlaq URL, shaxsiy sahifa yo\'q, har biri mavjud sahifa', () => {
    const items = sitemap();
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
