/** Playwright'dan oldin: migratsiyalar (deploy, ma'lumot o'chirilmaydi) + seed (idempotent). Faqat lokal baza; bo'sh baza tavsiya etiladi. */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { PW, apiEnv } from './env.mjs';

const apiDir = path.resolve(import.meta.dirname, '../../api');
if (!/localhost|127\.0\.0\.1/.test(PW.databaseUrl))
  throw new Error("PW_DATABASE_URL faqat lokal bo'lishi kerak");
const env = { ...process.env, ...apiEnv() };
execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
  cwd: apiDir,
  env,
  stdio: 'inherit',
});
execFileSync('pnpm', ['run', 'prisma:seed'], { cwd: apiDir, env, stdio: 'inherit' });
