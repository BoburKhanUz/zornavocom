import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from '@playwright/test';
import { login, newPage } from './helpers';

/** Vizual tekshiruv uchun skrinshotlar (1440 va 390). Faqat STUDIO_E2E_SHOTS berilganda ishlaydi. */
const OUT = process.env.STUDIO_E2E_SHOTS;
test.skip(!OUT, 'STUDIO_E2E_SHOTS berilmagan');

const ARTIST_PAGES = [
  '/',
  '/releases',
  '/releases/new',
  '/profile',
  '/revenue',
  '/contracts',
  '/invitations',
  '/comments',
  '/settings',
];
const LABEL_PAGES = ['/', '/roster', '/team', '/releases', '/revenue'];

for (const width of [1440, 390]) {
  test(`skrinshotlar ${width}`, async ({ browser }) => {
    test.setTimeout(300_000);
    mkdirSync(OUT!, { recursive: true });
    const name = (mode: string, p: string) =>
      join(OUT!, `${mode}-${p === '/' ? 'home' : p.slice(1).replace(/\//g, '-')}-${width}.png`);
    const a = await newPage(browser, width, width > 600 ? 900 : 844);
    await a.goto('/login?mode=artist');
    await a.screenshot({ path: name('artist', '/login'), fullPage: true });
    await login(a, '901110001', 'artist');
    for (const p of ARTIST_PAGES) {
      await a.goto(p);
      await a.waitForLoadState('networkidle');
      await a.waitForTimeout(400);
      await a.screenshot({ path: name('artist', p), fullPage: true });
    }
    await a.context().close();
    const l = await newPage(browser, width, width > 600 ? 900 : 844);
    await login(l, '901110002', 'label');
    for (const p of LABEL_PAGES) {
      await l.goto(p);
      await l.waitForLoadState('networkidle');
      await l.waitForTimeout(400);
      await l.screenshot({ path: name('label', p), fullPage: true });
    }
    await l.context().close();
  });
}
