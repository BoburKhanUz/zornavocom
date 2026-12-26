#!/usr/bin/env node
/**
 * Ekranlarni ochib, suratga oladi va maket xatolarini avtomatik tekshiradi.
 * Bu — brauzerdagi (react-native-web) SIMULYATSIYA: haqiqiy qurilma ham, emulyator ham emas.
 *   node scripts/mobile-qa/capture.js [--full] [--profiles=a,b] [--screens=home,login] [--no-variants] [--jobs=4]
 */
const fs = require('fs'),
  path = require('path');
const { ROOT, OUT, matrix, args, list, writeJson, serve, ensureBundle, launch } = require('./lib');
const { SCREENS } = require('./screens');
const { pageAudit, scrollStep, bottomOverlapAudit } = require('./page-audit');

const SHOTS = path.join(ROOT, 'screenshots/current');
// Suratlar takrorlanadigan bo'lishi uchun soat va tasodif qotiriladi.
const FIXED = Date.parse('2026-06-15T09:00:00Z');
const deterministic = (fixed) => {
  const RD = Date,
    t0 = performance.now();
  const now = () => fixed + Math.floor(performance.now() - t0);
  window.Date = class extends RD {
    constructor(...a) {
      if (a.length) super(...a);
      else super(now());
    }
    static now() {
      return now();
    }
  };
  let s = 42;
  Math.random = () => (s = (s * 16807) % 2147483647) / 2147483647;
};

function jobs() {
  const only = list(args.screens),
    prof = list(args.profiles);
  const pick = SCREENS.filter((s) => !only || only.includes(s.id));
  const profiles = matrix.profiles.filter((p) =>
    prof ? prof.includes(p.id) : args.full || p.core,
  );
  const byId = new Map(matrix.profiles.map((p) => [p.id, p]));
  const out = [];
  const add = (p, s, x = {}) =>
    out.push({
      p,
      s,
      ...x,
      name: [p.id, s.id, x.state, x.variant?.id, x.kb && 'keyboard'].filter(Boolean).join('__'),
    });
  for (const p of profiles) for (const s of pick) add(p, s);
  for (const p of profiles) for (const s of pick) if (s.keyboard) add(p, s, { kb: true });
  if (args.variants !== 'no') {
    for (const v of matrix.variants)
      for (const id of v.profiles)
        if (profiles.includes(byId.get(id)))
          for (const s of pick) add(byId.get(id), s, { variant: v });
    for (const id of matrix.stateProfiles)
      if (profiles.includes(byId.get(id)))
        for (const s of pick)
          if (s.states) for (const state of matrix.states) add(byId.get(id), s, { state });
  }
  return out;
}

async function login(browser, base, persona) {
  const ctx = await browser.newContext({
    viewport: { width: 393, height: 852 },
    locale: 'uz-UZ',
    reducedMotion: 'reduce',
  });
  await ctx.addInitScript((p) => localStorage.setItem('zv-mock-persona', p), persona);
  await ctx.addInitScript(deterministic, FIXED);
  const page = await ctx.newPage();
  const t = (id) => page.locator(`[data-testid="${id}"]`).first();
  await page.goto(`${base}/login`);
  await t('phone-input').fill('901234567');
  await t('get-code').click();
  await t('otp-input').fill('123456');
  await page.waitForURL('**/name', { timeout: 15000 });
  await page.locator('input').first().fill('Dilnoza');
  await page.keyboard.press('Enter');
  await page.waitForURL((u) => !u.pathname.includes('name'));
  // Tahrirlash ekrani uchun pleylist (mock server orqali, interfeysdagi kabi).
  await page.waitForTimeout(800);
  await page.goto(`${base}/library`);
  await page.getByLabel('Yangi pleylist').first().click();
  await page.locator('input').last().fill('Yoʻl uchun eng yaxshi qoʻshiqlar toʻplami 2026');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1200);
  const playlistId = await page.evaluate(
    () => JSON.parse(localStorage.getItem('zornavo.library.v1')).state.playlists[0].id,
  );
  const state = await ctx.storageState();
  await ctx.close();
  return { ...state, playlistId };
}

