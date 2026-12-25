#!/usr/bin/env node
/**
 * Yuk sinovi uchun access tokenlar — API'ning HAQIQIY imzolovchisi (apps/api/dist/auth/token.service.js,
 * JWT_ACCESS_SECRET, issuer/audience, HS256) bilan. Auth zaiflashtirilmaydi: token seed.sql yaratgan
 * haqiqiy foydalanuvchi + sessiya (`sessions`) uchun, `tv` = users.token_version (0).
 *
 *   node infra/load/seed/tokens.cjs <count> [out.json]
 *
 * Muhit: API bilan bir xil (validateEnv), DATABASE_URL baza nomi `_load` bilan tugashi shart.
 * Natija (gitignore): infra/load/data/tokens.json — [{ userId, token }]. Muddati JWT_ACCESS_TTL.
 */
const path = require('node:path');
const fs = require('node:fs');
const { uid } = require('./ids.cjs');

const apiDist = path.resolve(__dirname, '../../../apps/api/dist');
const { validateEnv } = require(path.join(apiDist, 'config/env.schema.js'));
const { TokenService } = require(path.join(apiDist, 'auth/token.service.js'));
const { JwtService } = require(
  require.resolve('@nestjs/jwt', { paths: [path.resolve(__dirname, '../../../apps/api')] }),
);

const env = validateEnv(process.env);
const dbName = new URL(env.DATABASE_URL).pathname.replace(/^\//, '');
if (!/_load$/.test(dbName)) {
  console.error(
    `tokens.cjs: DATABASE_URL bazasi "${dbName}" — faqat *_load bazalari uchun token yaratiladi`,
  );
  process.exit(1);
}
const count = Number(process.argv[2] ?? 20000);
const out = process.argv[3] ?? path.resolve(__dirname, '../data/tokens.json');
const tokens = new TokenService(new JwtService(), { get: (k) => env[k] });
const list = [];
for (let n = 1; n <= count; n++) {
  list.push({
    n,
    userId: uid('u', n),
    token: tokens.signAccess({
      sub: uid('u', n),
      sid: uid('s', n),
      roles: ['listener'],
      mfa: false,
      mfae: false,
      tv: 0,
    }),
  });
}
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(list));
console.log(`tokens.cjs: ${count} ta token → ${out} (TTL ${env.JWT_ACCESS_TTL}s)`);
