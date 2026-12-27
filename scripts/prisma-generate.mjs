#!/usr/bin/env node
/**
 * `prisma generate` — faqat kerak bo'lganda va bir vaqtda faqat bitta jarayon.
 *
 * Muammo: api va worker (build/typecheck/test) bir xil generatsiya qilingan klientni (`.prisma/client`)
 * turbo ichida parallel qayta yozardi. Bir jarayon klientni yuklayotgan paytda ikkinchisi uni qayta yozsa —
 * `Class extends value undefined` (PrismaClient yo'q) bilan tasodifiy yiqilish.
 *
 * Yechim: sxema + prisma versiyasi xeshi klient papkasidagi belgi faylda saqlanadi; mos kelsa — generatsiya
 * o'tkazib yuboriladi. Generatsiya `mkdir` qulfi ostida (atomik, OS'dan mustaqil). `PRISMA_GENERATE_FORCE=1` — majburiy.
 *
 * Foydalanish: node ../../scripts/prisma-generate.mjs [schema yo'li] (standart: apps/api/prisma/schema.prisma)
 */
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const schema = resolve(process.argv[2] ?? join(root, 'apps/api/prisma/schema.prisma'));
const require = createRequire(join(root, 'apps/api/package.json'));

const clientPkg = require.resolve('@prisma/client/package.json');
const clientVersion = JSON.parse(readFileSync(clientPkg, 'utf8')).version;
// pnpm: <...>/node_modules/@prisma/client → generatsiya qilingan klient <...>/node_modules/.prisma/client
const generatedDir = resolve(dirname(clientPkg), '../../.prisma/client');
const stampFile = join(generatedDir, '.zornavo-schema-hash');
const lockDir = join(dirname(generatedDir), '.zornavo-generate.lock');

const hash = createHash('sha256')
  .update(readFileSync(schema))
  .update(`\0${clientVersion}`)
  .digest('hex');
const upToDate = () =>
  existsSync(stampFile) &&
  existsSync(join(generatedDir, 'index.js')) &&
  readFileSync(stampFile, 'utf8').trim() === hash;

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function acquire() {
  const deadline = Date.now() + 5 * 60_000;
  mkdirSync(dirname(lockDir), { recursive: true });
  for (;;) {
    try {
      mkdirSync(lockDir);
      return;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      // Yiqilgan jarayondan qolgan eski qulf (2 daqiqadan eski) — olib tashlanadi.
      try {
        if (Date.now() - statSync(lockDir).mtimeMs > 120_000)
          rmSync(lockDir, { recursive: true, force: true });
      } catch {
        /* boshqa jarayon allaqachon olib tashladi */
      }
      if (Date.now() > deadline)
        throw new Error(`prisma-generate: qulf kutish vaqti tugadi (${lockDir})`);
      sleep(250);
    }
  }
}

const force = process.env.PRISMA_GENERATE_FORCE === '1';
if (!force && upToDate()) process.exit(0);

acquire();
try {
  // Qulfni kutayotganda boshqa jarayon allaqachon generatsiya qilgan bo'lishi mumkin.
  if (force || !upToDate()) {
    const prismaBin = require.resolve('prisma/build/index.js');
    const r = spawnSync(process.execPath, [prismaBin, 'generate', '--schema', schema], {
      stdio: 'inherit',
    });
    if (r.status !== 0) process.exit(r.status ?? 1);
    writeFileSync(stampFile, `${hash}\n`);
  }
} finally {
  rmSync(lockDir, { recursive: true, force: true });
}