/** Tarmoq/animatsiya tinchiganini kutadi: DOM 350 ms o'zgarmasa (eng ko'pi `max`). */
const settle = (page, max = 5000) =>
  page.evaluate(
    (max) =>
      new Promise((ok) => {
        let t = setTimeout(ok, 700);
        const end = setTimeout(ok, max);
        new MutationObserver(() => {
          clearTimeout(t);
          t = setTimeout(() => {
            clearTimeout(end);
            ok();
          }, 700);
        }).observe(document.body, { subtree: true, childList: true, characterData: true });
      }),
    max,
  );

async function run(browser, base, sessions, job) {
  const { p, s, state, variant, kb, name } = job;
  const kbH = kb ? p.keyboard : 0;
  // Android/iOS'da klaviatura ochilganda ko'rinadigan maydon kichrayadi; brauzerda oyna balandligi shuncha kamayadi.
  const insets = {
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    ...p.insets,
    ...(kb ? { bottom: 0 } : {}),
  };
  const session = s.guest ? undefined : sessions[s.persona || 'free'];
  if (!s.guest && !session) throw new Error(`Sessiya yo'q: ${s.id}`); // jimgina mehmon bo'lib qolmasin
  const ctx = await browser.newContext({
    viewport: { width: p.width, height: p.height },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
    locale: variant?.locale || 'uz-UZ',
    timezoneId: 'Asia/Tashkent',
    colorScheme: 'dark',
    reducedMotion: 'reduce',
    storageState: session && { cookies: session.cookies, origins: session.origins },
  });
  const issues = [];
  try {
    await ctx.addInitScript(deterministic, FIXED);
    await ctx.addInitScript(
      ([st, fs]) => {
        localStorage.setItem('zv-mock-state', st);
        localStorage.setItem('zv-mock-font-scale', fs);
      },
      [state || 'normal', String(variant?.fontScale || 1)],
    );
    const page = await ctx.newPage();
    page.setDefaultTimeout(12000);
    page.on('pageerror', (e) => issues.push({ t: 'js-error', d: e.message.slice(0, 160) }));
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets });
    const pl = session && session.playlistId;
    await page.goto(base + s.route.replace('__PLAYLIST__', pl || 'yoq'));
    // Sovuq start: splash hali chiqmagan ham bo'lishi mumkin — ilova chizilgani VA splash yopilgani kutiladi.
    await page
      .waitForFunction(
        () =>
          !document.querySelector('[data-testid="animated-splash"]') &&
          document.querySelector('[role=heading],h1,h2,[data-testid="bottom-chrome"],input'),
      )
      .catch(() => issues.push({ t: 'script-fail', d: 'splash yopilmadi' }));
    await settle(page);
    // React Query xatoda 3 marta qayta urinadi (~7 s) — xato ekrani shundan keyin chiqadi.
    if (state === 'error')
      await page
        .getByLabel('Qayta urinish')
        .first()
        .waitFor({ state: 'attached' })
        .catch(() => undefined);
    if (s.act) {
      await s.act(page);
      await settle(page);
    }
    if (kb) {
      const field = page.locator('input:visible,textarea:visible').last();
      await field.focus();
      // Eng uzun kutiladigan qiymat maydonga sig'ishi ham tekshiriladi (input-cut).
      if ((await field.getAttribute('data-testid')) === 'phone-input')
        await field.fill('901234567');
      // Native'da pastki panel klaviatura ortida qoladi (u ekran pastiga mahkamlangan) — brauzerda yashiriladi.
      await page.addStyleTag({ content: '[data-testid="bottom-chrome"]{display:none!important}' });
      await page.setViewportSize({ width: p.width, height: p.height - kbH });
      await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets });
      await settle(page, 2000);
      // Maydonga yetib bo'lishi (aylantirib) tekshiriladi; avtomatik surilish native'da useRevealFocusedInput (jest + Maestro).
      await page.evaluate(() => document.activeElement.scrollIntoView({ block: 'center' }));
      await page.waitForTimeout(150);
      const hidden = await page.evaluate(() => {
        const r = document.activeElement.getBoundingClientRect();
        return document.activeElement === document.body || r.top < 0 || r.bottom > innerHeight
          ? `${Math.round(r.top)}..${Math.round(r.bottom)} / ${innerHeight}`
          : null;
      });
      if (hidden) issues.push({ t: 'keyboard-covers-input', d: hidden });
    }
    // Brauzer `overflow: hidden` konteynerni dasturiy surishi mumkin (native'da bunday emas) — boshlang'ich holatga qaytariladi.
    await page.evaluate(() => {
      for (const el of document.querySelectorAll('div'))
        if (el.scrollLeft && getComputedStyle(el).overflowX === 'hidden') el.scrollLeft = 0;
    });
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: path.join(SHOTS, `${name}.png`),
      animations: 'disabled',
      caret: 'hide',
    });
    issues.push(...(await page.evaluate(pageAudit, { insets })));
    // Ekran ostidagi qism: bosqichma-bosqich aylantirib, har safar qayta tekshiriladi (eng ko'pi 14 bosqich).
    if (!kb && s.id !== 'full-player') {
      const seen = new Set(issues.map((i) => `${i.t}|${i.d}`));
      for (let n = 0; n < 14 && (await page.evaluate(scrollStep)); n++) {
        await page.waitForTimeout(150);
        for (const i of await page.evaluate(pageAudit, { insets, scrolled: true })) {
          const key = `${i.t}|${i.d}`;
          if (!seen.has(key)) issues.push(i);
          seen.add(key);
        }
      }
    }
    if (!kb && !s.sheet && s.id !== 'full-player')
      issues.push(...(await page.evaluate(bottomOverlapAudit)));
    if (state === 'error' && !(await page.getByLabel('Qayta urinish').count()))
      issues.push({ t: 'no-retry', d: 'xato holatida "Qayta urinish" yo\'q' });
    const blank = await page.evaluate(
      () =>
        document.body.innerText.trim().length < 3 &&
        !document.querySelector('[aria-busy],[role=progressbar]'),
    );
    if (blank && state !== 'loading') issues.push({ t: 'blank', d: "ekran bo'sh" });
  } catch (e) {
    issues.push({ t: 'script-fail', d: e.message.split('\n')[0].slice(0, 200) });
  }
  await ctx.close();
  return {
    name,
    profile: p.id,
    screen: s.id,
    state: state || null,
    variant: variant?.id || null,
    keyboard: Boolean(kb),
    issues,
  };
}

