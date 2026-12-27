import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import messages from '../src/messages/uz-Latn.json';

const API_LOG = process.env.E2E_API_LOG ?? '';
const API_URL = (process.env.E2E_API_URL ?? 'http://localhost:4000').replace(/\/$/, '');
const a = messages.auth;

/** Dev mailer (`MAIL_TRANSPORT=console`) logidan oxirgi havolani o'qiydi. */
async function mailLink(email: string, template: string): Promise<string> {
  const re = new RegExp(
    `\\[dev-mail\\] to=${email.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')} template=${template} link=(\\S+)`,
    'g',
  );
  for (let i = 0; i < 40; i++) {
    const found = [...readFileSync(API_LOG, 'utf8').matchAll(re)].pop();
    if (found?.[1]) return found[1];
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`dev-mail havolasi topilmadi: ${email} ${template}`);
}

async function openEmailTab(page: Page) {
  await page.getByRole('tab', { name: a.emailTab }).click();
}

test('roʻyxatdan oʻtish → email tasdiqlash → kirish → bosh sahifa → tinglash → layk → kutubxona', async ({
  page,
}) => {
  test.skip(!API_LOG, 'E2E_API_LOG berilmagan (API logi kerak)');
  if (process.env.E2E_DEBUG) {
    page.on('console', (m) => console.log('[console]', m.type(), m.text()));
    page.on(
      'request',
      (r) => r.url().includes(':4048') && console.log('[req]', r.method(), r.url()),
    );
  }
  const email = `e2e+${Date.now()}@zornavo.test`;
  const password = 'Parol-e2e-12345';

  await test.step('roʻyxatdan oʻtish (202, avtomatik kirish yoʻq)', async () => {
    await page.goto('/login?mode=register');
    await openEmailTab(page);
    await page.getByRole('textbox', { name: a.displayName }).fill('E2E Tinglovchi');
    await page.getByRole('textbox', { name: a.email, exact: true }).fill(email);
    await page.getByLabel(a.password, { exact: true }).fill(password);
    await page.getByRole('button', { name: a.register, exact: true }).click();
    await expect(page.getByText(a.checkEmailTitle)).toBeVisible();
  });

  await test.step('tasdiqlanmagan email bilan kirish rad etiladi', async () => {
    const res = await page.request.post(`${API_URL}/auth/email/login`, {
      data: { email, password },
      headers: { 'X-Auth-Transport': 'bearer' },
    });
    expect(res.status()).toBe(403);
    expect((await res.json()).code).toBe('EMAIL_NOT_VERIFIED');
  });

  await test.step('dev-mail havolasi orqali tasdiqlash', async () => {
    const link = new URL(await mailLink(email, 'email_verify'));
    await page.goto(`${link.pathname}${link.search}`);
    await expect(page.getByText(a.action.verifiedTitle)).toBeVisible();
    // Token URL'dan olib tashlanadi (Referer/tarixga tushmasin).
    expect(page.url()).not.toContain('token=');
  });

  await test.step('kirish', async () => {
    await page.goto('/login');
    await openEmailTab(page);
    await page.getByRole('textbox', { name: a.email, exact: true }).fill(email);
    await page.getByLabel(a.password, { exact: true }).fill(password);
    await page.getByRole('button', { name: a.login, exact: true }).click();
    await page.waitForURL((u) => !u.pathname.startsWith('/login'));
  });

  let trackHref = '';
  await test.step('bosh sahifa haqiqiy (seed) maʼlumot bilan', async () => {
    const home = page.waitForResponse((r) => new URL(r.url()).pathname === '/home');
    await page.goto('/');
    expect((await home).status()).toBe(200);
    const link = page.locator('a[href^="/track/"]').first();
    await expect(link).toBeVisible();
    trackHref = (await link.getAttribute('href')) ?? '';
    expect(trackHref).toMatch(/^\/track\//);
  });

  let title = '';
  await test.step('seed trekni tinglash (stream)', async () => {
    await page.goto(trackHref);
    const stream = page.waitForResponse(
      (r) => /\/tracks\/[^/]+\/stream/.test(new URL(r.url()).pathname),
      { timeout: 20_000 },
    );
    title = (await page.getByRole('heading', { level: 1 }).first().textContent())?.trim() ?? '';
    await page
      .getByRole('button', { name: messages.a11y.playTrack.replace('{title}', title), exact: true })
      .click();
    const res = await stream;
    if (res.status() !== 200 && !process.env.E2E_REQUIRE_AUDIO) {
      // Seed'da audio fayllar yo'q bo'lsa API AUDIO_NOT_READY qaytaradi — bu holat izohda qayd etiladi.
      const body = (await res.json().catch(() => ({}))) as { code?: string };
      test
        .info()
        .annotations.push({ type: 'stream', description: `${res.status()} ${body.code ?? ''}` });
      expect(['AUDIO_NOT_READY']).toContain(body.code);
    } else {
      expect(res.status()).toBe(200);
    }
  });

  await test.step('layk', async () => {
    const like = page.waitForResponse(
      (r) => r.request().method() === 'PUT' && /\/me\/likes\/tracks\//.test(r.url()),
    );
    await page.getByRole('button', { name: messages.menu.like }).first().click();
    expect((await like).ok()).toBe(true);
  });

  await test.step('kutubxonada (Sevimlilar) koʻrinadi', async () => {
    await page.goto('/library/liked');
    await expect(page.getByText(title, { exact: false }).first()).toBeVisible();
  });
});
