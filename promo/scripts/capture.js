#!/usr/bin/env node
/**
 * Promo uchun ilovaning haqiqiy ekranlarini (demo web yig'ilma) 3x sifatda oladi.
 * Demo ma'lumotdagi haqiqiy sanʼatkorlar o'rniga to'qima nomlar qo'yiladi — faqat vaqtinchalik nusxada, ilova kodi o'zgarmaydi.
 * Oldin: `cd apps/mobile && npm run mobile:qa` (demo yig'ilma `.mobile-qa/web`).
 *   node promo/scripts/capture.js [ekran,ekran]
 */
const fs = require('fs'),
  path = require('path');
const MOBILE = path.resolve(__dirname, '../../apps/mobile');
const { serve, launch } = require(path.join(MOBILE, 'scripts/mobile-qa/lib'));
const ROOT = path.resolve(__dirname, '..'),
  APP = path.join(ROOT, 'out/app'),
  OUT = path.join(ROOT, 'public/screens');
const U = '\\u02bb';
const NAMES = {
  "'Shohruhxon'": "'Moviy Qum'",
  "'Yulduz Usmonova'": "'Oydin Soy'",
  "'Konsta'": "'Tungi Bekat'",
  "'Rayhon'": "'Lola Vaqti'",
  "'Tohir Sodiqov'": "'Eski Hovli'",
  "'Munisa Rizayeva'": "'Nafis Tong'",
  [`'Shohjahon Jo${U}rayev'`]: "'Zar Kokil'",
  "'Ozoda Nursaidova'": "'Anor Guli'",
  [`'Sherali Jo${U}rayev'`]: "'Olis Navo'",
  "'Odamlar nima deydi?'": "'Shahar chiroqlari'",
  "title:'Ona'": "title:'Deraza'",
  "title:'Malikam'": "title:'Uzoq manzil'",
  "title:'Bolalar'": "title:'Hovli'",
  "title:'Boringga shukr'": "title:'Yengil shamol'",
  "title:'Qora atirgullar'": "title:'Oq kema'",
  "title:'Majnun'": "title:'Sahro'",
  "title:'Kelibdi'": "title:'Qaytish'",
  "title:'Unutmoq'": "title:'Iliq tun'",
  "title:'Maftun'": "title:'Yulduzlar'",
  "title:'Sanam'": "title:'Samo'",
  "title:'Qizaloq'": "title:'Kapalak'",
  "title:'Ayriliq'": "title:'Sokin daryo'",
  [`title:'Ey do${U}stim'`]: `title:'Kel, do${U}stim'`,
  [`title:'Ko${U}cha qonunlari'`]: "title:'Bekatda'",
};
const REAL =
  /Shohruhxon|Usmonova|Konsta|Rayhon|Sodiqov|Rizayeva|Shohjahon|Nursaidova|Sherali|Odamlar nima/;

const id = (p, n) => `${p}000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const tid = (page, t) => page.locator(`[data-testid="${t}"]`).first();
const openPlayer = async (page) => {
  await tid(page, 'detail-play').click();
  await tid(page, 'mini-player').waitFor();
  await tid(page, 'mini-player-open').click();
  await tid(page, 'full-player-more').waitFor();
};
const SHOTS = {
  home: { r: '/' },
  sheet: {
    r: '/',
    act: async (page) => {
      await tid(page, 'oqim-tune').click();
      await tid(page, 'oqim-sheet').waitFor();
      await page.waitForTimeout(700);
    },
  },
  search: { r: '/search' },
  charts: { r: '/charts' },
  album: { r: `/album/${id('a2', 2)}` },
  maqom: { r: `/collection/${id('a4', 6)}` },
  player: {
    r: `/album/${id('a2', 2)}`,
    act: async (page) => {
      await openPlayer(page);
      await page.waitForTimeout(1500);
    },
  },
  lyrics: {
    r: `/album/${id('a2', 2)}`,
    act: async (page) => {
      await openPlayer(page);
      await tid(page, 'player-lyrics').click();
      await page.waitForTimeout(9000);
    },
  },
};

(async () => {
  fs.rmSync(APP, { recursive: true, force: true });
  fs.cpSync(path.join(MOBILE, '.mobile-qa/web'), APP, { recursive: true });
  const js = path.join(APP, '_expo/static/js/web');
  for (const f of fs.readdirSync(js)) {
    const p = path.join(js, f);
    let t = fs.readFileSync(p, 'utf8');
    for (const [a, b] of Object.entries(NAMES)) t = t.replaceAll(a, b);
    fs.writeFileSync(p, t);
  }
  fs.mkdirSync(OUT, { recursive: true });
  const { server, base } = await serve(APP);
  const browser = await launch();
  const opts = {
    viewport: { width: 393, height: 852 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    locale: 'uz-UZ',
    timezoneId: 'Asia/Tashkent',
    colorScheme: 'dark',
    reducedMotion: 'reduce',
  };
  try {
    const lc = await browser.newContext(opts);
    await lc.addInitScript(() => localStorage.setItem('zv-mock-persona', 'premium'));
    const lp = await lc.newPage();
    await lp.goto(`${base}/login`);
    await tid(lp, 'phone-input').fill('901234567');
    await tid(lp, 'get-code').click();
    await tid(lp, 'otp-input').fill('123456');
    await lp.waitForURL('**/name', { timeout: 15000 });
    await lp.locator('input').first().fill('Dilnoza');
    await lp.keyboard.press('Enter');
    await lp.waitForURL((u) => !u.pathname.includes('name'));
    await lp.waitForTimeout(800);
    const storageState = await lc.storageState();
    await lc.close();
    const only = process.argv[2]?.split(',');
    const list = Object.entries(SHOTS).filter(([k]) => !only || only.includes(k));
    let i = 0;
    const work = async () => {
      while (i < list.length) {
        const [name, s] = list[i++];
        const ctx = await browser.newContext({ ...opts, storageState });
        try {
          const page = await ctx.newPage();
          page.setDefaultTimeout(12000);
          const cdp = await ctx.newCDPSession(page);
          await cdp.send('Emulation.setSafeAreaInsetsOverride', {
            insets: { top: 54, bottom: 28, left: 0, right: 0 },
          });
          await page.goto(base + s.r);
          await page.waitForFunction(
            () =>
              !document.querySelector('[data-testid="animated-splash"]') &&
              document.querySelector('[role=heading],h1,h2,[data-testid="bottom-chrome"]'),
          );
          await page.waitForTimeout(1500);
          if (s.act) await s.act(page);
          const real = (await page.evaluate(() => document.body.innerText)).match(REAL);
          if (real) throw new Error(`haqiqiy nom qoldi: ${real[0]}`);
          await page.evaluate(() => document.fonts.ready);
          await page.screenshot({ path: path.join(OUT, `${name}.png`), caret: 'hide' });
          console.log('ok', name);
        } catch (e) {
          console.log('XATO', name, e.message.split('\n')[0]);
          process.exitCode = 1;
        }
        await ctx.close();
      }
    };
    await Promise.all([work(), work(), work()]);
  } finally {
    await browser.close();
    server.close();
  }
})();