async function main() {
  const root = ensureBundle(args.rebuild);
  fs.mkdirSync(SHOTS, { recursive: true });
  const queue = jobs();
  if (!args.screens && !args.profiles)
    for (const f of fs.readdirSync(SHOTS)) if (f.endsWith('.png')) fs.rmSync(path.join(SHOTS, f));
  const { server, base } = await serve(root);
  const browser = await launch();
  const started = Date.now(),
    results = [];
  try {
    const personas = [
      ...new Set(queue.filter((j) => !j.s.guest).map((j) => j.s.persona || 'free')),
    ];
    const sessions = Object.fromEntries(
      await Promise.all(personas.map(async (p) => [p, await login(browser, base, p)])),
    );
    const todo = [...queue];
    await Promise.all(
      Array.from({ length: Number(args.jobs) || 10 }, async () => {
        for (let j = todo.shift(); j; j = todo.shift()) {
          let r = await run(browser, base, sessions, j);
          // Skript xatosi (kutish vaqti) — bir marta qayta; maket xatolari qayta sinalmaydi.
          if (r.issues.some((i) => i.t === 'script-fail'))
            r = { ...(await run(browser, base, sessions, j)), retried: true };
          results.push(r);
          if (results.length % 50 === 0)
            console.log(
              `  ${results.length}/${queue.length} (${Math.round((Date.now() - started) / 1000)} s)`,
            );
        }
      }),
    );
  } finally {
    await browser.close();
    server.close();
  }
  results.sort((a, b) => a.name.localeCompare(b.name));
  const { classify } = require('./classify');
  for (const r of results) r.issues = r.issues.map(classify(r));
  const errors = results.flatMap((r) =>
    r.issues.filter((i) => i.level === 'error').map((i) => `${r.name}: ${i.t} — ${i.d}`),
  );
  writeJson(path.join(OUT, 'capture.json'), {
    kind: 'browser-simulation',
    at: new Date().toISOString(),
    shots: results.length,
    errors: errors.length,
    results,
  });
  const counts = {};
  for (const r of results)
    for (const i of r.issues) {
      const k = `${i.level}:${i.t}`;
      counts[k] = (counts[k] || 0) + 1;
    }
  console.log(
    `Suratlar: ${results.length} (${Math.round((Date.now() - started) / 1000)} s). Topilmalar:`,
    counts,
  );
  for (const e of errors.slice(0, 60)) console.log('  ✗', e);
  process.exitCode = errors.length ? 1 : 0;
}
main().catch((e) => {
  console.error(e);
  process.exit(2);
});
