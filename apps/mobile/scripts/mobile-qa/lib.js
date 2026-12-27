const fs = require('fs'),
  path = require('path'),
  http = require('http'),
  { spawnSync } = require('child_process');
const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(ROOT, '.mobile-qa');
const BUNDLE = path.join(OUT, 'web');
const matrix = require('./devices.json');

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .filter((a) => a.startsWith('--'))
    .map((a) => {
      const [k, v] = a.slice(2).split('=');
      return [k, v ?? true];
    }),
);
const list = (v) => (typeof v === 'string' ? v.split(',') : null);

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 1) + '\n');
}
const readJson = (file) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null);

const TYPES = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.ttf': 'font/ttf',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
};
/** Statik SPA server (bo'sh port): topilmagan yo'l — index.html. Faqat 127.0.0.1. */
function serve(root) {
  const server = http.createServer((req, res) => {
    let p = path.join(root, decodeURIComponent(req.url.split('?')[0]));
    if (!p.startsWith(root + path.sep) || !fs.existsSync(p) || fs.statSync(p).isDirectory())
      p = path.join(root, 'index.html');
    res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' });
    fs.createReadStream(p).pipe(res);
  });
  return new Promise((ok) =>
    server.listen(0, '127.0.0.1', () =>
      ok({ server, base: `http://127.0.0.1:${server.address().port}` }),
    ),
  );
}

/** Manba fayllarining eng yangi vaqti — bundle eskirganmi tekshirish uchun. */
function newest(dir) {
  let t = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === '__tests__' || e.name === 'node_modules') continue;
    const p = path.join(dir, e.name);
    t = Math.max(t, e.isDirectory() ? newest(p) : fs.statSync(p).mtimeMs);
  }
  return t;
}
/** Demo (mock) web bundle: server va maxfiy kalit kerak emas. Manba o'zgarmagan bo'lsa qayta yig'ilmaydi. */
function ensureBundle(force) {
  const index = path.join(BUNDLE, 'index.html');
  const src = Math.max(
    ...[
      'src',
      'assets',
      'app.config.ts',
      'package.json',
      '../../packages/shared/dist',
      '../../packages/brand/dist',
    ]
      .map((p) => path.join(ROOT, p))
      .filter((p) => fs.existsSync(p))
      .map((p) => (fs.statSync(p).isDirectory() ? newest(p) : fs.statSync(p).mtimeMs)),
  );
  if (!force && fs.existsSync(index) && fs.statSync(index).mtimeMs > src) return BUNDLE;
  console.log("→ demo web bundle yig'ilmoqda (expo export)...");
  const r = spawnSync('npx', ['expo', 'export', '--platform', 'web', '--output-dir', BUNDLE], {
    cwd: ROOT,
    encoding: 'utf8',
    env: {
      ...process.env,
      EXPO_PUBLIC_USE_MOCKS: 'true',
      APP_ENV: 'preview',
      EXPO_NO_TELEMETRY: '1',
      CI: '1',
    },
  });
  if (r.status !== 0) throw new Error(`expo export xatosi:\n${(r.stdout + r.stderr).slice(-3000)}`);
  return BUNDLE;
}

function launch() {
  const { chromium } = require('playwright');
  // Bulut muhitidagi tayyor Chromium; boshqa joyda — `npx playwright install chromium`.
  const local = '/opt/pw-browsers/chromium';
  return chromium.launch({
    executablePath: process.env.MOBILE_QA_CHROMIUM || (fs.existsSync(local) ? local : undefined),
    args: ['--disable-dev-shm-usage', '--font-render-hinting=none', '--disable-lcd-text'],
  });
}

module.exports = {
  ROOT,
  OUT,
  matrix,
  args,
  list,
  writeJson,
  readJson,
  serve,
  ensureBundle,
  launch,
};
