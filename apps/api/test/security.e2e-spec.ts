/**
 * Xavfsizlik auditi bo'yicha regression testlar (C1, H2, M1, M3, M4, M6, L1, L6, L7).
 * Har bir test audit topilmasini (PoC) takrorlaydi va endi hujumchi uchun muvaffaqiyatsiz bo'lishini tekshiradi.
 */
import { after, before, beforeEach, describe, it } from 'node:test';
import { createHash, createHmac } from 'node:crypto';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { AUTH_COOKIES, AUTH_HEADERS } from '@zornavo/shared';
import { authenticator } from 'otplib';
import { FieldEncryptionService } from '../src/common/security/field-encryption.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { SettingsService } from '../src/settings/settings.service';
import { UsersService } from '../src/users/users.service';
import { bootApp, flushRedis, injector, lastOtp, resetDb, verifyEmail, type Inject } from './utils';

const BOT = '123456:TEST-BOT-TOKEN';
const nextTotp = (secret: string) =>
  authenticator.clone({ epoch: Date.now() + 30_000 }).generate(secret);
const bearer = (t: string) => ({ authorization: `Bearer ${t}` });
/** Har telefon o'z IP'sidan: IP bo'yicha OTP/throttle cheklovlari testlar orasida aralashmasin. */
const ipFor = (phone: string) => `10.77.${Number(phone.slice(-4, -2))}.${Number(phone.slice(-2))}`;

function telegramPayload(id: number, authDate = Math.floor(Date.now() / 1000)) {
  const data: Record<string, string | number> = { id, first_name: 'Tg', auth_date: authDate };
  const check = Object.keys(data)
    .sort()
    .map((k) => `${k}=${data[k]}`)
    .join('\n');
  return {
    ...data,
    hash: createHmac('sha256', createHash('sha256').update(BOT).digest())
      .update(check)
      .digest('hex'),
  };
}

