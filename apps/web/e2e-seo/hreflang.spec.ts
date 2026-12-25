import { expect, test } from '@playwright/test';

/**
 * hreflang (docs/DECISIONS.md, 2026-12-25): har til `?lang=` manzili bilan indekslanadi, parametrsiz manzil —
 * x-default. Robot (cookie'siz) ko'radigan HTML'da ham, brauzer DOM'ida ham `<head>` da 5 ta alternate havola.
 */
const LOCALES = [
  { code: 'uz', lang: 'uz-Latn' },
  { code: 'uz-Cyrl', lang: 'uz-Cyrl' },
  { code: 'ru', lang: 'ru' },
  { code: 'en', lang: 'en' },
] as const;
const HREFLANGS = ['en', 'ru', 'uz', 'uz-Cyrl', 'x-default'];
const TRACK = '/track/c0000000-0000-4000-8000-000000000001';
const PAGES = ['/', TRACK, '/terms', '/premium'];

/** HTML `<head>` dagi hreflang havolalari (React atributni `hrefLang` deb yozadi — registrsiz). */
function headAlternates(html: string): Array<{ hreflang: string; href: string }> {
  const head = html.slice(0, html.search(/<\/head>/i));
  return [...head.matchAll(/<link\b[^>]*>/gi)]
    .map((m) => m[0])
    .filter((tag) => /rel="alternate"/i.test(tag) && /hreflang=/i.test(tag))
    .map((tag) => ({
      hreflang: /hreflang="([^"]+)"/i.exec(tag)![1]!,
      href: /href="([^"]+)"/i.exec(tag)![1]!.replace(/&amp;/g, '&'),
    }));
}

for (const path of PAGES) {
  test(`robot HTML: ${path} — 5 hreflang, canonical va <html lang> har tilda`, async ({
    request,
    baseURL,
  }) => {
    for (const { code, lang } of LOCALES) {
      const url = `${path}${path.includes('?') ? '&' : '?'}lang=${code}`;
      const res = await request.get(url, {
        headers: {
          'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
        },
      });
      expect(res.status(), url).toBe(200);
      const html = await res.text();
      expect(/<html[^>]*\blang="([^"]+)"/i.exec(html)?.[1], url).toBe(lang);
      const links = headAlternates(html);
      expect(links.map((l) => l.hreflang).sort(), url).toEqual(HREFLANGS);
      const base = `${baseURL}${path === '/' ? '' : path}`;
      expect(links.find((l) => l.hreflang === 'x-default')?.href.replace(/\/$/, '')).toBe(
        base.replace(/\/$/, ''),
      );
      expect(links.find((l) => l.hreflang === code)?.href).toMatch(new RegExp(`[?&]lang=${code}$`));
      expect(html.match(/<link\b[^>]*rel="canonical"/gi), `${url}: bitta canonical`).toHaveLength(
        1,
      );
      const canonical = /<link\b[^>]*rel="canonical"[^>]*href="([^"]+)"/i.exec(html)?.[1];
      expect(canonical, url).toMatch(new RegExp(`[?&]lang=${code}$`));
    }
  });
}

test('brauzer: <html lang> va <head> dagi 5 hreflang har tilda; parametrsiz manzil cookie tilini saqlaydi', async ({
  page,
}) => {
  for (const { code, lang } of LOCALES) {
    await page.goto(`${TRACK}?lang=${code}`);
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    await expect(page.locator('head link[rel="alternate"][hreflang]')).toHaveCount(5);
  }
  // `?lang=` cookie'ga yozildi — keyingi parametrsiz sahifa ham oxirgi tanlangan tilda.
  await page.goto('/terms');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
});

test("shaxsiy sahifada hreflang yo'q", async ({ request }) => {
  const html = await (await request.get('/settings?lang=ru')).text();
  expect(headAlternates(html)).toEqual([]);
});
