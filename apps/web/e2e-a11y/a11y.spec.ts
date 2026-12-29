import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/**
 * Asosiy sahifalar: konsolda React/DOM xatolari yo'q ("<button> cannot be a descendant of <button>", hydration,
 * key ogohlantirishlari) va axe serious/critical buzilishlari yo'q. `A11Y_SHOTS` — skrinshot papkasi (ixtiyoriy).
 */

/** Tashqi resurslar (mock rejimda rasm/audio CDN'lari yo'q) va dev-server shovqini — a11y bilan bog'liq emas. */
const IGNORED_CONSOLE = [
  /Failed to load resource/i,
  /Download the React DevTools/i,
  /\[HMR\]|\[Fast Refresh\]/i,
  /\[mock\]/i,
  /net::ERR_/i,
  // GPU'siz mashinada dasturiy WebGL xabari — saytga aloqasi yo'q.
  /GL Driver Message .*GPU stall/,
];

function watchConsole(page: Page, out: string[]) {
  page.on('console', (m) => {
    if (m.type() !== 'error' && m.type() !== 'warning') return;
    const text = m.text();
    if (IGNORED_CONSOLE.some((r) => r.test(text))) return;
    out.push(`${m.type()}: ${text.slice(0, 400)}`);
  });
  page.on('pageerror', (e) => out.push(`pageerror: ${e.message.slice(0, 400)}`));
}

/** Interaktiv element ichida interaktiv element (button>button, a>button, …) — DOM bo'yicha (klient renderida ham). */
async function nestedInteractive(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const sel = 'button, a[href], [role="button"], input, select, textarea';
    const out: string[] = [];
    for (const el of Array.from(document.querySelectorAll(sel))) {
      const parent = el.parentElement?.closest('button, a[href], [role="button"]');
      if (parent)
        out.push(
          `${parent.tagName.toLowerCase()}>${el.tagName.toLowerCase()}: ${parent.outerHTML.replace(/\s+/g, ' ').slice(0, 160)}`,
        );
    }
    return [...new Set(out)].slice(0, 5);
  });
}

async function audit(page: Page, name: string): Promise<string[]> {
  await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined);
  const nested = (await nestedInteractive(page)).map((n) => `${name}: [nested-interactive] ${n}`);
  const res = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const bad = res.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  if (process.env.A11Y_SHOTS)
    await page.screenshot({ path: `${process.env.A11Y_SHOTS}/web-a11y-${name}.png` });
  return nested.concat(
    bad.map(
      (v) =>
        `${name}: [${v.impact}] ${v.id} (${v.nodes.length}) — ${v.nodes
          .slice(0, 4)
          .map((n) => `${n.target.join(' ')} ${n.html.replace(/\s+/g, ' ').slice(0, 160)}`)
          .join(' | ')}`,
    ),
  );
}

async function login(page: Page) {
  await page.goto('/login');
  await page.getByPlaceholder(/90 123 45 67/).fill('901234567');
  await page
    .getByRole('button', { name: /kod|Kod/ })
    .first()
    .click();
  await page.locator('input[autocomplete="one-time-code"]').first().fill('123456');
  await expect(page).not.toHaveURL(/\/login/, { timeout: 60_000 });
}

/** Bosh sahifadan birinchi havola (mock id'larni qattiq yozmaslik uchun). */
async function firstHref(page: Page, prefix: string): Promise<string | null> {
  const href = await page
    .locator(`a[href^="${prefix}"]`)
    .first()
    .getAttribute('href')
    .catch(() => null);
  return href;
}

/** Sahifani ochib tekshiradi (soft: bitta sahifadagi xato qolganlarini to'xtatmaydi). */
async function check(
  page: Page,
  log: string[],
  name: string,
  path: string | null,
  before?: () => Promise<void>,
) {
  if (!path) {
    console.log(`--- ${name}: havola topilmadi, o'tkazildi`);
    return;
  }
  await test.step(name, async () => {
    log.length = 0;
    await page.goto(path);
    await expect(page.locator('body')).toBeVisible();
    await before?.();
    const axe = await audit(page, name);
    const cons = [...new Set(log)];
    if (cons.length || axe.length) console.log(`--- ${name}\n${[...cons, ...axe].join('\n')}`);
    expect.soft(cons, `${name}: konsol`).toEqual([]);
    expect.soft(axe, `${name}: axe`).toEqual([]);
  });
}

