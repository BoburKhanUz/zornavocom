// Yakuniy render: node scripts/render.mjs <16x9|9x16> [chiqish.mp4] [--nomusic] [--premiere]
// Qoralama: SCALE=0.5 CRF=24 PRESET=veryfast; bo'lak: FRAMES=0-299
import { bundle } from '@remotion/bundler';
import { renderMedia, selectComposition } from '@remotion/renderer';
import path from 'node:path';
const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const fmt = args[0] ?? '16x9';
const kind = process.argv.includes('--premiere') ? 'premiere' : 'promo';
const inputProps = { music: !process.argv.includes('--nomusic') };
const outputLocation = path.resolve(args[1] ?? `renders/app-${kind}-${fmt}.mp4`);
const browserExecutable = process.env.CHROME ?? '/opt/pw-browsers/chromium';
// BUNDLE_DIR: nusxani shu papkaga yozadi (diskni tejash uchun)
const serveUrl = await bundle({ entryPoint: path.resolve('src/index.tsx'), outDir: process.env.BUNDLE_DIR });
const o = { serveUrl, browserExecutable, chromeMode: 'chrome-for-testing', chromiumOptions: kind === 'premiere' ? { gl: 'swangle' } : {}, inputProps };
const composition = await selectComposition({ ...o, id: `${kind}-${fmt}` });
let last = 0;
await renderMedia({
  ...o,
  composition,
  outputLocation,
  codec: 'h264',
  crf: Number(process.env.CRF ?? 16),
  scale: Number(process.env.SCALE ?? 1),
  frameRange: process.env.FRAMES ? process.env.FRAMES.split('-').map(Number) : null,
  pixelFormat: 'yuv420p',
  colorSpace: 'bt709',
  x264Preset: process.env.PRESET ?? 'slow',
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
