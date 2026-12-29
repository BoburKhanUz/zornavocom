import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { authenticator } from 'otplib';
import { PrismaService } from '../src/prisma/prisma.service';
import { PermissionService } from '../src/rbac/permission.service';
import { bootApp, flushRedis, injector, lastOtp, resetDb, verifyEmail, type Inject } from './utils';

/** Keyingi TOTP qadami kodi (tasdiqlashda joriy qadam band — replay himoyasi). */
const nextTotp = (secret: string) =>
  authenticator.clone({ epoch: Date.now() + 30_000 }).generate(secret);

describe('Auth e2e: telefon → /me → refresh → logout', () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let prisma: PrismaService;

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    prisma = app.get(PrismaService);
    await resetDb(prisma);
  });

  after(async () => {
    await app.close();
  });

  async function phoneLogin(phone: string, headers: Record<string, string> = {}) {
    const req = await http({ method: 'POST', url: '/auth/phone/request', payload: { phone } });
    expect(req.statusCode).toBe(200);
    expect(req.json()).toEqual({ sent: true, retryAfterSec: 60, expiresInSec: 300 });
    const code = lastOtp(app, phone);
    return http({
      method: 'POST',
      url: '/auth/phone/verify',
      payload: { phone, code, displayName: 'Ali' },
      headers,
    });
  }
  const bearer = (t: string) => ({ authorization: `Bearer ${t}` });

  it("to'liq oqim (Bearer / mobil)", async () => {
    const phone = '+998901000001';
    const res = await phoneLogin(phone);
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({
      transport: 'bearer',
      mfaRequired: false,
      isNewUser: true,
      user: { phone, roles: ['listener'], displayName: 'Ali' },
    });
    const { accessToken, refreshToken, expiresIn } = body.tokens;
    expect(expiresIn).toBe(900);

    const otp = await prisma.otpCode.findFirst({ where: { target: phone } });
    expect(otp?.codeHash).toHaveLength(64);
    expect(otp?.consumedAt).not.toBeNull();
    const smsLog = await prisma.smsLog.findFirst({ where: { phone } });
    expect(smsLog).toMatchObject({ provider: 'mock', status: 'sent' });
    expect(smsLog?.messagePreview).toContain('******');

    const me = await http({ method: 'GET', url: '/me', headers: bearer(accessToken) });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({ phone, locale: 'uz-Latn', hideExplicit: false });

    const patched = await http({
      method: 'PATCH',
      url: '/me',
      headers: bearer(accessToken),
      payload: { locale: 'ru', hideExplicit: true },
    });
    expect(patched.statusCode).toBe(200);
    expect(patched.json()).toMatchObject({ locale: 'ru', hideExplicit: true });

    const badPatch = await http({
      method: 'PATCH',
      url: '/me',
      headers: bearer(accessToken),
      payload: { locale: 'de' },
    });
    expect(badPatch.statusCode).toBe(400);
    expect(badPatch.json()).toMatchObject({ statusCode: 400, code: 'VALIDATION_ERROR' });

    const refreshed = await http({
      method: 'POST',
      url: '/auth/refresh',
      payload: { refreshToken },
    });
    expect(refreshed.statusCode).toBe(200);
    const t2 = refreshed.json().tokens;
    expect(t2.refreshToken).not.toBe(refreshToken);

    // Eski refresh tokenni qayta ishlatish → sessiya bekor, yangi tokenlar ham ishlamaydi
    const reuse = await http({ method: 'POST', url: '/auth/refresh', payload: { refreshToken } });
    expect(reuse.statusCode).toBe(401);
    expect(reuse.json().code).toBe('REFRESH_TOKEN_REUSED');
    expect(
      (await http({ method: 'GET', url: '/me', headers: bearer(t2.accessToken) })).statusCode,
    ).toBe(401);

    // Qayta kirish va logout
    await flushRedis(); // daqiqalik OTP cheklovini tozalash
    const again = (await phoneLogin(phone)).json();
    expect(again.isNewUser).toBe(false);
    const at = again.tokens.accessToken;
    const sessions = await http({ method: 'GET', url: '/auth/sessions', headers: bearer(at) });
    expect(sessions.json()).toHaveLength(1);
    expect(sessions.json()[0].current).toBe(true);

    // Kirmagan holda faqat sessiya ID'si (noto'g'ri sir) bilan boshqaning sessiyasini yopib bo'lmaydi.
    const sid = String(again.tokens.refreshToken).split('.')[0];
    const forged = `${sid}.${'A'.repeat(43)}`;
    expect(
      (await http({ method: 'POST', url: '/auth/logout', payload: { refreshToken: forged } }))
        .statusCode,
    ).toBe(204);
    expect((await http({ method: 'GET', url: '/me', headers: bearer(at) })).statusCode).toBe(200);

    const out = await http({ method: 'POST', url: '/auth/logout', headers: bearer(at) });
    expect(out.statusCode).toBe(204);
    expect((await http({ method: 'GET', url: '/me', headers: bearer(at) })).statusCode).toBe(401);
    expect(
      (
        await http({
          method: 'POST',
          url: '/auth/refresh',
          payload: { refreshToken: again.tokens.refreshToken },
        })
      ).statusCode,
    ).toBe(401);
  });

  it("noto'g'ri kod va himoyalangan marshrutlar", async () => {
    const phone = '+998901000002';
    await http({ method: 'POST', url: '/auth/phone/request', payload: { phone } });
    const good = lastOtp(app, phone);
    const bad = await http({
      method: 'POST',
      url: '/auth/phone/verify',
      payload: { phone, code: good === '000000' ? '111111' : '000000' },
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.json()).toMatchObject({ code: 'OTP_INVALID', details: { attemptsLeft: 4 } });
    expect((await http({ method: 'GET', url: '/me' })).statusCode).toBe(401);
    expect(
      (
        await http({ method: 'GET', url: '/me', headers: { authorization: 'Bearer abc.def.ghi' } })
      ).json().code,
    ).toBe('INVALID_ACCESS_TOKEN');
    expect(
      (
        await http({
          method: 'POST',
          url: '/auth/phone/request',
          payload: { phone: '+79001234567' },
        })
      ).statusCode,
    ).toBe(400);
  });

  it('web: httpOnly cookie + CSRF double-submit', async () => {
    const res = await phoneLogin('+998901000003', { 'x-auth-transport': 'cookie' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.tokens).toBeNull();
    expect(body.transport).toBe('cookie');
    const jar = Object.fromEntries(res.cookies.map((c) => [c.name, c.value]));
    expect(jar.zv_at).toBeDefined();
    expect(jar.zv_rt).toBeDefined();
    expect(jar.zv_csrf).toBe(body.csrfToken);
    const setCookie = ([] as string[]).concat(res.headers['set-cookie'] as string[]);
    expect(setCookie.find((c) => c.startsWith('zv_at='))).toMatch(/HttpOnly/i);
    expect(setCookie.find((c) => c.startsWith('zv_rt='))).toMatch(/Path=\/auth/);
    expect(setCookie.find((c) => c.startsWith('zv_csrf='))).not.toMatch(/HttpOnly/i);

    expect(
      (await http({ method: 'GET', url: '/me', cookies: { zv_at: jar.zv_at } })).statusCode,
    ).toBe(200);
    const noCsrf = await http({
      method: 'PATCH',
      url: '/me',
      cookies: jar,
      payload: { locale: 'en' },
    });
    expect(noCsrf.statusCode).toBe(403);
    expect(noCsrf.json().code).toBe('CSRF_INVALID');
    const wrongCsrf = await http({
      method: 'PATCH',
      url: '/me',
      cookies: jar,
      headers: { 'x-csrf-token': 'x' },
      payload: { locale: 'en' },
    });
    expect(wrongCsrf.statusCode).toBe(403);
    const ok = await http({
      method: 'PATCH',
      url: '/me',
      cookies: jar,
      headers: { 'x-csrf-token': jar.zv_csrf },
      payload: { locale: 'en' },
    });
    expect(ok.statusCode).toBe(200);

    expect(
      (
        await http({
          method: 'POST',
          url: '/auth/refresh',
          cookies: { zv_rt: jar.zv_rt, zv_csrf: jar.zv_csrf },
        })
      ).statusCode,
    ).toBe(403);
    const r = await http({
      method: 'POST',
      url: '/auth/refresh',
      cookies: { zv_rt: jar.zv_rt, zv_csrf: jar.zv_csrf },
      headers: { 'x-csrf-token': jar.zv_csrf },
    });
    expect(r.statusCode).toBe(200);
    expect(r.json().transport).toBe('cookie');
  });

  it("IDOR: boshqa foydalanuvchining sessiyasini o'chirib bo'lmaydi", async () => {
    const a = (await phoneLogin('+998901000004')).json();
    const b = (await phoneLogin('+998901000005')).json();
    const bSessionId = (
      await http({ method: 'GET', url: '/auth/sessions', headers: bearer(b.tokens.accessToken) })
    ).json()[0].id;
    const attack = await http({
      method: 'DELETE',
      url: `/auth/sessions/${bSessionId}`,
      headers: bearer(a.tokens.accessToken),
    });
    expect(attack.statusCode).toBe(404);
    expect(
      (await http({ method: 'GET', url: '/me', headers: bearer(b.tokens.accessToken) })).statusCode,
    ).toBe(200);
    expect(
      (
        await http({
          method: 'DELETE',
          url: `/auth/sessions/${bSessionId}`,
          headers: bearer(b.tokens.accessToken),
        })
      ).statusCode,
    ).toBe(204);
  });

  it("email: ro'yxatdan o'tish, kirish, bir xil xato xabari (enumeration yo'q)", async () => {
    // L1: ro'yxatdan o'tish javobi bir xil (email band bo'lsa ham), sessiya ochilmaydi — keyin login.
    const reg = await http({
      method: 'POST',
      url: '/auth/email/register',
      payload: { email: 'Test@Example.com', password: 'Str0ngPassw0rd!', displayName: 'Vali' },
    });
    expect(reg.statusCode).toBe(202);
    expect(reg.json()).toEqual({ status: 'accepted' });
    const dup = await http({
      method: 'POST',
      url: '/auth/email/register',
      payload: { email: 'test@example.com', password: 'Str0ngPassw0rd!', displayName: 'X' },
    });
    expect(dup.statusCode).toBe(202);
    expect(dup.json()).toEqual(reg.json());
    // Tasdiqlanmagan email bilan kirib bo'lmaydi (parol to'g'ri bo'lsagina holat aytiladi).
    const unverified = await http({
      method: 'POST',
      url: '/auth/email/login',
      payload: { email: 'test@example.com', password: 'Str0ngPassw0rd!' },
    });
    expect(unverified.statusCode).toBe(403);
    expect(unverified.json().code).toBe('EMAIL_NOT_VERIFIED');
    await verifyEmail(app, 'test@example.com');
    const login = await http({
      method: 'POST',
      url: '/auth/email/login',
      payload: { email: 'test@example.com', password: 'Str0ngPassw0rd!' },
    });
    expect(login.statusCode).toBe(200);
    expect(login.json().user.email).toBe('test@example.com');
    const wrongPass = await http({
      method: 'POST',
      url: '/auth/email/login',
      payload: { email: 'test@example.com', password: 'nope' },
    });
    const noUser = await http({
      method: 'POST',
      url: '/auth/email/login',
      payload: { email: 'ghost@example.com', password: 'nope' },
    });
    expect(wrongPass.json()).toEqual(noUser.json());
    expect(wrongPass.json().code).toBe('INVALID_CREDENTIALS');
    const identity = await prisma.authIdentity.findFirst({
      where: { providerUserId: 'test@example.com' },
    });
    expect(identity?.passwordHash).toMatch(/^\$argon2id\$/);
  });

  it('Telegram: imzo tekshiruvi', async () => {
    const res = await http({
      method: 'POST',
      url: '/auth/telegram',
      payload: {
        id: 1,
        first_name: 'A',
        auth_date: Math.floor(Date.now() / 1000),
        hash: 'deadbeef',
      },
    });
    expect(res.statusCode).toBe(401);
    expect(res.json().code).toBe('INVALID_TELEGRAM_HASH');
  });

  it("xodim: 2FA ixtiyoriy (o'zi yoqadi va o'chiradi), step-up, audit (append-only)", async () => {
    const login = (await phoneLogin('+998901000006')).json();
    const userId = login.user.id;
    // Admin vakolatlari faqat AdminRole + Permission orqali; `staff` — faqat kirish belgisi.
    await prisma.userRole.create({ data: { userId, role: 'staff' } });
    const perm = await prisma.permission.create({
      data: { code: 'settings.manage', group: 'system' },
    });
    const opsRole = await prisma.adminRole.create({
      data: { code: 'ops', name: 'Ops', permissions: { create: { permissionId: perm.id } } },
    });
    await prisma.adminRoleAssignment.create({ data: { userId, adminRoleId: opsRole.id } });
    const r1 = (
      await http({
        method: 'POST',
        url: '/auth/refresh',
        payload: { refreshToken: login.tokens.refreshToken },
      })
    ).json();
    expect(r1.mfaRequired).toBe(false);
    const readSettings = (token: string) =>
      http({ method: 'GET', url: '/admin/settings', headers: bearer(token) });
    const putSetting = (token: string) =>
      http({
        method: 'PUT',
        url: '/admin/settings/min_play_seconds',
        headers: bearer(token),
        payload: { value: 30 },
      });
    // 2FA'siz xodim panelga kiradi, lekin sezgir amal baribir qayta tasdiqlashni talab qiladi.
    expect((await readSettings(r1.tokens.accessToken)).statusCode).toBe(200);
    expect((await putSetting(r1.tokens.accessToken)).json().code).toBe('STEP_UP_REQUIRED');

    // 2FA'ni xodim o'zi yoqadi: faqat step-up (parol/SMS) bilan.
    const noStepUp = await http({
      method: 'POST',
      url: '/auth/mfa/totp/setup',
      headers: bearer(r1.tokens.accessToken),
    });
    expect(noStepUp.json().code).toBe('STEP_UP_REQUIRED');
    await flushRedis(); // telefon bo'yicha daqiqalik OTP cheklovi
    expect(
      (
        await http({
          method: 'POST',
          url: '/auth/step-up/sms',
          headers: bearer(r1.tokens.accessToken),
        })
      ).statusCode,
    ).toBe(200);
    const smsStepUp = await http({
      method: 'POST',
      url: '/auth/step-up',
      headers: bearer(r1.tokens.accessToken),
      payload: { method: 'sms', code: lastOtp(app, '+998901000006') },
    });
    expect(smsStepUp.statusCode).toBe(200);

    const setup = (
      await http({
        method: 'POST',
        url: '/auth/mfa/totp/setup',
        headers: bearer(r1.tokens.accessToken),
      })
    ).json();
    expect(setup.otpauthUrl).toContain('otpauth://totp/');
    const factor = await prisma.mfaFactor.findFirst({ where: { userId } });
    expect(factor?.secretEnc).toMatch(/^v2:/);
    expect(factor?.secretEnc).not.toContain(setup.secret);

    const confirm = await http({
      method: 'POST',
      url: '/auth/mfa/totp/confirm',
      headers: bearer(r1.tokens.accessToken),
      payload: { code: authenticator.generate(setup.secret) },
    });
    expect(confirm.statusCode).toBe(200);
    const { recoveryCodes, auth: a2 } = confirm.json();
    expect(recoveryCodes).toHaveLength(10);
    // Kod hozirgina tekshirildi — shu sessiya davom etadi; yangi kirishda esa kod so'raladi.
    expect(a2.mfaRequired).toBe(false);
    expect((await readSettings(a2.tokens.accessToken)).statusCode).toBe(200);
    await flushRedis();
    const again = (await phoneLogin('+998901000006')).json();
    expect(again.mfaRequired).toBe(true);
    expect((await readSettings(again.tokens.accessToken)).json().code).toBe('MFA_REQUIRED');
    const verified = await http({
      method: 'POST',
      url: '/auth/mfa/verify',
      headers: bearer(a2.tokens.accessToken),
      payload: { code: nextTotp(setup.secret) },
    });
    expect(verified.statusCode).toBe(200);
    expect(verified.json().mfaRequired).toBe(false);
    const at = verified.json().tokens.accessToken;

    const allowed = await http({ method: 'GET', url: '/admin/settings', headers: bearer(at) });
    expect(allowed.statusCode).toBe(200);
    expect(allowed.json().min_play_seconds).toBe(30);

    // Oddiy (to'rt ko'z talab qilmaydigan) sozlama darhol qo'llanadi.
    const put = await http({
      method: 'PUT',
      url: '/admin/settings/min_play_seconds',
      headers: bearer(at),
      payload: { value: 31 },
    });
    expect(put.statusCode).toBe(200);
    expect(put.json()).toEqual({ key: 'min_play_seconds', value: 31 });
    const pub = (await http({ method: 'GET', url: '/settings/public' })).json();
    expect(pub.min_play_seconds).toBe(31);
    expect(pub.platform_share_bps).toBeUndefined();
    expect(pub.offline_recheck_days).toBe(7);

    expect(
      (
        await http({
          method: 'PUT',
          url: '/admin/settings/min_play_seconds',
          headers: bearer(at),
          payload: { value: -1 },
        })
      ).statusCode,
    ).toBe(400);

    await prisma.session.updateMany({
      where: { userId },
      data: { reauthenticatedAt: new Date(Date.now() - 3600_000) },
    });
    const stale = await http({
      method: 'PUT',
      url: '/admin/settings/min_play_seconds',
      headers: bearer(at),
      payload: { value: 32 },
    });
    expect(stale.json().code).toBe('STEP_UP_REQUIRED');
    const su = await http({
      method: 'POST',
      url: '/auth/step-up',
      headers: bearer(at),
      payload: { method: 'totp', code: recoveryCodes[0] },
    });
    expect(su.statusCode).toBe(200);
    const su2 = await http({
      method: 'POST',
      url: '/auth/step-up',
      headers: bearer(at),
      payload: { method: 'totp', code: recoveryCodes[0] },
    });
    expect(su2.json().code).toBe('MFA_INVALID_CODE');
    expect(
      (
        await http({
          method: 'PUT',
          url: '/admin/settings/min_play_seconds',
          headers: bearer(at),
          payload: { value: 32 },
        })
      ).statusCode,
    ).toBe(200);

    // O'chirish: step-up'siz — rad; step-up bilan — o'chadi va keyingi kirishda kod so'ralmaydi.
    const removeMfa = () => http({ method: 'DELETE', url: '/auth/mfa', headers: bearer(at) });
    await prisma.session.updateMany({
      where: { userId },
      data: { reauthenticatedAt: new Date(Date.now() - 3600_000) },
    });
    expect((await removeMfa()).json().code).toBe('STEP_UP_REQUIRED');
    await prisma.session.updateMany({ where: { userId }, data: { reauthenticatedAt: new Date() } });
    expect((await removeMfa()).statusCode).toBe(204);
    await flushRedis();
    const plain = (await phoneLogin('+998901000006')).json();
    expect(plain.mfaRequired).toBe(false);
    expect((await readSettings(plain.tokens.accessToken)).statusCode).toBe(200);
    expect((await putSetting(plain.tokens.accessToken)).json().code).toBe('STEP_UP_REQUIRED');
    // Kundalik kontent ishi (RoutineStepUp) 2FA'siz xodimdan qayta tasdiqlash so'ramaydi (404 — step-up'dan o'tdi).
    const cat = await prisma.permission.create({
      data: { code: 'catalog.write', group: 'catalog' },
    });
    await prisma.rolePermission.create({
      data: { adminRoleId: opsRole.id, permissionId: cat.id },
    });
    await flushRedis();
    const genre = await http({
      method: 'PATCH',
      url: '/admin/genres/00000000-0000-4000-8000-000000000000',
      headers: bearer(plain.tokens.accessToken),
      payload: { slug: 'yangi-janr' },
    });
    expect(genre.statusCode).toBe(404);

    await new Promise((r) => setTimeout(r, 100));
    const logs = await prisma.auditLog.findMany({ where: { action: 'settings.update' } });
    expect(logs.length).toBe(2);
    expect(logs[0]).toMatchObject({
      actorUserId: userId,
      entityType: 'setting',
      entityId: 'min_play_seconds',
    });
    await expect(
      prisma.auditLog.update({ where: { id: logs[0].id }, data: { action: 'tampered' } }),
    ).rejects.toThrow();
    await expect(prisma.auditLog.delete({ where: { id: logs[0].id } })).rejects.toThrow();

    // audit.read yo'q → 403; ruxsat berilib kesh tozalansa → 200.
    expect(
      (await http({ method: 'GET', url: '/admin/audit', headers: bearer(at) })).statusCode,
    ).toBe(403);
    const auditPerm = await prisma.permission.create({
      data: { code: 'audit.read', group: 'system' },
    });
    await prisma.rolePermission.create({
      data: { adminRoleId: opsRole.id, permissionId: auditPerm.id },
    });
    await app.get(PermissionService).invalidate(userId);
    expect(
      (await http({ method: 'GET', url: '/admin/audit', headers: bearer(at) })).statusCode,
    ).toBe(200);
    // W35: eski `/admin/audit-logs` olib tashlangan.
    expect(
      (await http({ method: 'GET', url: '/admin/audit-logs', headers: bearer(at) })).statusCode,
    ).toBe(404);
    const listener = (await phoneLogin('+998901000007')).json();
    expect(
      (
        await http({
          method: 'GET',
          url: '/admin/settings',
          headers: bearer(listener.tokens.accessToken),
        })
      ).statusCode,
    ).toBe(403);
  });

  it("SEC2-01: 2FA yoqilgan tinglovchi — parol/SMS bilan kirish 2FA tasdig'isiz akkauntni ochmaydi", async () => {
    const phone = '+998901000031';
    const login = (await phoneLogin(phone)).json();
    const userId = login.user.id;
    const secret = authenticator.generateSecret(20);
    const factor = await prisma.mfaFactor.create({
      data: { userId, type: 'totp', label: 'A', verifiedAt: new Date() },
    });
    const { FieldEncryptionService } =
      await import('../src/common/security/field-encryption.service');
    await prisma.mfaFactor.update({
      where: { id: factor.id },
      data: { secretEnc: app.get(FieldEncryptionService).encrypt(secret, factor.id) },
    });
    await prisma.user.update({ where: { id: userId }, data: { mfaEnabled: true } });
    // Hujumchi: telefon (SMS) bilan qayta kiradi — 2FA kodi yo'q.
    await flushRedis();
    const r = (await phoneLogin(phone)).json();
    expect(r.mfaRequired).toBe(true);
    const at = r.tokens.accessToken;
    for (const [method, url, payload] of [
      ['GET', '/me/playlists', undefined],
      ['PATCH', '/me', { displayName: 'Hacker' }],
      ['GET', '/billing/payment-methods', undefined],
      ['POST', '/billing/subscription/members', { phone: '+998901000099' }],
      ['POST', '/me/data-export', {}],
      ['GET', '/auth/sessions', undefined],
      ['GET', '/me/notifications', undefined],
    ] as const) {
      const res = await http({ method, url, headers: bearer(at), ...(payload ? { payload } : {}) });
      expect({ url, status: res.statusCode, code: res.json().code }).toEqual({
        url,
        status: 403,
        code: 'MFA_REQUIRED',
      });
    }
    // Ochiq marshrutda — anonim (shaxsiy ma'lumotsiz), xato emas.
    expect(
      (await http({ method: 'GET', url: '/settings/public', headers: bearer(at) })).statusCode,
    ).toBe(200);
    // 2FA'ni yakunlash uchun kerakli marshrutlar ochiq.
    expect((await http({ method: 'GET', url: '/me', headers: bearer(at) })).statusCode).toBe(200);
    const v = await http({
      method: 'POST',
      url: '/auth/mfa/verify',
      headers: bearer(at),
      payload: { code: authenticator.generate(secret) },
    });
    expect(v.statusCode).toBe(200);
    const full = v.json().tokens.accessToken;
    expect(
      (await http({ method: 'GET', url: '/me/playlists', headers: bearer(full) })).statusCode,
    ).toBe(200);
    expect(
      (await http({ method: 'GET', url: '/auth/sessions', headers: bearer(full) })).statusCode,
    ).toBe(200);
    expect(
      (await http({ method: 'POST', url: '/auth/logout', headers: bearer(at), payload: {} }))
        .statusCode,
    ).toBe(204);
  });

  it('SEC2-N01: web (cookie) — kirish → mfaRequired → 403 MFA_REQUIRED → tiklash kodi / TOTP bilan tasdiq → kirish ochiladi', async () => {
    const phone = '+998901000032';
    const userId = (await phoneLogin(phone)).json().user.id;
    const secret = authenticator.generateSecret(20);
    const factor = await prisma.mfaFactor.create({
      data: { userId, type: 'totp', label: 'A', verifiedAt: new Date() },
    });
    const { FieldEncryptionService } =
      await import('../src/common/security/field-encryption.service');
    await prisma.mfaFactor.update({
      where: { id: factor.id },
      data: { secretEnc: app.get(FieldEncryptionService).encrypt(secret, factor.id) },
    });
    await prisma.user.update({ where: { id: userId }, data: { mfaEnabled: true } });
    const { createHash } = await import('node:crypto');
    const recovery = 'k7p2-m9xq';
    await prisma.mfaRecoveryCode.create({
      data: { userId, codeHash: createHash('sha256').update('zv-recovery:k7p2m9xq').digest('hex') },
    });

    // 1) Web kabi cookie transport bilan kirish
    await flushRedis();
    const login = await phoneLogin(phone, { 'x-auth-transport': 'cookie' });
    expect(login.json()).toMatchObject({ mfaRequired: true, tokens: null, transport: 'cookie' });
    const jar = Object.fromEntries(login.cookies.map((c) => [c.name, c.value]));
    const cookieHdr = { 'x-auth-transport': 'cookie', 'x-csrf-token': jar.zv_csrf };
    // 2) Himoyalangan marshrut — 403 MFA_REQUIRED (web global oynani ochadi)
    const denied = await http({
      method: 'GET',
      url: '/me/playlists',
      cookies: jar,
      headers: cookieHdr,
    });
    expect({ status: denied.statusCode, body: denied.json() }).toMatchObject({
      status: 403,
      body: { statusCode: 403, code: 'MFA_REQUIRED' },
    });
    // 3) Noto'g'ri kod — MFA_INVALID_CODE; CSRF'siz — rad
    expect(
      (
        await http({
          method: 'POST',
          url: '/auth/mfa/verify',
          cookies: jar,
          headers: { 'x-auth-transport': 'cookie' },
          payload: { code: recovery },
        })
      ).json().code,
    ).toBe('CSRF_INVALID');
    expect(
      (
        await http({
          method: 'POST',
          url: '/auth/mfa/verify',
          cookies: jar,
          headers: cookieHdr,
          payload: { code: 'zzzz-zzzz' },
        })
      ).json().code,
    ).toBe('MFA_INVALID_CODE');
    // 4) Tiklash kodi bilan tasdiq — yangi cookie'lar, kirish ochiladi
    const v = await http({
      method: 'POST',
      url: '/auth/mfa/verify',
      cookies: jar,
      headers: cookieHdr,
      payload: { code: recovery },
    });
    expect(v.statusCode).toBe(200);
    expect(v.json()).toMatchObject({
      mfaRequired: false,
      tokens: null,
      transport: 'cookie',
      user: { id: userId },
    });
    const jar2 = { ...jar, ...Object.fromEntries(v.cookies.map((c) => [c.name, c.value])) };
    expect(jar2.zv_at).not.toBe(jar.zv_at);
    expect(
      (
        await http({
          method: 'GET',
          url: '/me/playlists',
          cookies: jar2,
          headers: { 'x-auth-transport': 'cookie' },
        })
      ).statusCode,
    ).toBe(200);
    expect(await prisma.mfaRecoveryCode.count({ where: { userId, usedAt: { not: null } } })).toBe(
      1,
    );

    // 5) Yangi kirish: ishlatilgan tiklash kodi qayta ishlamaydi; TOTP ishlaydi
    await flushRedis();
    const again = await phoneLogin(phone, { 'x-auth-transport': 'cookie' });
    const jar3 = Object.fromEntries(again.cookies.map((c) => [c.name, c.value]));
    const h3 = { 'x-auth-transport': 'cookie', 'x-csrf-token': jar3.zv_csrf };
    expect(
      (
        await http({
          method: 'POST',
          url: '/auth/mfa/verify',
          cookies: jar3,
          headers: h3,
          payload: { code: recovery },
        })
      ).json().code,
    ).toBe('MFA_INVALID_CODE');
    const t = await http({
      method: 'POST',
      url: '/auth/mfa/verify',
      cookies: jar3,
      headers: h3,
      payload: { code: authenticator.generate(secret) },
    });
    expect(t.json()).toMatchObject({ mfaRequired: false });
    const jar4 = { ...jar3, ...Object.fromEntries(t.cookies.map((c) => [c.name, c.value])) };
    expect(
      (
        await http({
          method: 'GET',
          url: '/me/playlists',
          cookies: jar4,
          headers: { 'x-auth-transport': 'cookie' },
        })
      ).statusCode,
    ).toBe(200);
  });

  it('health, metrics va xato formati', async () => {
    // L3: ommaviy /health faqat holat; tafsilotlar /health/details (metrics kabi himoyalangan).
    const h = await http({ method: 'GET', url: '/health' });
    expect(h.statusCode).toBe(200);
    expect(h.json()).toEqual({ status: 'ok' });
    const d = await http({ method: 'GET', url: '/health/details' });
    expect(d.statusCode).toBe(200);
    expect(d.json()).toMatchObject({
      status: 'ok',
      checks: { database: { ok: true }, redis: { ok: true } },
    });
    expect(
      (
        await http({
          method: 'GET',
          url: '/health/details',
          headers: { 'x-forwarded-for': '1.2.3.4' },
        })
      ).statusCode,
    ).toBe(404);
    const nf = await http({ method: 'GET', url: '/does-not-exist' });
    expect(nf.statusCode).toBe(404);
    expect(nf.json()).toMatchObject({ statusCode: 404, code: 'NOT_FOUND' });

    const m = await http({ method: 'GET', url: '/metrics' });
    expect(m.statusCode).toBe(200);
    const text = (m as unknown as { body: string }).body;
    expect(text).toContain('http_request_duration_seconds_bucket');
    expect(text).toContain('route="/health"');
    expect(text).toContain('process_cpu_user_seconds_total');
    // L7: Turnstile o'chiq — metrika 0 (productionda alert).
    expect(text).toMatch(/zornavo_turnstile_enabled\{[^}]*\} 0/);
    // Proksi (Traefik/Cloudflare) orqali kelgan so'rovga yopiq
    expect(
      (await http({ method: 'GET', url: '/metrics', headers: { 'cf-connecting-ip': '1.2.3.4' } }))
        .statusCode,
    ).toBe(404);
    expect(
      (await http({ method: 'GET', url: '/metrics', headers: { 'x-forwarded-for': '1.2.3.4' } }))
        .statusCode,
    ).toBe(404);
  });
});
