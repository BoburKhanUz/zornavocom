#!/usr/bin/env node
/**
 * Yuk sinovi / profil uchun ANALITIK xodim tokeni (admin dashboard va analitika endpointlari).
 * tokens.cjs kabi API'ning HAQIQIY imzolovchisi bilan; auth zaiflashtirilmaydi:
 *  - foydalanuvchi: seed'dagi oxirgi foydalanuvchi (`uid('u', <users soni>)`, tinglovchi tokenlari 1..N dan tashqarida);
 *  - DB'da: `user_roles` = staff, `users.mfa_enabled = true`, eng kam huquqli admin roli `load_analyst`
 *    (faqat `dashboard.view`, `analytics.view`), alohida sessiya (`mfa_verified_at` = hozir);
 *  - JWT: roles [listener, staff], `mfa: true`, `mfae: true` (TOTP tasdiqlangan sessiya bilan bir xil da'vo),
 *    `tv` = users.token_version. Guard, RBAC (PermissionService), revocation tekshiruvlari ishlaydi.
 *
 *   node infra/load/seed/admin-token.cjs [out.json]     # → infra/load/data/admin-token.json
 *
 * Muhit: API bilan bir xil (validateEnv); DATABASE_URL bazasi `_load` bilan tugashi shart.
 */
const path = require('node:path');
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const { uid } = require('./ids.cjs');

const apiRoot = path.resolve(__dirname, '../../../apps/api');
const apiDist = path.join(apiRoot, 'dist');
const { validateEnv } = require(path.join(apiDist, 'config/env.schema.js'));
const { TokenService } = require(path.join(apiDist, 'auth/token.service.js'));
const { JwtService } = require(require.resolve('@nestjs/jwt', { paths: [apiRoot] }));
const { PrismaClient } = require(require.resolve('@prisma/client', { paths: [apiRoot] }));

const PERMS = ['dashboard.view', 'analytics.view'];

async function main() {
  const env = validateEnv(process.env);
  const dbName = new URL(env.DATABASE_URL).pathname.replace(/^\//, '');
  if (!/_load$/.test(dbName)) {
    console.error(`admin-token.cjs: DATABASE_URL bazasi "${dbName}" — faqat *_load bazalari uchun`);
    process.exit(1);
  }
  const out = process.argv[2] ?? path.resolve(__dirname, '../data/admin-token.json');
  const prisma = new PrismaClient({ datasources: { db: { url: env.DATABASE_URL } } });
  try {
    const users = await prisma.user.count();
    const userId = uid('u', users);
    const user = await prisma.user.update({
      where: { id: userId },
      data: { mfaEnabled: true },
      select: { tokenVersion: true },
    });
    await prisma.userRole.upsert({
      where: { userId_role: { userId, role: 'staff' } },
      create: { userId, role: 'staff' },
      update: {},
    });
    const role = await prisma.adminRole.upsert({
      where: { code: 'load_analyst' },
      create: {
        code: 'load_analyst',
        name: 'Load test analyst',
        description: 'infra/load/seed/admin-token.cjs',
      },
      update: {},
    });
    for (const code of PERMS) {
      const perm = await prisma.permission.upsert({
        where: { code },
        create: { code, group: code.split('.')[0] },
        update: {},
      });
      await prisma.rolePermission.upsert({
        where: { adminRoleId_permissionId: { adminRoleId: role.id, permissionId: perm.id } },
        create: { adminRoleId: role.id, permissionId: perm.id },
        update: {},
      });
    }
    await prisma.adminRoleAssignment.upsert({
      where: { userId_adminRoleId: { userId, adminRoleId: role.id } },
      create: { userId, adminRoleId: role.id },
      update: {},
    });
    const sid = uid('sadm', 1);
    const now = new Date();
    await prisma.session.upsert({
      where: { id: sid },
      create: {
        id: sid,
        userId,
        refreshTokenHash: createHash('sha256').update(`zl-load-admin-refresh-${sid}`).digest('hex'),
        transport: 'bearer',
        mfaVerifiedAt: now,
        expiresAt: new Date(now.getTime() + 86400_000),
      },
      update: {
        mfaVerifiedAt: now,
        revokedAt: null,
        expiresAt: new Date(now.getTime() + 86400_000),
      },
    });
    const tokens = new TokenService(new JwtService(), { get: (k) => env[k] });
    const token = tokens.signAccess({
      sub: userId,
      sid,
      roles: ['listener', 'staff'],
      mfa: true,
      mfae: true,
      tv: user.tokenVersion,
    });
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify({ userId, token }));
    console.log(
      `admin-token.cjs: ${userId} (load_analyst: ${PERMS.join(', ')}) → ${out} (TTL ${env.JWT_ACCESS_TTL}s)`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