test("asosiy sahifalar: konsol toza, axe serious/critical yo'q", async ({ browser }) => {
  test.setTimeout(900_000);
  const ctx = await browser.newContext({
    locale: 'uz-UZ',
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
  });
  const page = await ctx.newPage();
  const log: string[] = [];
  watchConsole(page, log);
  const links: Record<string, string | null> = {};

  await check(page, log, 'home-guest', '/');
  await check(page, log, 'login', '/login');
  await login(page);
  await check(page, log, 'home', '/', async () => {
    await expect(page.locator('main')).toBeVisible();
    links.album = await firstHref(page, '/album/');
    links.artist = await firstHref(page, '/artist/');
    links.playlist = await firstHref(page, '/playlist/');
    links.track = await firstHref(page, '/track/');
    links.video = await firstHref(page, '/video/');
  });
  for (const [name, path] of [
    ['search', '/search'],
    ['search-q', '/search?q=a'],
    ['charts', '/charts'],
    ['genres', '/genres'],
    ['library', '/library'],
    ['notifications', '/notifications'],
    ['settings', '/settings'],
    ['premium', '/premium'],
    ['account', '/account'],
    ['support', '/support'],
    ['settings-profile', '/settings/profile'],
    ['settings-playback', '/settings/playback'],
    ['settings-security', '/settings/security'],
    ['settings-privacy', '/settings/privacy'],
    ['settings-notifications', '/settings/notifications'],
  ] as const) {
    await check(page, log, name, path);
  }
  for (const name of ['album', 'artist', 'playlist', 'track', 'video'] as const)
    await check(page, log, name, links[name] ?? null);
  await check(page, log, 'album-playing', links.album ?? null, async () => {
    await page
      .locator('main [role="listitem"]')
      .first()
      .dblclick()
      .catch(() => undefined);
    await page.waitForTimeout(1500);
  });
  // Ochiladigan qatlamlar: trek konteks menyusi, qidiruv palitrasi, navbat paneli, to'liq ekran pleyer.
  await check(page, log, 'context-menu', links.album ?? null, async () => {
    await page.locator('main [role="listitem"]').first().click({ button: 'right' });
    await expect(page.getByRole('menu').first()).toBeVisible();
  });
  await check(page, log, 'search-palette', '/', async () => {
    // Kontent serverdan tayyor keladi: `load` hodisasi gidratsiyadan oldin kelishi mumkin, tugma tinglovchisi hali yo'q.
    await expect(async () => {
      await page.keyboard.press('Control+K');
      await expect(page.getByRole('dialog').first()).toBeVisible({ timeout: 1500 });
    }).toPass({ timeout: 10_000 });
    await page.keyboard.type('a');
    await page.waitForTimeout(1000);
  });
  await check(page, log, 'queue', links.album ?? null, async () => {
    await page.locator('main [role="listitem"]').first().dblclick();
    await page
      .getByRole('button', { name: /Navbat/i })
      .first()
      .click();
    await page.waitForTimeout(800);
  });
  await check(page, log, 'full-player', links.album ?? null, async () => {
    await page.locator('main [role="listitem"]').first().dblclick();
    await page
      .getByRole('button', { name: /To['ʻ]liq ekran|Pleyerni ochish|Kengaytirish/i })
      .first()
      .click()
      .catch(() => undefined);
    await page.waitForTimeout(800);
  });
  await ctx.close();

  // Mobil kenglik (390): boshqa joylashuv (pastki navigatsiya, mini pleyer).
  const m = await browser.newContext({
    locale: 'uz-UZ',
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    hasTouch: true,
    isMobile: true,
  });
  const mp = await m.newPage();
  const mlog: string[] = [];
  watchConsole(mp, mlog);
  await login(mp);
  await check(mp, mlog, 'm-home', '/');
  await check(mp, mlog, 'm-search', '/search');
  await check(mp, mlog, 'm-library', '/library');
  await check(mp, mlog, 'm-album', links.album ?? null, async () => {
    await mp.locator('main [role="listitem"]').first().tap();
    await mp.waitForTimeout(1500);
  });
  await check(mp, mlog, 'm-artist', links.artist ?? null);
  await m.close();
});
