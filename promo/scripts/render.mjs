// Yakuniy render: node scripts/render.mjs <16x9|9x16> [chiqish.mp4] [--nomusic]
import { bundle } from '@remotion/bundler';
import { renderMedia, selectComposition } from '@remotion/renderer';
import path from 'node:path';
const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const fmt = args[0] ?? '16x9';
const inputProps = { music: !process.argv.includes('--nomusic') };
const outputLocation = path.resolve(args[1] ?? `renders/app-promo-${fmt}.mp4`);
const browserExecutable = process.env.CHROME ?? '/opt/pw-browsers/chromium';
// BUNDLE_DIR: nusxani shu papkaga yozadi (diskni tejash uchun)
const serveUrl = await bundle({ entryPoint: path.resolve('src/index.tsx'), outDir: process.env.BUNDLE_DIR });
const o = { serveUrl, browserExecutable, chromeMode: 'chrome-for-testing', inputProps };
const composition = await selectComposition({ ...o, id: `promo-${fmt}` });
let last = 0;
await renderMedia({
  ...o,
  composition,
  outputLocation,
  codec: 'h264',
  crf: 16,
  pixelFormat: 'yuv420p',
  colorSpace: 'bt709',
  x264Preset: 'slow',
  audioCodec: 'aac',
  audioBitrate: '320k',
  jpegQuality: 95,
  concurrency: Number(process.env.CONCURRENCY ?? 2),
  timeoutInMilliseconds: 240000,
  onProgress: ({ progress }) => {
    if (progress - last > 0.1) console.log(`${fmt} ${Math.round((last = progress) * 100)}%`);
  },
});
console.log('tayyor', outputLocation);
