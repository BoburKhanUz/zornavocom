/**
 * I-2 (ACCEPTANCE-REPORT): yagona super admin ikkinchi adminni UI orqali qo'sha oladi (bootstrap) — faqat boshqa
 * tasdiqlovchi bo'lmaganda, faqat `admins.create` / `roles.grant`, step-up bilan, audit `approval.bootstrap`.
 * Ikkinchi tasdiqlovchi paydo bo'lishi bilan oddiy to'rt ko'z qaytadi. I-6: tasdiq xulosasida xom UUID emas, ism.
 */
import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { PrismaService } from '../src/prisma/prisma.service';
import { adminHelpers, bearer, type TestAdmin } from './admin-helpers';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

describe("I-2: yagona super admin bootstrap'i", () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let prisma: PrismaService;
  const h = adminHelpers(() => ({ app, http, prisma }));
  let sa: TestAdmin;
  let target: { userId: string; at: string };
  let third: { userId: string; at: string };
  let roleId = '';

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    sa = await h.makeAdmin('+998907391001', '*');
    target = await h.makeUser('+998907391002');
    third = await h.makeUser('+998907391003');
    await prisma.user.update({
      where: { id: target.userId },
      data: { displayName: 'Dilnoza Karimova', email: 'dilnoza@zornavo.uz' },
    });
    const perms = await Promise.all(
      ['admins.manage', 'users.roles'].map((code) =>
        prisma.permission.upsert({
          where: { code },
          create: { code, group: 'security' },
          update: {},
        }),
      ),
    );
    const role = await prisma.adminRole.create({
      data: {
        code: 'w39-admin-manager',
        name: 'Admin manager',
        permissions: { create: perms.map((p) => ({ permissionId: p.id })) },
      },
    });
    roleId = role.id;
  });

  after(async () => {
    await app.close();
  });

  const status = async (a: TestAdmin) =>
    (
      await http({
        method: 'GET',
        url: '/admin/approval-requests/bootstrap',
        headers: bearer(a.at),
      })
    ).json();
  const post = async (a: TestAdmin, url: string, payload: object = {}) => {
    await h.stepUp(a);
    return http({ method: 'POST', url, headers: bearer(a.at), payload });
  };

  it("yagona super admin: holat faol, o'z admins.create so'rovini step-up bilan tasdiqlaydi (bootstrap, audit)", async () => {
    expect(await status(sa)).toMatchObject({
      active: true,
      actions: expect.arrayContaining(['admins.create', 'roles.grant']),
    });
    expect(
      (
        await http({
          method: 'GET',
          url: '/admin/approval-requests/bootstrap',
          headers: bearer(target.at),
        })
      ).statusCode,
    ).toBe(403);

    const req = await post(sa, '/admin/admins', {
      userId: target.userId,
      roleIds: [roleId],
      reason: 'Ikkinchi admin',
    });
    expect(req.statusCode).toBe(202);
    const approval = req.json().approvalRequest;
    // I-6: xulosada ism va email, xom UUID emas.
    expect(approval.summary).toBe('Yangi admin: Dilnoza Karimova · dilnoza@zornavo.uz');
    expect(approval.summary).not.toContain(target.userId);
    const listed = (
      await http({
        method: 'GET',
        url: '/admin/approval-requests?status=pending',
        headers: bearer(sa.at),
      })
    ).json();
    expect(listed.find((r: { id: string }) => r.id === approval.id)).toMatchObject({
      entityLabel: 'Dilnoza Karimova · dilnoza@zornavo.uz',
    });

    await h.expireStepUp(sa);
    const noStep = await http({
      method: 'POST',
      url: `/admin/approval-requests/${approval.id}/approve`,
      headers: bearer(sa.at),
      payload: {},
    });
    expect(noStep.json().code).toBe('STEP_UP_REQUIRED');
    const ok = await post(sa, `/admin/approval-requests/${approval.id}/approve`, {
      note: 'Birinchi deploy',
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({ status: 'executed', bootstrap: true, decidedBy: sa.userId });
    expect(ok.json().result?.enrolment?.token).toBeTruthy();
    expect(await prisma.userRole.count({ where: { userId: target.userId, role: 'staff' } })).toBe(
      1,
    );
    expect(
      await prisma.auditLog.count({
        where: { action: 'approval.bootstrap', actorUserId: sa.userId },
      }),
    ).toBe(1);
    const exec = await prisma.auditLog.findFirstOrThrow({
      where: { action: 'approval.execute', entityId: target.userId },
    });
    expect(exec.meta).toMatchObject({ bootstrap: true, action: 'admins.create' });
  });

  it("bootstrap faqat ruxsat etilgan amallar uchun: staff.mfa_reset — FOUR_EYES_SELF; DB CHECK boshqa amalga yo'l qo'ymaydi", async () => {
    const req = await post(sa, `/admin/users/${target.userId}/staff-mfa-reset`, {
      reason: "Telefon yo'qolgan, qayta ulash",
    });
    expect(req.statusCode).toBe(202);
    const id = req.json().approvalRequest?.id ?? req.json().id;
    expect((await post(sa, `/admin/approval-requests/${id}/approve`, {})).json().code).toBe(
      'FOUR_EYES_SELF',
    );
    await expect(
      prisma.approvalRequest.update({
        where: { id },
        data: { bootstrap: true, approvedById: sa.userId },
      }),
    ).rejects.toThrow();
    await prisma.approvalRequest.update({ where: { id }, data: { status: 'expired' } });
  });

  it("ikkinchi tasdiqlovchi 2FA'ni yoqqach bootstrap tugaydi va oddiy to'rt ko'z qaytadi", async () => {
    // Yangi admin hali 2FA yoqmagan — tasdiqlay olmaydi, shuning uchun bootstrap hamon faol.
    expect((await status(sa)).active).toBe(true);
    await prisma.user.update({ where: { id: target.userId }, data: { mfaEnabled: true } });
    const s = await status(sa);
    expect(s).toMatchObject({ active: false, actions: [] });
    expect(s.eligibleApprovers).toEqual({ 'admins.create': 2, 'roles.grant': 2 });
    const req = await post(sa, `/admin/users/${third.userId}/roles`, {
      roles: ['staff'],
      adminRoleIds: [roleId],
      reason: 'Uchinchi admin',
    });
    expect(req.statusCode).toBe(202);
    const id = req.json().approvalRequest?.id ?? req.json().id;
    expect((await post(sa, `/admin/approval-requests/${id}/approve`, {})).json().code).toBe(
      'FOUR_EYES_SELF',
    );
    const row = await prisma.approvalRequest.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ status: 'pending', bootstrap: false });
  });
});
