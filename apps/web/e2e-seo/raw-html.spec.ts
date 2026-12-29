import { expect, test } from '@playwright/test';

/** Robot ko'radigan xom HTML (JavaScript'siz): sarlavha, H1, havolalar, JSON-LD va indekslash qoidalari. */
const TRACK = '/track/c0000000-0000-4000-8000-000000000001';
const BOT = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';
test.use({ userAgent: BOT });

const h1s = (html: string) =>
  [...html.matchAll(/<h1[^>]*>(.*?)<\/h1>/gs)].map((m) => m[1]!.replace(/<[^>]+>/g, ''));
const head = (html: string) => html.slice(0, html.indexOf('</head>'));

test('trek: kontent, tavsif, OG va JSON-LD serverdan tayyor keladi', async ({ request }) => {
  const html = await (await request.get(TRACK)).text();
  expect(h1s(html)).toEqual(['Ona']);
  expect(head(html)).toMatch(/<meta name="description" content="Ona — Konsta[^"]+"/);
  expect(head(html)).toContain('property="og:type" content="music.song"');
  expect(head(html)).toContain('name="twitter:card"');
  expect(html).toContain('href="/artist/');
  const json = /<script type="application\/ld\+json">(.*?)<\/script>/s.exec(html)![1]!;
  const types = (JSON.parse(json)['@graph'] as Array<{ '@type': string }>).map((n) => n['@type']);
  expect(types).toEqual(['MusicRecording', 'BreadcrumbList']);
});

test('bosh sahifa va chart: bitta H1 va trek havolalari', async ({ request }) => {
  for (const path of ['/', '/charts', '/genres']) {
    const html = await (await request.get(path)).text();
    expect(h1s(html), path).toHaveLength(1);
  }
  const charts = await (await request.get('/charts')).text();
  expect(new Set(charts.match(/href="\/track\/[^"]+/g)).size).toBeGreaterThan(5);
});

test("yo'q trek va qidiruv indekslanmaydi, trek va chart indekslanadi", async ({ request }) => {
  const noindex = async (p: string) =>
    /<meta name="robots" content="[^"]*noindex/.test(await (await request.get(p)).text());
  expect(await noindex('/track/00000000-0000-4000-8000-000000000999')).toBe(true);
  expect(await noindex('/search')).toBe(true);
  expect(await noindex(TRACK)).toBe(false);
  expect(await noindex('/charts')).toBe(false);
  expect((await request.get('/bunday-sahifa-yoq')).status()).toBe(404);
});

test('sitemap indeksi statik faylga olib boradi', async ({ request, baseURL }) => {
  const index = await (await request.get('/sitemap.xml')).text();
  expect(index).toContain(`<loc>${baseURL}/sitemaps/pages.xml</loc>`);
  const pages = await request.get('/sitemaps/pages.xml');
  expect(pages.headers()['content-type']).toContain('xml');
  expect(await pages.text()).toContain(`<loc>${baseURL}/charts</loc>`);
});

test("sahifa almashganda brauzer xatosi (gidratsiya farqi) yo'q", async ({ browser, baseURL }) => {
  const page = await (await browser.newContext()).newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' && /hydrat|did not match/i.test(m.text())) errors.push(m.text());
  });
  await page.goto(`${baseURL}/`);
  await expect(page.locator('#main h1')).toHaveCount(1);
  await page.goto(`${baseURL}${TRACK}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Ona' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('sessiya tiklanayotganda bosilsa kirgan odamga kirish oynasi chiqmaydi, mehmonga chiqadi', async ({
  browser,
  baseURL,
}) => {
  const page = await (await browser.newContext({ locale: 'uz-UZ' })).newPage();
  const play = async () => {
    await page.goto(`${baseURL}/album/b0000000-0000-4000-8000-000000000001`);
    await page.locator('main [role="listitem"]').first().dblclick();
  };
  await play();
  await expect(page.getByRole('dialog')).toBeVisible();

  await page.goto(`${baseURL}/login`);
  await page.getByPlaceholder(/90 123 45 67/).fill('901234567');
  await page.getByRole('button', { name: 'Kod olish' }).click();
  await page.locator('input[autocomplete="one-time-code"]').first().fill('123456');
  await expect(page).not.toHaveURL(/\/login/);
  await play();
  await page.waitForTimeout(1500);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
