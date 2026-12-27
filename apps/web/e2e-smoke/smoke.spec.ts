/**
 * Ilovalararo smoke: tinglovchi (web) → artist (studio) → admin (TOTP, moderatsiya) → tinglovchiga bildirishnoma.
 * Bitta ketma-ket to'plam (holat oldingi qadamlarga bog'liq). Serverlar: playwright.smoke.config.ts, docs/E2E.md.
 */
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import messages from '../src/messages/uz-Latn.json';

interface SmokeState {
  apiUrl: string;
  ctlUrl: string;
  admin: { email: string; password: string; secret: string };
  artist: { email: string; password: string; artistId: string; name: string };
  track: { id: string; title: string };
  pending: { albumId: string; albumTitle: string; itemId: string };
}
const state = (): SmokeState =>
  JSON.parse(readFileSync(process.env.SMOKE_STATE!, 'utf8')) as SmokeState;
const WEB = process.env.SMOKE_WEB_URL!;
const STUDIO = process.env.SMOKE_STUDIO_URL!;
const ADMIN = process.env.SMOKE_ADMIN_URL!;
const a = messages.auth;
const COOKIE = { 'X-Auth-Transport': 'cookie' };

/** RFC 6238 TOTP (SHA-1, 6 raqam, 30 s). */
function totp(secretB32: string, at = Date.now()): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const ch of secretB32.replace(/=+$/, '').toUpperCase())
    bits += alphabet.indexOf(ch).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const h = createHmac('sha1', key).update(counter).digest();
  const o = h[h.length - 1]! & 0xf;
  const n = ((h[o]! & 0x7f) << 24) | (h[o + 1]! << 16) | (h[o + 2]! << 8) | h[o + 3]!;
  return String(n % 1_000_000).padStart(6, '0');
}

async function newContext(
  browser: Browser,
  locale: string,
  cookieLocale?: string,
): Promise<BrowserContext> {
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    locale,
  });
  if (cookieLocale)
    await ctx.addCookies([
      { name: 'zn_locale', value: cookieLocale, domain: 'localhost', path: '/' },
    ]);
  return ctx;
}

async function mailLink(email: string, template: string): Promise<string> {
  const s = state();
  for (let i = 0; i < 40; i++) {
    const r = await fetch(`${s.ctlUrl}/mail?to=${encodeURIComponent(email)}&template=${template}`);
    if (r.ok) {
      const { link } = (await r.json()) as { link: string | null };
      if (link) return link;
    }
    await new Promise((res) => setTimeout(res, 250));
  }
  throw new Error(`xat topilmadi: ${email} ${template}`);
}

