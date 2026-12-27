// Kadrlarni tez olish: node scripts/stills.mjs <chiqish papkasi> kompozitsiya:kadr,...
import { bundle } from '@remotion/bundler';
import { openBrowser, renderStill, selectComposition } from '@remotion/renderer';
import path from 'node:path';
const out = path.resolve(process.argv[2] ?? 'out/stills');
const want = (process.argv[3] ?? '').split(',');
const exe = '/opt/pw-browsers/chromium';
const browserExecutable = process.env.CHROME ?? exe;
// BUNDLE_DIR: nusxani shu papkaga yozadi (diskni tejash uchun)
const serveUrl = await bundle({ entryPoint: path.resolve('src/index.tsx'), outDir: process.env.BUNDLE_DIR });
const browser = await openBrowser('chrome', { browserExecutable, chromeMode: 'chrome-for-testing', chromiumOptions: { gl: process.env.GL ?? 'swangle' } });
const work = async () => {
  while (want.length) {
    const [id, f] = want.shift().split(':');
    const composition = await selectComposition({ serveUrl, id, puppeteerInstance: browser });
    await renderStill({ serveUrl, composition, frame: +f, output: path.join(out, `${id}-${String(f).padStart(4, '0')}.png`), puppeteerInstance: browser, timeoutInMilliseconds: 240000 });
    console.log(id, f, Math.round(performance.now() / 1000) + 's');
  }
};
await Promise.all(Array.from({ length: Number(process.env.JOBS ?? 3) }, work));
await browser.close({ silent: true });
process.exit(0);