describe('Xavfsizlik regression (audit)', () => {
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

  beforeEach(async () => {
    await flushRedis();
  });

  async function phoneLogin(phone: string, headers: Record<string, string> = {}) {
    const remoteAddress = ipFor(phone);
    const r = await http({
      method: 'POST',
      url: '/auth/phone/request',
      payload: { phone },
      headers,
      remoteAddress,
    });
    expect(r.statusCode).toBe(200);
    return http({
      method: 'POST',
      url: '/auth/phone/verify',
      payload: { phone, code: lastOtp(app, phone) },
      headers,
      remoteAddress,
    });
  }

  async function smsStepUp(phone: string, accessToken: string) {
    const remoteAddress = ipFor(phone);
    await flushRedis(); // telefon bo'yicha daqiqalik OTP cheklovi
    expect(
      (
        await http({
          method: 'POST',
          url: '/auth/step-up/sms',
          headers: bearer(accessToken),
          remoteAddress,
        })
      ).statusCode,
    ).toBe(200);
    return http({
      method: 'POST',
      url: '/auth/step-up',
      headers: bearer(accessToken),
      payload: { method: 'sms', code: lastOtp(app, phone) },
      remoteAddress,
    });
  }

  async function grant(userId: string, ...codes: string[]) {
    await prisma.userRole.upsert({
      where: { userId_role: { userId, role: 'staff' } },
      create: { userId, role: 'staff' },
      update: {},
    });
    const role = await prisma.adminRole.create({
      data: { code: `r-${userId.slice(-12)}-${codes.length}`, name: 'Test' },
    });
    for (const code of codes) {
      const perm = await prisma.permission.upsert({
        where: { code },
        create: { code, group: 'test' },
        update: {},
      });
      await prisma.rolePermission.create({ data: { adminRoleId: role.id, permissionId: perm.id } });
    }
    await prisma.adminRoleAssignment.create({ data: { userId, adminRoleId: role.id } });
  }

  /** Tayyor TOTP omilli xodim: kirish → 2FA tasdiqlangan sessiya (verify reauthenticatedAt'ni ham yangilaydi). */
  async function makeAdmin(phone: string, ...perms: string[]) {
    const login = (await phoneLogin(phone)).json();
    const userId: string = login.user.id;
    await grant(userId, ...perms);
    const secret = authenticator.generateSecret(20);
    const factor = await prisma.mfaFactor.create({
      data: { userId, type: 'totp', label: 'Authenticator', verifiedAt: new Date() },
    });
    await prisma.mfaFactor.update({
      where: { id: factor.id },
      data: { secretEnc: app.get(FieldEncryptionService).encrypt(secret, factor.id) },
    });
    await prisma.user.update({ where: { id: userId }, data: { mfaEnabled: true } });
    const refreshed = (
      await http({
        method: 'POST',
        url: '/auth/refresh',
        payload: { refreshToken: login.tokens.refreshToken },
      })
    ).json();
    const v = await http({
      method: 'POST',
      url: '/auth/mfa/verify',
      headers: bearer(refreshed.tokens.accessToken),
      payload: { code: authenticator.generate(secret) },
    });
    expect(v.statusCode).toBe(200);
    expect(v.json().mfaRequired).toBe(false);
    return {
      userId,
      secret,
      factorId: factor.id,
      at: v.json().tokens.accessToken as string,
      rt: v.json().tokens.refreshToken as string,
    };
  }

  // ------------------------------------------------------------------ C1

  it("C1: faqat birinchi omilga ega hujumchi o'z authenticator'ini ro'yxatdan o'tkazib 2FA'ni chetlab o'tolmaydi", async () => {
    const phone = '+998902000101';
    const victim = await makeAdmin(phone, 'settings.manage');

    // Hujumchi: faqat SMS (SIM swap / o'g'irlangan OTP). Yangi sessiya, mfa=false.
    await flushRedis();
    const a = (await phoneLogin(phone)).json();
    expect(a.mfaRequired).toBe(true);
    const at = a.tokens.accessToken;
    expect(
      (await http({ method: 'GET', url: '/admin/settings', headers: bearer(at) })).json().code,
    ).toBe('MFA_REQUIRED');

    // PoC qadamlari: setup + confirm — endi rad etiladi.
    const setup = await http({ method: 'POST', url: '/auth/mfa/totp/setup', headers: bearer(at) });
    expect(setup.statusCode).toBe(403);
    expect(setup.json().code).toBe('MFA_REQUIRED');
    const confirm = await http({
      method: 'POST',
      url: '/auth/mfa/totp/confirm',
      headers: bearer(at),
      payload: { code: '123456' },
    });
    expect(confirm.statusCode).toBe(403);
    expect(confirm.json().code).toBe('MFA_REQUIRED');
    // SMS bilan step-up ham 2FA o'rnini bosmaydi (SEC2-01 dan beri 2FA tasdiqlanmagan sessiya step-up'ga umuman kira olmaydi).
    await flushRedis();
    const suSms = await http({
      method: 'POST',
      url: '/auth/step-up/sms',
      headers: bearer(at),
      remoteAddress: ipFor(phone),
    });
    expect(suSms.json().code).toBe('MFA_REQUIRED');
    const su = await http({
      method: 'POST',
      url: '/auth/step-up',
      headers: bearer(at),
      payload: { method: 'sms', code: '123456' },
      remoteAddress: ipFor(phone),
    });
    expect(su.json().code).toBe('MFA_REQUIRED');
    // Hatto step-up vaqti qo'lda yangilansa ham — sessiya 2FA bilan tasdiqlanmagan.
    await prisma.session.update({
      where: {
        id: (
          await prisma.session.findFirstOrThrow({
            where: { userId: victim.userId },
            orderBy: { createdAt: 'desc' },
          })
        ).id,
      },
      data: { reauthenticatedAt: new Date() },
    });
    expect(
      (await http({ method: 'POST', url: '/auth/mfa/totp/setup', headers: bearer(at) })).json()
        .code,
    ).toBe('MFA_REQUIRED');

    // Jabrlanuvchi omili joyida, hujumchi hech qanday omil qo'sha olmadi.
    expect(await prisma.mfaFactor.findUnique({ where: { id: victim.factorId } })).not.toBeNull();
    expect(await prisma.mfaFactor.count({ where: { userId: victim.userId } })).toBe(1);
    const put = await http({
      method: 'PUT',
      url: '/admin/settings/otp_captcha_mode',
      headers: bearer(at),
      payload: { value: 'off' },
    });
    expect(put.json().code).toBe('MFA_REQUIRED');
  });

  it('C1: omilni almashtirish faqat 2FA sessiya + step-up bilan; boshqa sessiyalar bekor, audit + bildirishnoma', async () => {
    const phone = '+998902000102';
    const admin = await makeAdmin(phone, 'settings.manage');
    // Ikkinchi qurilmadagi sessiya
    await flushRedis();
    const other = (await phoneLogin(phone)).json();

    // step-up eskirgan → rad
    await prisma.session.updateMany({
      where: { userId: admin.userId },
      data: { reauthenticatedAt: new Date(Date.now() - 3600_000) },
    });
    expect(
      (
        await http({ method: 'POST', url: '/auth/mfa/totp/setup', headers: bearer(admin.at) })
      ).json().code,
    ).toBe('STEP_UP_REQUIRED');
    // TOTP bilan step-up → ruxsat
    const su = await http({
      method: 'POST',
      url: '/auth/step-up',
      headers: bearer(admin.at),
      payload: { method: 'totp', code: nextTotp(admin.secret) },
    });
    expect(su.statusCode).toBe(200);
    const setup = (
      await http({ method: 'POST', url: '/auth/mfa/totp/setup', headers: bearer(admin.at) })
    ).json();
    const c = await http({
      method: 'POST',
      url: '/auth/mfa/totp/confirm',
      headers: bearer(admin.at),
      payload: { code: authenticator.generate(setup.secret) },
    });
    expect(c.statusCode).toBe(200);
    expect(c.json().auth.mfaRequired).toBe(false); // sessiya avvaldan 2FA bilan — holat o'zgarmadi
    expect(await prisma.mfaFactor.findUnique({ where: { id: admin.factorId } })).toBeNull();
    expect(
      await prisma.mfaFactor.count({ where: { userId: admin.userId, verifiedAt: { not: null } } }),
    ).toBe(1);
    expect(
      (await http({ method: 'GET', url: '/me', headers: bearer(other.tokens.accessToken) }))
        .statusCode,
    ).toBe(401);

    await new Promise((r) => setTimeout(r, 50));
    expect(
      await prisma.auditLog.count({
        where: { action: 'auth.mfa.replace', entityId: admin.userId },
      }),
    ).toBe(1);
    expect(
      await prisma.notification.count({
        where: { userId: admin.userId, titleKey: 'notifications.security.mfa_replaced' },
      }),
    ).toBe(1);
  });

  it("C1: 2FA'siz xodim birinchi omilni faqat admin bergan bir martalik token bilan yoqadi; sessiya ko'tarilmaydi", async () => {
    const admin = await makeAdmin('+998902000103', 'admins.manage', 'settings.manage');
    const phone = '+998902000104';
    await flushRedis();
    const staff = (await phoneLogin(phone)).json();
    await grant(staff.user.id, 'settings.manage');
    const st = (
      await http({
        method: 'POST',
        url: '/auth/refresh',
        payload: { refreshToken: staff.tokens.refreshToken },
      })
    ).json().tokens.accessToken;

    // Bootstrap tugagan (adminda 2FA bor): tokensiz — rad, hatto step-up bilan ham.
    expect(
      (await http({ method: 'POST', url: '/auth/mfa/totp/setup', headers: bearer(st) })).json()
        .code,
    ).toBe('MFA_ENROLMENT_TOKEN_REQUIRED');
    expect((await smsStepUp(phone, st)).statusCode).toBe(200);
    expect(
      (await http({ method: 'POST', url: '/auth/mfa/totp/setup', headers: bearer(st) })).json()
        .code,
    ).toBe('MFA_ENROLMENT_TOKEN_REQUIRED');
    expect(
      (
        await http({
          method: 'POST',
          url: '/auth/mfa/totp/setup',
          headers: bearer(st),
          payload: { enrolmentToken: 'x'.repeat(43) },
        })
      ).json().code,
    ).toBe('MFA_ENROLMENT_TOKEN_INVALID');

    // Admin o'ziga token bera olmaydi; xodimga — beradi.
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/users/${admin.userId}/mfa-enrolment-token`,
          headers: bearer(admin.at),
        })
      ).json().code,
    ).toBe('FOUR_EYES_SELF');
    const issued = await http({
      method: 'POST',
      url: `/admin/users/${staff.user.id}/mfa-enrolment-token`,
      headers: bearer(admin.at),
    });
    expect(issued.statusCode).toBe(200);
    const { token } = issued.json();

    const setup = await http({
      method: 'POST',
      url: '/auth/mfa/totp/setup',
      headers: bearer(st),
      payload: { enrolmentToken: token },
    });
    expect(setup.statusCode).toBe(200);
    const c = await http({
      method: 'POST',
      url: '/auth/mfa/totp/confirm',
      headers: bearer(st),
      payload: { code: authenticator.generate(setup.json().secret), enrolmentToken: token },
    });
    expect(c.statusCode).toBe(200);
    expect(c.json().auth.mfaRequired).toBe(true);
    const st2 = c.json().auth.tokens.accessToken;
    expect(
      (await http({ method: 'GET', url: '/admin/settings', headers: bearer(st2) })).json().code,
    ).toBe('MFA_REQUIRED');
    const v = await http({
      method: 'POST',
      url: '/auth/mfa/verify',
      headers: bearer(st2),
      payload: { code: nextTotp(setup.json().secret) },
    });
    expect(
      (
        await http({
          method: 'GET',
          url: '/admin/settings',
          headers: bearer(v.json().tokens.accessToken),
        })
      ).statusCode,
    ).toBe(200);
    // Token bir martalik
    expect(
      await prisma.auditLog.count({
        where: { action: 'auth.mfa.enable', entityId: staff.user.id },
      }),
    ).toBe(1);
    expect(
      await prisma.notification.count({
        where: {
          userId: staff.user.id,
          titleKey: 'notifications.security.mfa_enrolment_token_issued',
        },
      }),
    ).toBe(1);
  });

  // ------------------------------------------------------------------ H2 + L6

  it("H2: kirish usulini bog'lash step-up talab qiladi, OTP so'ragan foydalanuvchiga bog'langan; L6: Telegram replay/eskirgan", async () => {
    const phoneA = '+998902000201';
    const a = (await phoneLogin(phoneA)).json();
    const atA = a.tokens.accessToken;

    // PoC: step-up'siz Telegram bog'lash — endi rad.
    const tg = telegramPayload(777001);
    const noStep = await http({
      method: 'POST',
      url: '/auth/link/telegram',
      headers: bearer(atA),
      payload: tg,
    });
    expect(noStep.json().code).toBe('STEP_UP_REQUIRED');
    expect(
      (
        await http({
          method: 'POST',
          url: '/auth/link/phone/request',
          headers: bearer(atA),
          payload: { phone: '+998902000299' },
        })
      ).json().code,
    ).toBe('STEP_UP_REQUIRED');
    expect(
      (
        await http({
          method: 'POST',
          url: '/auth/link/google',
          headers: bearer(atA),
          payload: { idToken: 'x'.repeat(20) },
        })
      ).json().code,
    ).toBe('STEP_UP_REQUIRED');

    expect((await smsStepUp(phoneA, atA)).statusCode).toBe(200);
    const linked = await http({
      method: 'POST',
      url: '/auth/link/telegram',
      headers: bearer(atA),
      payload: tg,
    });
    expect(linked.statusCode).toBe(200);
    expect(
      await prisma.notification.count({
        where: { userId: a.user.id, titleKey: 'notifications.security.login_method_linked' },
      }),
    ).toBe(1);
    // L6: xuddi shu imzolangan ma'lumotni qayta ishlatish (login'da) — rad.
    expect((await http({ method: 'POST', url: '/auth/telegram', payload: tg })).json().code).toBe(
      'TELEGRAM_AUTH_REPLAYED',
    );
    // L6: 10 daqiqadan eski
    const old = telegramPayload(777002, Math.floor(Date.now() / 1000) - 11 * 60);
    expect((await http({ method: 'POST', url: '/auth/telegram', payload: old })).json().code).toBe(
      'TELEGRAM_AUTH_EXPIRED',
    );

    // OTP bog'lash: B ning kodi A ga ishlamaydi (otp.userId === user.id).
    // B — email bilan kirgan (telefoni yo'q), parol bilan step-up.
    const creds = { email: 'link-b@example.com', password: 'Str0ngPassw0rd!' };
    await http({
      method: 'POST',
      url: '/auth/email/register',
      payload: { ...creds, displayName: 'B' },
    });
    await verifyEmail(app, creds.email);
    const b = (await http({ method: 'POST', url: '/auth/email/login', payload: creds })).json();
    expect(
      (
        await http({
          method: 'POST',
          url: '/auth/step-up',
          headers: bearer(b.tokens.accessToken),
          payload: { method: 'password', password: creds.password },
        })
      ).statusCode,
    ).toBe(200);
    const target = '+998902000203';
    expect(
      (
        await http({
          method: 'POST',
          url: '/auth/link/phone/request',
          headers: bearer(b.tokens.accessToken),
          payload: { phone: target },
          remoteAddress: '10.88.0.2',
        })
      ).statusCode,
    ).toBe(200);
    const code = lastOtp(app, target);
    const stolen = await http({
      method: 'POST',
      url: '/auth/link/phone/verify',
      headers: bearer(atA),
      payload: { phone: target, code },
    });
    expect(stolen.json().code).toBe('OTP_EXPIRED');
    const own = await http({
      method: 'POST',
      url: '/auth/link/phone/verify',
      headers: bearer(b.tokens.accessToken),
      payload: { phone: target, code },
    });
    expect(own.statusCode).toBe(200);

    // 2FA yoqilgan foydalanuvchi: step-up bo'lsa ham 2FA tasdiqlanmagan sessiyada bog'lab bo'lmaydi.
    await prisma.user.update({ where: { id: a.user.id }, data: { mfaEnabled: true } });
    await prisma.session.updateMany({
      where: { userId: a.user.id },
      data: { reauthenticatedAt: new Date(), mfaVerifiedAt: null },
    });
    expect(
      (
        await http({
          method: 'POST',
          url: '/auth/link/telegram',
          headers: bearer(atA),
          payload: telegramPayload(777003),
        })
      ).json().code,
    ).toBe('MFA_REQUIRED');
  });

  // ------------------------------------------------------------------ M3

  it("M3: sezgir sozlama to'rt ko'z orqali (so'rovchi ≠ tasdiqlovchi); sms_daily_budget=0 — SMS yuborilmaydi", async () => {
    const a1 = await makeAdmin('+998902000301', 'settings.manage');
    const a2 = await makeAdmin('+998902000302', 'settings.manage');

    const req = await http({
      method: 'PUT',
      url: '/admin/settings/sms_daily_budget',
      headers: bearer(a1.at),
      payload: { value: 0, reason: 'favqulodda' },
    });
    expect(req.statusCode).toBe(202);
    const ar = req.json().approvalRequest;
    expect(ar).toMatchObject({
      action: 'settings.update',
      entityId: 'sms_daily_budget',
      status: 'pending',
      requestedBy: a1.userId,
      payload: { value: 0 },
    });
    expect(
      (await http({ method: 'GET', url: '/admin/settings', headers: bearer(a1.at) })).json()
        .sms_daily_budget,
    ).toBe(5000);

    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/approval-requests/${ar.id}/approve`,
          headers: bearer(a1.at),
        })
      ).json().code,
    ).toBe('FOUR_EYES_SELF');
    // DB CHECK ham himoya qiladi
    await expect(
      prisma.approvalRequest.update({ where: { id: ar.id }, data: { approvedById: a1.userId } }),
    ).rejects.toThrow();

    const list = await http({
      method: 'GET',
      url: '/admin/approval-requests?status=pending',
      headers: bearer(a2.at),
    });
    expect(list.json().map((x: { id: string }) => x.id)).toContain(ar.id);
    const ok = await http({
      method: 'POST',
      url: `/admin/approval-requests/${ar.id}/approve`,
      headers: bearer(a2.at),
      payload: { note: 'ok' },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({ status: 'executed', decidedBy: a2.userId });
    expect(
      (await http({ method: 'GET', url: '/admin/settings', headers: bearer(a1.at) })).json()
        .sms_daily_budget,
    ).toBe(0);
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/approval-requests/${ar.id}/approve`,
          headers: bearer(a2.at),
        })
      ).json().code,
    ).toBe('APPROVAL_NOT_PENDING');

    // budjet 0 → SMS yuborilmaydi
    const sms = await http({
      method: 'POST',
      url: '/auth/phone/request',
      payload: { phone: '+998902000399' },
      remoteAddress: '10.88.3.99',
    });
    expect(sms.statusCode).toBe(503);
    expect(sms.json().code).toBe('SMS_BUDGET_EXCEEDED');

    // Rad etish
    const r2 = (
      await http({
        method: 'PUT',
        url: '/admin/settings/otp_captcha_mode',
        headers: bearer(a1.at),
        payload: { value: 'off' },
      })
    ).json().approvalRequest;
    const rej = await http({
      method: 'POST',
      url: `/admin/approval-requests/${r2.id}/reject`,
      headers: bearer(a2.at),
    });
    expect(rej.json().status).toBe('rejected');
    expect(
      (await http({ method: 'GET', url: '/admin/settings', headers: bearer(a1.at) })).json()
        .otp_captcha_mode,
    ).toBe('auto');

    // Chegaradan tashqari qiymat so'rov bosqichida rad
    const bad = await http({
      method: 'PUT',
      url: '/admin/settings/otp_limits',
      headers: bearer(a1.at),
      payload: {
        value: {
          perPhonePerMinute: 1000,
          perPhonePerHour: 1000,
          perPhonePerDay: 1000,
          perIpPerHour: 100000,
          perDevicePerHour: 1000,
          maxAttempts: 10,
          ttlSeconds: 900,
        },
      },
    });
    expect(bad.json().code).toBe('INVALID_SETTING_VALUE');

    await app.get(SettingsService).set('sms_daily_budget', 5000);
  });

  // ------------------------------------------------------------------ M4 + M1

  it("M4: CSRF tokeni sessiyaga bog'langan — boshqa sessiya/subdomendan tashlangan cookie ishlamaydi; M1: nomlar shared'dan", async () => {
    const cookieHdr = { [AUTH_HEADERS.transport]: 'cookie' };
    const a = await phoneLogin('+998902000401', cookieHdr);
    const b = await phoneLogin('+998902000402', cookieHdr);
    const jarA = Object.fromEntries(a.cookies.map((c) => [c.name, c.value]));
    const jarB = Object.fromEntries(b.cookies.map((c) => [c.name, c.value]));
    expect(Object.keys(jarA).sort()).toEqual(
      [AUTH_COOKIES.access, AUTH_COOKIES.csrf, AUTH_COOKIES.refresh].sort(),
    );
    expect(jarA[AUTH_COOKIES.csrf]).toBe(a.json().csrfToken);
    expect(jarA[AUTH_COOKIES.csrf]).not.toBe(jarB[AUTH_COOKIES.csrf]);

    // Hujumchi o'z CSRF qiymatini (yoki boshqa sessiyanikini) cookie + sarlavhaga qo'yadi → rad.
    for (const forged of ['attacker-chosen-value', jarB[AUTH_COOKIES.csrf]]) {
      const res = await http({
        method: 'PATCH',
        url: '/me',
        cookies: { ...jarA, [AUTH_COOKIES.csrf]: forged },
        headers: { [AUTH_HEADERS.csrf]: forged },
        payload: { locale: 'en' },
      });
      expect(res.statusCode).toBe(403);
      expect(res.json().code).toBe('CSRF_INVALID');
      const rf = await http({
        method: 'POST',
        url: '/auth/refresh',
        cookies: {
          [AUTH_COOKIES.refresh]: jarA[AUTH_COOKIES.refresh],
          [AUTH_COOKIES.csrf]: forged,
        },
        headers: { [AUTH_HEADERS.csrf]: forged },
      });
      expect(rf.statusCode).toBe(403);
    }
    const ok = await http({
      method: 'PATCH',
      url: '/me',
      cookies: jarA,
      headers: { [AUTH_HEADERS.csrf]: jarA[AUTH_COOKIES.csrf] },
      payload: { locale: 'en' },
    });
    expect(ok.statusCode).toBe(200);
    // Refresh'dan keyin ham token o'zgarmaydi (sessiya bir xil).
    const r = await http({
      method: 'POST',
      url: '/auth/refresh',
      cookies: {
        [AUTH_COOKIES.refresh]: jarA[AUTH_COOKIES.refresh],
        [AUTH_COOKIES.csrf]: jarA[AUTH_COOKIES.csrf],
      },
      headers: { [AUTH_HEADERS.csrf]: jarA[AUTH_COOKIES.csrf] },
    });
    expect(r.statusCode).toBe(200);
    expect(r.json().csrfToken).toBe(jarA[AUTH_COOKIES.csrf]);
  });

  // ------------------------------------------------------------------ M6

  it("M6: blok/ban/o'chirishdan keyin access token darhol rad etiladi (tokenVersion, Redis kesh + DB fallback)", async () => {
    const admin = await makeAdmin('+998902000501', 'users.block');
    const u1 = (await phoneLogin('+998902000502')).json();
    const u2 = (await phoneLogin('+998902000503')).json();
    const u3 = (await phoneLogin('+998902000504')).json();
    for (const u of [u1, u2, u3])
      expect(
        (await http({ method: 'GET', url: '/me', headers: bearer(u.tokens.accessToken) }))
          .statusCode,
      ).toBe(200);

    // Muddatsiz to'liq ban (blok): `days = 0`.
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/users/${u1.user.id}/ban`,
          headers: bearer(admin.at),
          payload: { reason: 'firibgarlik', days: 0 },
        })
      ).statusCode,
    ).toBe(201);
    expect(
      (await http({ method: 'GET', url: '/me', headers: bearer(u1.tokens.accessToken) }))
        .statusCode,
    ).toBe(401);
    expect(
      (
        await http({
          method: 'POST',
          url: '/auth/refresh',
          payload: { refreshToken: u1.tokens.refreshToken },
        })
      ).statusCode,
    ).toBe(401);

    // Muddatli to'liq ban ham tokenlarni darhol bekor qiladi.
    const ban = await http({
      method: 'POST',
      url: `/admin/users/${u2.user.id}/ban`,
      headers: bearer(admin.at),
      payload: { scope: 'full', reason: 'spam spam', days: 7 },
    });
    expect(ban.statusCode).toBe(201);
    expect(
      (await http({ method: 'GET', url: '/me', headers: bearer(u2.tokens.accessToken) }))
        .statusCode,
    ).toBe(401);

    await app.get(UsersService).anonymize(u3.user.id);
    expect(
      (await http({ method: 'GET', url: '/me', headers: bearer(u3.tokens.accessToken) }))
        .statusCode,
    ).toBe(401);

    // Redis kesh yo'q (flush) va sessiya belgisi yo'q: tokenVersion DB'dan o'qiladi.
    const u4 = (await phoneLogin('+998902000505')).json();
    await flushRedis();
    await prisma.user.update({
      where: { id: u4.user.id },
      data: { tokenVersion: { increment: 1 } },
    });
    expect(
      (await http({ method: 'GET', url: '/me', headers: bearer(u4.tokens.accessToken) }))
        .statusCode,
    ).toBe(401);
  });

  // ------------------------------------------------------------------ L1

  it("L1: noma'lum email / noto'g'ri parol / bloklangan — bir xil javob; begona IP egasini bloklay olmaydi", async () => {
    const email = 'victim@example.com';
    const password = 'Str0ngPassw0rd!';
    expect(
      (
        await http({
          method: 'POST',
          url: '/auth/email/register',
          payload: { email, password, displayName: 'V' },
        })
      ).statusCode,
    ).toBe(202);
    await verifyEmail(app, email);
    const dup = await http({
      method: 'POST',
      url: '/auth/email/register',
      payload: { email, password: 'other-pass-123', displayName: 'X' },
    });
    expect(dup.statusCode).toBe(202);
    const owner = await prisma.authIdentity.findFirstOrThrow({ where: { providerUserId: email } });
    expect(
      await prisma.notification.count({
        where: {
          userId: owner.userId,
          titleKey: 'notifications.security.register_attempt_existing_email',
        },
      }),
    ).toBe(1);

    const attacker = '203.0.113.66';
    const unknown = await http({
      method: 'POST',
      url: '/auth/email/login',
      payload: { email: 'ghost@example.com', password: 'x' },
      remoteAddress: attacker,
    });
    for (let i = 0; i < 6; i++) {
      const wrong = await http({
        method: 'POST',
        url: '/auth/email/login',
        payload: { email, password: 'wrong' },
        remoteAddress: attacker,
      });
      expect(wrong.statusCode).toBe(401);
      expect(wrong.json()).toEqual(unknown.json());
    }
    // Hujumchi IP'sidan bloklangan — to'g'ri parol bilan ham bir xil javob (holat oshkor bo'lmaydi).
    const locked = await http({
      method: 'POST',
      url: '/auth/email/login',
      payload: { email, password },
      remoteAddress: attacker,
    });
    expect(locked.statusCode).toBe(401);
    expect(locked.json()).toEqual(unknown.json());
    expect(locked.json().code).toBe('INVALID_CREDENTIALS');
    // Egasi o'z IP'sidan bemalol kiradi (lockout DoS yo'q).
    expect(
      (
        await http({
          method: 'POST',
          url: '/auth/email/login',
          payload: { email, password },
          remoteAddress: '198.51.100.7',
        })
      ).statusCode,
    ).toBe(200);
  });

  // ------------------------------------------------------------------ L7

  it("L7: X-Device-Id tashlab yuborilsa bloklangan qurilma chetlab o'tilmaydi", async () => {
    const phone = '+998902000701';
    const dev = { [AUTH_HEADERS.deviceId]: 'device-blocked-0001' };
    const first = (await phoneLogin(phone, dev)).json();
    await prisma.device.updateMany({
      where: { userId: first.user.id },
      data: { blockedAt: new Date() },
    });
    await flushRedis();
    // Shu qurilma ID bilan — SMS ham yuborilmaydi
    const r = await http({
      method: 'POST',
      url: '/auth/phone/request',
      payload: { phone },
      headers: dev,
      remoteAddress: ipFor(phone),
    });
    expect(r.json().code).toBe('DEVICE_BLOCKED');
    // Sarlavhasiz — qurilma noma'lum, blokli akkaunt uchun identifikator talab qilinadi
    const noHeader = await phoneLogin(phone);
    expect(noHeader.statusCode).toBe(403);
    expect(noHeader.json().code).toBe('DEVICE_ID_REQUIRED');
  });
});