test.describe.serial('cross-app smoke', () => {
  let listener: Page;
  const email = `smoke+${Date.now()}@zornavo.test`;
  const password = 'Parol-smoke-12345';

  test.beforeAll(async ({ browser }) => {
    listener = await (await newContext(browser, 'uz-UZ')).newPage();
  });

  test("tinglovchi: ro'yxatdan o'tish → tasdiqlash → tinglash → layk → obuna → inbox", async () => {
    const s = state();
    const page = listener;

    await test.step("ro'yxatdan o'tish", async () => {
      await page.goto(`${WEB}/login?mode=register`);
      await page.getByRole('tab', { name: a.emailTab }).click();
      await page.getByRole('textbox', { name: a.displayName }).fill('Smoke Tinglovchi');
      await page.getByRole('textbox', { name: a.email, exact: true }).fill(email);
      await page.getByLabel(a.password, { exact: true }).fill(password);
      await page.getByRole('button', { name: a.register, exact: true }).click();
      await expect(page.getByText(a.checkEmailTitle)).toBeVisible();
    });

    await test.step('email havolasi bilan tasdiqlash', async () => {
      const link = new URL(await mailLink(email, 'email_verify'));
      await page.goto(`${WEB}${link.pathname}${link.search}${link.hash}`);
      await expect(page.getByText(a.action.verifiedTitle)).toBeVisible();
    });

    await test.step('kirish', async () => {
      await page.goto(`${WEB}/login`);
      await page.getByRole('tab', { name: a.emailTab }).click();
      await page.getByRole('textbox', { name: a.email, exact: true }).fill(email);
      await page.getByLabel(a.password, { exact: true }).fill(password);
      await page.getByRole('button', { name: a.login, exact: true }).click();
      await page.waitForURL((u) => !u.pathname.startsWith('/login'));
    });

    await test.step('trekni tinglash (stream 200)', async () => {
      await page.goto(`${WEB}/track/${s.track.id}`);
      const stream = page.waitForResponse(
        (r) => new URL(r.url()).pathname === `/tracks/${s.track.id}/stream`,
      );
      await page
        .getByRole('button', {
          name: messages.a11y.playTrack.replace('{title}', s.track.title),
          exact: true,
        })
        .click();
      const res = await stream;
      expect(res.status()).toBe(200);
      expect(((await res.json()) as { url: string }).url).toMatch(/sig=/);
    });

    await test.step('layk', async () => {
      const like = page.waitForResponse(
        (r) => r.request().method() === 'PUT' && r.url().includes(`/me/likes/tracks/${s.track.id}`),
      );
      await page.getByRole('button', { name: messages.menu.like }).first().click();
      expect((await like).ok()).toBe(true);
    });

    await test.step('artistga obuna', async () => {
      await page.goto(`${WEB}/artist/${s.artist.artistId}`);
      const follow = page.waitForResponse(
        (r) =>
          r.request().method() !== 'GET' &&
          r.url().includes(`/me/following/artists/${s.artist.artistId}`),
      );
      await page.getByRole('button', { name: messages.artist.follow, exact: true }).first().click();
      expect((await follow).ok()).toBe(true);
    });

    await test.step("inbox ochiladi (hozircha bo'sh)", async () => {
      await page.getByTestId('notification-bell').click();
      await page.waitForURL(/\/notifications$/);
      await expect(page.getByRole('heading', { name: messages.inbox.title })).toBeVisible();
      await expect(page.getByText(messages.inbox.empty)).toBeVisible();
    });
  });

  test('artist (studio): kirish → reliz qoralamasi', async ({ browser }) => {
    const s = state();
    const ctx = await newContext(browser, 'en-US', 'en');
    const page = await ctx.newPage();
    await page.goto(`${STUDIO}/login?mode=artist`);
    await page.getByRole('tab').nth(1).click();
    const form = page.getByRole('tabpanel');
    await form.locator('input[type="email"]').fill(s.artist.email);
    await form.locator('input[type="password"]').fill(s.artist.password);
    await form.locator('button[type="submit"]').click();
    await expect(page).not.toHaveURL(/\/login/, { timeout: 30_000 });

    await page.goto(`${STUDIO}/releases/new`);
    await page
      .getByRole('heading', { name: 'New release' })
      .or(page.getByText('Release type'))
      .first()
      .waitFor();
    await page
      .getByRole('button', { name: /^Single/ })
      .or(page.getByRole('radio', { name: /^Single/ }))
      .first()
      .click();
    await page.getByRole('button', { name: 'Continue' }).first().click();
    const created = page.waitForResponse(
      (r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/studio/releases',
    );
    await page.getByLabel('Release title').fill('Smoke qoralama');
    await page.getByRole('combobox').nth(0).click();
    await page.getByRole('option', { name: 'Pop' }).click();
    await page.getByRole('button', { name: 'Continue' }).first().click();
    const res = await created;
    expect(res.status()).toBe(201);
    const draft = (await res.json()) as { id: string; status: string; title: string };
    expect(draft).toMatchObject({ title: 'Smoke qoralama', status: 'draft' });

    await page.goto(`${STUDIO}/releases`);
    await expect(page.getByText('Smoke qoralama').first()).toBeVisible();
    await ctx.close();
  });

  test('admin: TOTP bilan kirish → moderatsiyada tasdiqlash → tinglovchiga bildirishnoma', async ({
    browser,
  }) => {
    const s = state();
    const ctx = await newContext(browser, 'uz-UZ');
    const page = await ctx.newPage();

    await test.step('email + parol → TOTP', async () => {
      await page.goto(`${ADMIN}/login`);
      await page.locator('input[type="email"]').fill(s.admin.email);
      await page.locator('input[type="password"]').fill(s.admin.password);
      await page.locator('button[type="submit"]').click();
      const otp = page.locator('input[autocomplete="one-time-code"]');
      await expect(otp).toBeVisible();
      await otp.fill(totp(s.admin.secret));
      await page.waitForURL((u) => !u.pathname.startsWith('/login'));
    });

    await test.step('moderatsiya: relizni tasdiqlash', async () => {
      await page.goto(`${ADMIN}/moderation`);
      await expect(page.getByText(s.pending.albumTitle).first()).toBeVisible();
      await page.getByText(s.pending.albumTitle).first().click();
      await page
        .getByRole('button', { name: /^Tasdiqlash/ })
        .first()
        .click();
      await expect(page.getByText('Tasdiqlandi').first()).toBeVisible();
      // 5 s "qaytarish" oynasidan keyin API'ga ketadi.
      await expect
        .poll(
          async () => {
            const r = await page.request.get(
              `${s.apiUrl}/admin/moderation/items/${s.pending.itemId}`,
              { headers: COOKIE },
            );
            return r.ok() ? ((await r.json()) as { status: string }).status : `http-${r.status()}`;
          },
          { timeout: 30_000, intervals: [1000] },
        )
        .toBe('approved');
    });
    await ctx.close();

    await test.step("tinglovchi: qo'ng'iroqchada belgi, inboxda yangi reliz, bosilganda albom sahifasi", async () => {
      const page2 = listener;
      // Worker: moderation.decided / release.published → release-fanout → inbox.
      await expect
        .poll(
          async () => {
            const r = await page2.request.get(`${s.apiUrl}/me/notifications/unread-count`, {
              headers: COOKIE,
            });
            return r.ok() ? ((await r.json()) as { unread: number }).unread : -1;
          },
          { timeout: 60_000, intervals: [1000] },
        )
        .toBeGreaterThan(0);
      await page2.goto(`${WEB}/notifications`);
      await expect(page2.getByTestId('notification-badge')).toBeVisible();
      const item = page2
        .getByTestId('notification-item')
        .filter({ hasText: s.pending.albumTitle })
        .first();
      await expect(item).toBeVisible();
      await expect(item).toContainText(s.artist.name);
      await item.click();
      await page2.waitForURL(new RegExp(`/album/${s.pending.albumId}$`));
    });

    await test.step('artist ham moderatsiya natijasi haqida bildirishnoma oladi', async () => {
      const r = await fetch(`${s.apiUrl}/auth/email/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Auth-Transport': 'bearer' },
        body: JSON.stringify({ email: s.artist.email, password: s.artist.password }),
      });
      const { tokens } = (await r.json()) as { tokens: { accessToken: string } };
      await expect
        .poll(
          async () => {
            const n = await fetch(`${s.apiUrl}/me/notifications`, {
              headers: { Authorization: `Bearer ${tokens.accessToken}` },
            });
            const body = (await n.json()) as { items: { type: string }[] };
            return body.items.map((x) => x.type);
          },
          { timeout: 30_000, intervals: [1000] },
        )
        .toContain('moderation_result');
    });
  });
});
