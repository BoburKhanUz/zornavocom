/**
 * Admin e2e yordamchilari: xodim (staff) + aniq ruxsatlar + TOTP 2FA tasdiqlangan sessiya + step-up.
 * Ishlatish:
 *   const h = adminHelpers(() => ({ app, http, prisma }));
 *   const a = await h.makeAdmin('+998903000001', 'royalty.read', 'royalty.calculate');
 *   http({ method: 'GET', url: '/admin/...', headers: h.bearer(a.at) })
 *   await h.stepUp(a)   // step-up oynasini yangilash (StepUp marshrutlari uchun)
 */
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { expect } from 'expect';
import { authenticator } from 'otplib';
import { FieldEncryptionService } from '../src/common/security/field-encryption.service';
import type { PrismaService } from '../src/prisma/prisma.service';
import { lastOtp, type Inject } from './utils';

export const bearer = (t: string) => ({ authorization: `Bearer ${t}` });
export const ipFor = (phone: string) => `10.88.${Number(phone.slice(-4, -2))}.${Number(phone.slice(-2))}`;

export interface TestAdmin {
  userId: string;
  secret: string;
  at: string;
  rt: string;
  phone: string;
}

export function adminHelpers(ctx: () => { app: NestFastifyApplication; http: Inject; prisma: PrismaService }) {
  async function phoneLogin(phone: string) {
    const { app, http } = ctx();
    const remoteAddress = ipFor(phone);
    const r = await http({ method: 'POST', url: '/auth/phone/request', payload: { phone }, remoteAddress });
    expect(r.statusCode).toBe(200);
    const v = await http({ method: 'POST', url: '/auth/phone/verify', payload: { phone, code: lastOtp(app, phone) }, remoteAddress });
    expect(v.statusCode).toBe(200);
    return v.json();
  }

  async function grant(userId: string, ...codes: string[]) {
    const { prisma } = ctx();
    await prisma.userRole.upsert({ where: { userId_role: { userId, role: 'staff' } }, create: { userId, role: 'staff' }, update: {} });
    const role = await prisma.adminRole.create({ data: { code: `t-${userId.slice(-12)}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, name: 'Test' } });
    for (const code of codes) {
      const perm = await prisma.permission.upsert({ where: { code }, create: { code, group: 'test' }, update: {} });
      await prisma.rolePermission.create({ data: { adminRoleId: role.id, permissionId: perm.id } });
    }
    await prisma.adminRoleAssignment.create({ data: { userId, adminRoleId: role.id } });
    return role;
  }

  /** Super admin (grantsAll) roli. */
  async function grantAll(userId: string) {
    const { prisma } = ctx();
    await prisma.userRole.upsert({ where: { userId_role: { userId, role: 'staff' } }, create: { userId, role: 'staff' }, update: {} });
    const role = await prisma.adminRole.create({ data: { code: `sa-${userId.slice(-12)}-${Date.now().toString(36)}`, name: 'Super', grantsAll: true } });
    await prisma.adminRoleAssignment.create({ data: { userId, adminRoleId: role.id } });
  }

  /** Oddiy foydalanuvchi (staff emas). */
  async function makeUser(phone: string) {
    const login = await phoneLogin(phone);
    return { userId: login.user.id as string, at: login.tokens.accessToken as string };
  }

  /** `perms` bo'sh va `opts.all` — grantsAll. Sessiya 2FA bilan tasdiqlangan; verify step-up vaqtini ham yangilaydi. */
  async function makeAdmin(phone: string, ...perms: string[]): Promise<TestAdmin> {
    const { app, http, prisma } = ctx();
    const login = await phoneLogin(phone);
    const userId: string = login.user.id;
    if (perms.length === 1 && perms[0] === '*') await grantAll(userId);
    else await grant(userId, ...perms);
    const secret = authenticator.generateSecret(20);
    const factor = await prisma.mfaFactor.create({ data: { userId, type: 'totp', label: 'Authenticator', verifiedAt: new Date() } });
    await prisma.mfaFactor.update({ where: { id: factor.id }, data: { secretEnc: app.get(FieldEncryptionService).encrypt(secret, factor.id) } });
    await prisma.user.update({ where: { id: userId }, data: { mfaEnabled: true } });
    const refreshed = (await http({ method: 'POST', url: '/auth/refresh', payload: { refreshToken: login.tokens.refreshToken } })).json();
    const v = await http({ method: 'POST', url: '/auth/mfa/verify', headers: bearer(refreshed.tokens.accessToken), payload: { code: authenticator.generate(secret) } });
    expect(v.statusCode).toBe(200);
    return { userId, secret, phone, at: v.json().tokens.accessToken as string, rt: v.json().tokens.refreshToken as string };
  }

  /** Step-up oynasini yangilash (TOTP kod qayta ishlatilmasligi uchun DB'da to'g'ridan-to'g'ri). */
  async function stepUp(a: TestAdmin) {
    const { prisma } = ctx();
    await prisma.session.updateMany({ where: { userId: a.userId, revokedAt: null }, data: { reauthenticatedAt: new Date() } });
  }

  /** Step-up'ni eskirtirish (STEP_UP_REQUIRED tekshiruvi uchun). */
  async function expireStepUp(a: TestAdmin) {
    const { prisma } = ctx();
    await prisma.session.updateMany({ where: { userId: a.userId }, data: { reauthenticatedAt: new Date(Date.now() - 3600_000) } });
  }

  return { phoneLogin, grant, grantAll, makeUser, makeAdmin, stepUp, expireStepUp, bearer };
}
