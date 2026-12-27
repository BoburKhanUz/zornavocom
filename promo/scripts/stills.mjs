// Kadrlarni tez olish: node scripts/stills.mjs <chiqish papkasi> [kompozitsiya:kadr,...]
import { bundle } from '@remotion/bundler';
import { openBrowser, renderStill, selectComposition } from '@remotion/renderer';
import path from 'node:path';
const out = path.resolve(process.argv[2] ?? 'out/stills');
const want = (process.argv[3] ?? ['style-16x9', 'style-9x16'].flatMap((c) => [0, 1, 2, 3, 4, 5, 6].map((f) => `${c}:${f}`)).join(',')).split(',');
const exe = '/opt/pw-browsers/chromium';
const browserExecutable = process.env.CHROME ?? exe;
const serveUrl = await bundle({ entryPoint: path.resolve('src/index.tsx') });
const browser = await openBrowser('chrome', { browserExecutable, chromeMode: 'chrome-for-testing' });
const work = async () => {
  while (want.length) {
    const [id, f] = want.shift().split(':');
    const composition = await selectComposition({ serveUrl, id, puppeteerInstance: browser });
    await renderStill({ serveUrl, composition, frame: +f, output: path.join(out, `${id}-${String(f).padStart(4, '0')}.png`), puppeteerInstance: browser });
  }
};
await Promise.all([work(), work(), work()]);
await browser.close({ silent: true });
process.exit(0);
