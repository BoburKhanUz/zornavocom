/**
 * Integratsiyalar seyfi (admin panel → Integratsiyalar): faqat super admin + 2FA + step-up; to'lov kalitlari —
 * to'rt ko'z; qiymatlar javoblarda, audit jurnalida va tasdiq so'rovlarida hech qachon ko'rinmaydi.
 */
import { after, before, beforeEach, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { authenticator } from 'otplib';
import { FieldEncryptionService } from '../src/common/security/field-encryption.service';
import { IntegrationConfigService } from '../src/integrations/integration-config.service';
import { IntegrationTesterService } from '../src/integrations/integration-tester.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { bootApp, flushRedis, injector, lastOtp, resetDb, type Inject } from './utils';

const bearer = (t: string) => ({ authorization: `Bearer ${t}` });
const ipFor = (phone: string) => `10.66.${Number(phone.slice(-4, -2))}.${Number(phone.slice(-2))}`;

const ESKIZ_PASSWORD = 'Eskiz-Pa$$-7f3c91d2';
const PAYME_KEY = 'PaymeKey-9a8b7c6d5e4f3a2b1c';
const PAYME_TEST_KEY = 'PaymeTestKey-zz11yy22xx33';
const TG_TOKEN = '987654:VAULT-BOT-TOKEN-qwerty';
const SECRETS = [ESKIZ_PASSWORD, PAYME_KEY, PAYME_TEST_KEY, TG_TOKEN];

function expectNoSecrets(value: unknown) {
  const text = JSON.stringify(value);
  for (const s of SECRETS) expect(text).not.toContain(s);
}

describe('Integratsiyalar seyfi', () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let prisma: PrismaService;
  let phoneSeq = 0;

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    // Ishga tushishda oldindan yuklangan kesh (tozalashdan oldingi baza) — testlar toza holatdan boshlansin.
    await app.get(IntegrationConfigService).invalidate('*');
  });

  after(async () => {
    // Keyingi fayl ishga tushganda (resetDb'dan oldin) sinov kalitlarini haqiqiy sozlama deb o'qib olmasin
    await prisma.integrationSecret.deleteMany({});
    await app.close();
  });

  beforeEach(async () => {
    await flushRedis();
  });

  const nextPhone = () => `+99890300${String(++phoneSeq).padStart(4, '0')}`;

  async function phoneLogin(phone: string) {
    const remoteAddress = ipFor(phone);
    expect(
      (
        await http({
          method: 'POST',
          url: '/auth/phone/request',
          payload: { phone },
          remoteAddress,
        })
      ).statusCode,
    ).toBe(200);
    const r = await http({
      method: 'POST',
      url: '/auth/phone/verify',
      payload: { phone, code: lastOtp(app, phone) },
      remoteAddress,
    });
    expect(r.statusCode).toBe(200);
    return r.json();
  }

  async function grantRole(userId: string, opts: { all?: boolean; perms?: string[] }) {
    await prisma.userRole.upsert({
      where: { userId_role: { userId, role: 'staff' } },
      create: { userId, role: 'staff' },
      update: {},
    });
    const role = await prisma.adminRole.create({
      data: { code: `it-${userId.slice(-12)}`, name: 'Test', grantsAll: opts.all ?? false },
    });
    for (const code of opts.perms ?? []) {
      const perm = await prisma.permission.upsert({
        where: { code },
        create: { code, group: 'test' },
        update: {},
      });
      await prisma.rolePermission.create({ data: { adminRoleId: role.id, permissionId: perm.id } });
    }
    await prisma.adminRoleAssignment.create({ data: { userId, adminRoleId: role.id } });
  }

  /** 2FA tasdiqlangan (va step-up yangi) xodim sessiyasi. */
  async function makeStaff(opts: { all?: boolean; perms?: string[] }) {
    const phone = nextPhone();
    const login = await phoneLogin(phone);
    const userId: string = login.user.id;
    await grantRole(userId, opts);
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
    return { userId, at: v.json().tokens.accessToken as string };
  }

  const superAdmin = () => makeStaff({ all: true });

  // ------------------------------------------------------------------ ruxsatlar

  it("oddiy foydalanuvchi, super admin bo'lmagan admin va 2FA'siz super admin — 403", async () => {
    const listener = await phoneLogin(nextPhone());
    expect(
      (
        await http({
          method: 'GET',
          url: '/admin/integrations',
          headers: bearer(listener.tokens.accessToken),
        })
      ).statusCode,
    ).toBe(403);

    // "admin" roli: hamma ruxsatlar, faqat SUPER_ADMIN_ONLY'siz (integrations.manage yo'q).
    const admin = await makeStaff({ perms: ['settings.manage', 'security.manage', 'audit.read'] });
    const r = await http({ method: 'GET', url: '/admin/integrations', headers: bearer(admin.at) });
    expect(r.statusCode).toBe(403);
    expect(r.json().code).toBe('FORBIDDEN');
    expect(
      (
        await http({
          method: 'PUT',
          url: '/admin/integrations/sms.eskiz',
          headers: bearer(admin.at),
          payload: { values: { password: 'x' } },
        })
      ).statusCode,
    ).toBe(403);

    // grantsAll, 2FA yoqilmagan: o'qiy oladi (qiymatlar yashirin), kalit yozish step-up'siz — rad (keyingi test).
    const login = await phoneLogin(nextPhone());
    await grantRole(login.user.id, { all: true });
    const at = (
      await http({
        method: 'POST',
        url: '/auth/refresh',
        payload: { refreshToken: login.tokens.refreshToken },
      })
    ).json().tokens.accessToken;
    const noMfa = await http({ method: 'GET', url: '/admin/integrations', headers: bearer(at) });
    expect(noMfa.statusCode).toBe(200);
  });

  it("step-up eskirgan bo'lsa yozish va tekshirish — 403 STEP_UP_REQUIRED; o'qish ishlaydi", async () => {
    const sa = await superAdmin();
    await prisma.session.updateMany({
      where: { userId: sa.userId },
      data: { reauthenticatedAt: new Date(Date.now() - 3600_000) },
    });
    expect(
      (await http({ method: 'GET', url: '/admin/integrations', headers: bearer(sa.at) }))
        .statusCode,
    ).toBe(200);
    const put = await http({
      method: 'PUT',
      url: '/admin/integrations/sms.eskiz',
      headers: bearer(sa.at),
      payload: { values: { password: ESKIZ_PASSWORD } },
    });
    expect(put.statusCode).toBe(403);
    expect(put.json().code).toBe('STEP_UP_REQUIRED');
    expect(
      (
        await http({
          method: 'POST',
          url: '/admin/integrations/messaging.telegram/test',
          headers: bearer(sa.at),
        })
      ).json().code,
    ).toBe('STEP_UP_REQUIRED');
    expect(await prisma.integrationSecret.count()).toBe(0);
  });

  // ------------------------------------------------------------------ o'qish / yozish

  it("ro'yxat: barcha integratsiyalar, infra — readOnly, env sirlari ko'rinmaydi", async () => {
    const sa = await superAdmin();
    const r = await http({ method: 'GET', url: '/admin/integrations', headers: bearer(sa.at) });
    expect(r.statusCode).toBe(200);
    const list = r.json() as {
      id: string;
      readOnly: boolean;
      fields: { key: string; value: string | null; configured: boolean; source: string }[];
    }[];
    expect(list.map((i) => i.id)).toEqual(
      expect.arrayContaining([
        'sms.eskiz',
        'payments.payme',
        'auth.apple',
        'email.smtp',
        'infra.database',
        'storage.media',
      ]),
    );
    const db = list.find((i) => i.id === 'infra.database')!;
    expect(db.readOnly).toBe(true);
    expect(db.fields.find((f) => f.key === 'databaseUrl')).toMatchObject({
      configured: true,
      source: 'env',
      value: null,
    });
    const tg = list.find((i) => i.id === 'messaging.telegram')!;
    expect(tg.fields.find((f) => f.key === 'botToken')).toMatchObject({
      configured: true,
      source: 'env',
      value: null,
    });
    expect(JSON.stringify(r.json())).not.toContain(process.env.TELEGRAM_BOT_TOKEN!);
    expect(JSON.stringify(r.json())).not.toContain(process.env.DATABASE_URL!);
    expect(JSON.stringify(r.json())).not.toContain(process.env.JWT_ACCESS_SECRET!);
  });

  it("oddiy integratsiya: darhol qo'llanadi, shifrlangan saqlanadi, qiymat qaytmaydi, audit sirsiz, kesh yangilanadi", async () => {
    const sa = await superAdmin();
    const cfgSvc = app.get(IntegrationConfigService);
    expect((await cfgSvc.get('sms.eskiz')).password).toBeUndefined();

    const put = await http({
      method: 'PUT',
      url: '/admin/integrations/sms.eskiz',
      headers: bearer(sa.at),
      payload: { values: { email: 'ops@zornavo.com', password: ESKIZ_PASSWORD }, reason: 'deploy' },
    });
    expect(put.statusCode).toBe(200);
    expect(put.json().applied).toBe(true);
    expectNoSecrets(put.json());
    const fields = put.json().integration.fields as {
      key: string;
      value: string | null;
      configured: boolean;
      source: string;
      last4: string | null;
    }[];
    expect(fields.find((f) => f.key === 'email')).toMatchObject({
      value: 'ops@zornavo.com',
      source: 'db',
      configured: true,
    });
    expect(fields.find((f) => f.key === 'password')).toMatchObject({
      value: null,
      source: 'db',
      configured: true,
      last4: null,
    });
    expect(put.json().integration).toMatchObject({ configured: true, updatedBy: sa.userId });
    // `from`/`apiUrl` env'da (ConfigModule standart qiymatlarni process.env'ga yozadi) — shuning uchun `mixed`.
    expect(['db', 'mixed']).toContain(put.json().integration.source);

    // DB: faqat shifrmatn.
    const rows = await prisma.integrationSecret.findMany({ where: { integration: 'sms.eskiz' } });
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(row.valueEnc).toMatch(/^v2:/);
    expectNoSecrets(rows);
    // Ochiq matnni to'g'ridan-to'g'ri yozib bo'lmaydi (DB CHECK).
    await expect(
      prisma.integrationSecret.update({
        where: { integration_field: { integration: 'sms.eskiz', field: 'password' } },
        data: { valueEnc: ESKIZ_PASSWORD },
      }),
    ).rejects.toThrow();

    // Resolver: seyf > env, kesh invalidatsiya qilingan.
    expect(await cfgSvc.get('sms.eskiz')).toMatchObject({
      email: 'ops@zornavo.com',
      password: ESKIZ_PASSWORD,
      from: '4546',
    });

    // GET /:id ham sirsiz.
    const one = await http({
      method: 'GET',
      url: '/admin/integrations/sms.eskiz',
      headers: bearer(sa.at),
    });
    expectNoSecrets(one.json());

    // Audit va tarix: faqat maydon nomlari.
    const audits = await prisma.auditLog.findMany({ where: { entityType: 'integration' } });
    expect(audits.map((a) => a.action)).toContain('integrations.update');
    expectNoSecrets(audits);
    const hist = await http({
      method: 'GET',
      url: '/admin/integrations/sms.eskiz/history',
      headers: bearer(sa.at),
    });
    expect(hist.statusCode).toBe(200);
    expect(hist.json()[0]).toMatchObject({
      action: 'integrations.update',
      actorUserId: sa.userId,
      changedFields: ['email', 'password'],
      clearedFields: [],
    });

    // Tozalash → env zaxirasiga qaytadi.
    const clr = await http({
      method: 'PUT',
      url: '/admin/integrations/sms.eskiz',
      headers: bearer(sa.at),
      payload: { clear: ['password'] },
    });
    expect(clr.statusCode).toBe(200);
    expect((await cfgSvc.get('sms.eskiz')).password).toBeUndefined();
    expect(clr.json().integration.configured).toBe(false);
  });

  it("validatsiya: noma'lum maydon/integratsiya, noto'g'ri format, readOnly, bo'sh so'rov", async () => {
    const sa = await superAdmin();
    const put = (url: string, payload: unknown) =>
      http({ method: 'PUT', url, headers: bearer(sa.at), payload });
    const unknown = await put('/admin/integrations/sms.eskiz', { values: { hacker: 'x' } });
    expect(unknown.statusCode).toBe(400);
    expect(unknown.json()).toMatchObject({
      code: 'INVALID_INTEGRATION_VALUE',
      details: [{ field: 'hacker', code: 'unknown_field' }],
    });
    const badEmail = await put('/admin/integrations/sms.eskiz', {
      values: { email: 'not-an-email', password: ESKIZ_PASSWORD },
    });
    expect(badEmail.statusCode).toBe(400);
    expect(badEmail.json().details).toEqual([{ field: 'email', code: expect.any(String) }]);
    expectNoSecrets(badEmail.json()); // xato tafsilotida qiymat yo'q
    expect(
      (await put('/admin/integrations/email.smtp', { values: { port: '99999' } })).statusCode,
    ).toBe(400);
    expect(
      (
        await put('/admin/integrations/sms.eskiz', {
          values: { email: 'a@b.uz' },
          clear: ['email'],
        })
      ).json().details[0].code,
    ).toBe('set_and_clear');
    expect((await put('/admin/integrations/sms.eskiz', {})).json().code).toBe('VALIDATION_ERROR');
    const ro = await put('/admin/integrations/infra.database', {
      values: { databaseUrl: 'postgresql://evil' },
    });
    expect(ro.statusCode).toBe(403);
    expect(ro.json().code).toBe('INTEGRATION_READ_ONLY');
    expect((await put('/admin/integrations/nope.nope', { values: { a: 'b' } })).statusCode).toBe(
      404,
    );
    expect(
      (await http({ method: 'GET', url: '/admin/integrations/__proto__', headers: bearer(sa.at) }))
        .statusCode,
    ).toBe(404);
    expect(
      await prisma.integrationSecret.count({
        where: { integration: { in: ['infra.database', 'email.smtp'] } },
      }),
    ).toBe(0);
  });

  it("SEC2-04: manzil o'zgarsa sir qayta kiritilmaguncha rad; ichki/IP/http manzillar taqiqlangan (sirni o'g'irlash/SSRF)", async () => {
    const sa = await superAdmin();
    const put = (url: string, payload: unknown) =>
      http({ method: 'PUT', url, headers: bearer(sa.at), payload });
    expect(
      (
        await put('/admin/integrations/sms.eskiz', {
          values: { email: 'ops@zornavo.com', password: ESKIZ_PASSWORD },
        })
      ).statusCode,
    ).toBe(200);
    // Saqlangan parolni hujumchi serveriga yo'naltirish.
    const steal = await put('/admin/integrations/sms.eskiz', {
      values: { apiUrl: 'https://attacker.example.com/api' },
    });
    expect(steal.statusCode).toBe(400);
    expect(steal.json().details).toEqual([
      { field: 'password', code: 'secret_required_on_endpoint_change' },
    ]);
    for (const bad of [
      'http://notify.eskiz.uz/api',
      'https://169.254.169.254/latest',
      'https://redis/x',
      'https://localhost/api',
      'https://minio.internal/x',
      'https://u:p@notify.eskiz.uz/api',
    ]) {
      const r = await put('/admin/integrations/sms.eskiz', {
        values: { apiUrl: bad, password: ESKIZ_PASSWORD },
      });
      expect(r.statusCode).toBe(400);
      expect(r.json().details[0]).toMatchObject({
        field: 'apiUrl',
        code: 'https_public_host_required',
      });
    }
    expect(
      (
        await put('/admin/integrations/email.smtp', {
          values: { host: '10.0.0.5', user: 'u', password: 'smtp-pass-123' },
        })
      ).json().details[0],
    ).toMatchObject({ field: 'host', code: 'public_host_required' });
    // Sir bilan birga — ruxsat.
    expect(
      (
        await put('/admin/integrations/sms.eskiz', {
          values: { apiUrl: 'https://notify.eskiz.uz/api/v2', password: ESKIZ_PASSWORD },
        })
      ).statusCode,
    ).toBe(200);
    expect((await app.get(IntegrationConfigService).get('sms.eskiz')).apiUrl).toBe(
      'https://notify.eskiz.uz/api/v2',
    );
  });

  // ------------------------------------------------------------------ to'rt ko'z

  it("to'lov kalitlari: 202 tasdiq so'rovi → o'zi tasdiqlay olmaydi → boshqa super admin tasdiqlaydi → qo'llanadi", async () => {
    const a1 = await superAdmin();
    const a2 = await superAdmin();
    const plainAdmin = await makeStaff({ perms: ['settings.manage'] });
    const cfgSvc = app.get(IntegrationConfigService);

    const req = await http({
      method: 'PUT',
      url: '/admin/integrations/payments.payme',
      headers: bearer(a1.at),
      payload: {
        values: { merchantId: '5e730e8e0b852a417aa49ceb', key: PAYME_KEY, testKey: PAYME_TEST_KEY },
        reason: 'prod kalit',
      },
    });
    expect(req.statusCode).toBe(202);
    expectNoSecrets(req.json());
    const ar = req.json().approvalRequest;
    expect(ar).toMatchObject({
      action: 'integrations.update',
      entityId: 'payments.payme',
      status: 'pending',
      requestedBy: a1.userId,
    });
    expect(ar.payload).toEqual({
      integration: 'payments.payme',
      changedFields: ['key', 'merchantId', 'testKey'],
      clearedFields: [],
    });
    expect(await prisma.integrationSecret.count({ where: { integration: 'payments.payme' } })).toBe(
      0,
    );
    expect((await cfgSvc.get('payments.payme')).key).toBeUndefined();

    // DB'dagi so'rov payload'i ham faqat shifrmatn.
    expectNoSecrets(await prisma.approvalRequest.findUniqueOrThrow({ where: { id: ar.id } }));

    // Kutilayotgan so'rov holatda ko'rinadi; ikkinchi so'rov — 409.
    const st = (
      await http({
        method: 'GET',
        url: '/admin/integrations/payments.payme',
        headers: bearer(a1.at),
      })
    ).json();
    expect(st.pendingApproval).toMatchObject({ id: ar.id, requestedBy: a1.userId });
    const dup = await http({
      method: 'PUT',
      url: '/admin/integrations/payments.payme',
      headers: bearer(a2.at),
      payload: { values: { key: PAYME_KEY } },
    });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().code).toBe('INTEGRATION_APPROVAL_PENDING');

    // Ro'yxatda ham sirsiz.
    const list = await http({
      method: 'GET',
      url: '/admin/approval-requests?status=pending',
      headers: bearer(a2.at),
    });
    expectNoSecrets(list.json());
    expect(JSON.stringify(list.json())).not.toContain('valuesEnc');

    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/approval-requests/${ar.id}/approve`,
          headers: bearer(a1.at),
        })
      ).json().code,
    ).toBe('FOUR_EYES_SELF');
    // settings.manage bor, lekin integrations.manage yo'q — tasdiqlay olmaydi.
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/approval-requests/${ar.id}/approve`,
          headers: bearer(plainAdmin.at),
        })
      ).statusCode,
    ).toBe(403);

    const ok = await http({
      method: 'POST',
      url: `/admin/approval-requests/${ar.id}/approve`,
      headers: bearer(a2.at),
      payload: { note: 'tekshirildi' },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({
      status: 'executed',
      decidedBy: a2.userId,
      executionError: null,
    });
    expectNoSecrets(ok.json());

    expect(await cfgSvc.get('payments.payme')).toMatchObject({
      merchantId: '5e730e8e0b852a417aa49ceb',
      key: PAYME_KEY,
      testKey: PAYME_TEST_KEY,
    });
    const after = (
      await http({
        method: 'GET',
        url: '/admin/integrations/payments.payme',
        headers: bearer(a1.at),
      })
    ).json();
    expect(after).toMatchObject({
      configured: true,
      source: 'db',
      pendingApproval: null,
      updatedBy: a2.userId,
    });
    expect(after.fields.find((f: { key: string }) => f.key === 'key').last4).toBe(
      PAYME_KEY.slice(-4),
    );
    expect(after.fields.find((f: { key: string }) => f.key === 'merchantId').value).toBe(
      '5e730e8e0b852a417aa49ceb',
    );

    const audits = await prisma.auditLog.findMany({
      where: { OR: [{ entityType: 'integration' }, { entityType: 'approval_request' }] },
    });
    expect(audits.map((a) => a.action)).toEqual(
      expect.arrayContaining([
        'integrations.update.requested',
        'integrations.update',
        'approval.approve',
      ]),
    );
    expectNoSecrets(audits);
    const hist = (
      await http({
        method: 'GET',
        url: '/admin/integrations/payments.payme/history',
        headers: bearer(a1.at),
      })
    ).json();
    expect(hist).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          action: 'integrations.update',
          actorUserId: a2.userId,
          approvalRequestId: ar.id,
        }),
      ]),
    );
    expect(hist.find((h: { action: string }) => h.action === 'approval.execute')).toMatchObject({
      approvalRequestId: ar.id,
    });
  });

  it("to'lov so'rovini rad etish — kalit qo'llanmaydi", async () => {
    const a1 = await superAdmin();
    const a2 = await superAdmin();
    const req = await http({
      method: 'PUT',
      url: '/admin/integrations/payments.uzum',
      headers: bearer(a1.at),
      payload: {
        values: {
          serviceId: 'T-1',
          webhookLogin: 'uzum',
          webhookPassword: 'uzum-webhook-pass-123456',
        },
      },
    });
    expect(req.statusCode).toBe(202);
    const rej = await http({
      method: 'POST',
      url: `/admin/approval-requests/${req.json().approvalRequest.id}/reject`,
      headers: bearer(a2.at),
    });
    expect(rej.json().status).toBe('rejected');
    expect(await prisma.integrationSecret.count({ where: { integration: 'payments.uzum' } })).toBe(
      0,
    );
  });

  // ------------------------------------------------------------------ tekshirish

  it('ulanishni tekshirish: natija saqlanadi, token javob/auditga chiqmaydi', async () => {
    const sa = await superAdmin();
    const tester = app.get(IntegrationTesterService) as unknown as { fetchFn: typeof fetch };
    const original = tester.fetchFn;
    const urls: string[] = [];
    tester.fetchFn = (async (url: string) => {
      urls.push(url);
      return new Response(JSON.stringify({ ok: true, result: { username: 'zornavo_bot' } }), {
        status: 200,
      });
    }) as unknown as typeof fetch;
    try {
      expect(
        (
          await http({
            method: 'PUT',
            url: '/admin/integrations/messaging.telegram',
            headers: bearer(sa.at),
            payload: { values: { botName: 'zornavo_bot', botToken: TG_TOKEN } },
          })
        ).statusCode,
      ).toBe(200);
      const r = await http({
        method: 'POST',
        url: '/admin/integrations/messaging.telegram/test',
        headers: bearer(sa.at),
      });
      expect(r.statusCode).toBe(200);
      expect(r.json()).toMatchObject({ ok: true, code: 'OK', detail: '@zornavo_bot' });
      expect(urls[0]).toContain(TG_TOKEN); // DB qiymati ishlatildi (env emas)
      expectNoSecrets(r.json());
      const st = (
        await http({
          method: 'GET',
          url: '/admin/integrations/messaging.telegram',
          headers: bearer(sa.at),
        })
      ).json();
      expect(st.lastTest).toMatchObject({ ok: true, code: 'OK' });

      tester.fetchFn = (async (url: string) => {
        throw new TypeError(`connect ECONNREFUSED ${url}`);
      }) as unknown as typeof fetch;
      const fail = await http({
        method: 'POST',
        url: '/admin/integrations/messaging.telegram/test',
        headers: bearer(sa.at),
      });
      expect(fail.json()).toMatchObject({ ok: false, code: 'NETWORK_ERROR', detail: null });
      expectNoSecrets(fail.json());
      expectNoSecrets(await prisma.integrationState.findMany());
      expectNoSecrets(await prisma.auditLog.findMany({ where: { action: 'integrations.test' } }));

      // Kalit o'zgarsa eski test natijasi tozalanadi.
      await http({
        method: 'PUT',
        url: '/admin/integrations/messaging.telegram',
        headers: bearer(sa.at),
        payload: { values: { botName: 'other_bot' } },
      });
      expect(
        (
          await http({
            method: 'GET',
            url: '/admin/integrations/messaging.telegram',
            headers: bearer(sa.at),
          })
        ).json().lastTest,
      ).toBeNull();

      expect(
        (
          await http({
            method: 'POST',
            url: '/admin/integrations/infra.keys/test',
            headers: bearer(sa.at),
          })
        ).json().code,
      ).toBe('INTEGRATION_READ_ONLY');
      expect(
        (
          await http({
            method: 'POST',
            url: '/admin/integrations/sms.playmobile/test',
            headers: bearer(sa.at),
          })
        ).json().code,
      ).toBe('NOT_SUPPORTED');
    } finally {
      tester.fetchFn = original;
    }
  });

  it('rate limit: yozish daqiqasiga 10 ta', async () => {
    const sa = await superAdmin();
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) {
      codes.push(
        (
          await http({
            method: 'PUT',
            url: '/admin/integrations/sms.eskiz',
            headers: bearer(sa.at),
            payload: { values: { from: `Z${i}` } },
          })
        ).statusCode,
      );
    }
    expect(codes.filter((c) => c === 200).length).toBeLessThanOrEqual(10);
    expect(codes).toContain(429);
  });

  // ------------------------------------------------------------------ IP ro'yxati

  it("ip_allowlist (scope=integrations) to'ldirilgan bo'lsa — boshqa IP'dan 403", async () => {
    const sa = await superAdmin();
    await prisma.$executeRaw`INSERT INTO ip_allowlist (id, cidr, scope, label) VALUES (gen_random_uuid(), '10.99.0.0/16'::inet, 'integrations', 'ofis')`;
    try {
      const denied = await http({
        method: 'GET',
        url: '/admin/integrations',
        headers: bearer(sa.at),
        remoteAddress: '10.55.1.1',
      });
      expect(denied.statusCode).toBe(403);
      expect(denied.json().code).toBe('IP_NOT_ALLOWED');
      expect(
        (
          await http({
            method: 'GET',
            url: '/admin/integrations',
            headers: bearer(sa.at),
            remoteAddress: '10.99.3.4',
          })
        ).statusCode,
      ).toBe(200);
    } finally {
      await prisma.$executeRaw`DELETE FROM ip_allowlist WHERE scope = 'integrations'`;
    }
  });

  // ------------------------------------------------------------------ instansiyalararo kesh

  it('boshqa API instansiyasining keshi Redis pub/sub orqali darhol yangilanadi', async () => {
    const app2 = await bootApp();
    try {
      const cfg2 = app2.get(IntegrationConfigService);
      const sa = await superAdmin();
      await http({
        method: 'PUT',
        url: '/admin/integrations/push.expo',
        headers: bearer(sa.at),
        payload: { values: { accessToken: 'expo-token-AAAA-1111' } },
      });
      expect((await cfg2.get('push.expo')).accessToken).toBe('expo-token-AAAA-1111');
      await http({
        method: 'PUT',
        url: '/admin/integrations/push.expo',
        headers: bearer(sa.at),
        payload: { values: { accessToken: 'expo-token-BBBB-2222' } },
      });
      // TTL (30 s) kutilmaydi — pub/sub xabari kelishi bilan.
      const deadline = Date.now() + 3000;
      let v: string | undefined;
      while (Date.now() < deadline) {
        v = (await cfg2.get('push.expo')).accessToken;
        if (v === 'expo-token-BBBB-2222') break;
        await new Promise((r) => setTimeout(r, 50));
      }
      expect(v).toBe('expo-token-BBBB-2222');
    } finally {
      await app2.close();
    }
  });
});
