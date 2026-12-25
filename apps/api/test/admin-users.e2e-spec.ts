/** Admin foydalanuvchilar: qidiruv/IDOR, ban, sessiyalar, rollar (to'rt ko'z), view-as, xodim 2FA tiklash; qo'llab-quvvatlash; maxfiylik. */
import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { authenticator } from 'otplib';
import { QUEUE_NAMES } from '@zornavo/shared';
import { Queue } from 'bullmq';
import IORedis from 'ioredis';
import { AdminFixture, bearer, type Staff } from './admin-helpers';
import { bootApp, flushRedis, injector, lastOtp, resetDb, type Inject } from './utils';

describe("Admin foydalanuvchilar, qo'llab-quvvatlash, maxfiylik", () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let fx: AdminFixture;
  let ops: Staff;
  let ops2: Staff;
  let viewer: Staff;
  let target: { userId: string; at: string };

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    fx = new AdminFixture(app, http);
    await resetDb(fx.prisma);
    ops = await fx.staff(
      '+998903000401',
      'users.read',
      'users.block',
      'users.roles',
      'users.impersonate',
      'admins.manage',
      'support.manage',
      'privacy.manage',
    );
    ops2 = await fx.staff('+998903000402', 'users.read', 'users.roles', 'admins.manage');
    viewer = await fx.staff('+998903000403', 'users.read');
    target = await fx.listener('+998903000404');
  });

  after(async () => {
    await app.close();
  });

  it("ro'yxat va tafsilot: ruxsat, PII niqoblash, qidiruv", async () => {
    expect(
      (await http({ method: 'GET', url: '/admin/users', headers: bearer(target.at) })).statusCode,
    ).toBe(403);
    const masked = await http({
      method: 'GET',
      url: '/admin/users?q=%2B998903000404',
      headers: bearer(viewer.at),
    });
    expect(masked.statusCode).toBe(200);
    const row = masked.json().find((r: { id: string }) => r.id === target.userId);
    expect(row).toBeTruthy();
    expect(row.phone).not.toBe('+998903000404');
    const full = await http({
      method: 'GET',
      url: `/admin/users/${target.userId}`,
      headers: bearer(ops.at),
    });
    expect(full.statusCode).toBe(200);
    expect(full.json().phone).toBe('+998903000404');
    expect(full.json().sessions.length).toBeGreaterThan(0);
    expect(
      (await http({ method: 'GET', url: '/admin/users?limit=5000', headers: bearer(ops.at) }))
        .statusCode,
    ).toBe(400);
    expect(
      (await http({ method: 'GET', url: '/admin/users/not-a-uuid', headers: bearer(ops.at) }))
        .statusCode,
    ).toBe(400);
  });

  it("ban → unban, sessiyalarni bekor qilish; xodimni oddiy ruxsat bilan bloklab bo'lmaydi", async () => {
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/users/${target.userId}/ban`,
          headers: bearer(viewer.at),
          payload: { reason: 'spam xabarlar' },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/users/${target.userId}/ban`,
          headers: bearer(ops.at),
          payload: { reason: 'x' },
        })
      ).statusCode,
    ).toBe(400);
    const ban = await http({
      method: 'POST',
      url: `/admin/users/${target.userId}/ban`,
      headers: bearer(ops.at),
      payload: { reason: 'spam xabarlar', days: 7 },
    });
    expect(ban.statusCode).toBeLessThan(300);
    const list = (
      await http({ method: 'GET', url: `/admin/users?q=${target.userId}`, headers: bearer(ops.at) })
    ).json();
    expect(list[0].status).toBe('blocked');
    expect(list[0].blockedUntil).toBeTruthy();
    const unban = await http({
      method: 'POST',
      url: `/admin/users/${target.userId}/unban`,
      headers: bearer(ops.at),
      payload: { reason: 'xato bilan' },
    });
    expect(unban.statusCode).toBe(200);
    expect(unban.json().lifted).toBeGreaterThan(0);

    const rev = await http({
      method: 'POST',
      url: `/admin/users/${target.userId}/revoke-sessions`,
      headers: bearer(ops.at),
    });
    expect(rev.statusCode).toBe(200);
    expect((await http({ method: 'GET', url: '/me', headers: bearer(target.at) })).statusCode).toBe(
      401,
    );
    target = await fx.listener('+998903000404');

    const blocker = await fx.staff('+998903000405', 'users.block');
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/users/${ops2.userId}/ban`,
          headers: bearer(blocker.at),
          payload: { reason: 'sinov sababi' },
        })
      ).statusCode,
    ).toBe(403);
    // SEC2-05: sessiyalarni bekor qilish va view-as ham xodimga nisbatan admins.manage talab qiladi.
    // W35: eski `/block` va `/bans` marshrutlari olib tashlangan — 404.
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/users/${ops2.userId}/block`,
          headers: bearer(blocker.at),
          payload: { reason: 'sinov sababi' },
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/users/${ops2.userId}/bans`,
          headers: bearer(blocker.at),
          payload: { scope: 'full', reason: 'sinov sababi' },
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/users/${ops2.userId}/revoke-sessions`,
          headers: bearer(blocker.at),
        })
      ).statusCode,
    ).toBe(403);
    const peeker = await fx.staff('+998903000406', 'users.impersonate');
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/users/${ops2.userId}/view-as`,
          headers: bearer(peeker.at),
          payload: { reason: "xodim tarixini ko'rish" },
        })
      ).statusCode,
    ).toBe(403);
    expect((await fx.prisma.user.findUniqueOrThrow({ where: { id: ops2.userId } })).status).toBe(
      'active',
    );
    expect(
      (await http({ method: 'GET', url: '/admin/me', headers: bearer(ops2.at) })).statusCode,
    ).toBe(200);
  });

  it("rollar: so'rov 202, o'zi tasdiqlay olmaydi, boshqa admin tasdiqlaydi → rol qo'llanadi", async () => {
    const self = await http({
      method: 'POST',
      url: `/admin/users/${ops.userId}/roles`,
      headers: bearer(ops.at),
      payload: { roles: ['listener', 'artist'], reason: 'sinov' },
    });
    expect(self.statusCode).toBe(403);
    const req = await http({
      method: 'POST',
      url: `/admin/users/${target.userId}/roles`,
      headers: bearer(ops.at),
      payload: { roles: ['listener', 'artist'], reason: 'artist sifatida tasdiqlangan' },
    });
    expect(req.statusCode).toBe(202);
    const approvalId = req.json().approvalRequest.id;
    // hali qo'llanmagan
    expect(
      await fx.prisma.userRole.count({ where: { userId: target.userId, role: 'artist' } }),
    ).toBe(0);
    // takroriy so'rov — 409
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/users/${target.userId}/roles`,
          headers: bearer(ops.at),
          payload: { roles: ['listener', 'artist'], reason: 'yana bir bor' },
        })
      ).statusCode,
    ).toBe(409);
    // so'rovchining o'zi — FOUR_EYES_SELF
    const own = await http({
      method: 'POST',
      url: `/admin/approval-requests/${approvalId}/approve`,
      headers: bearer(ops.at),
      payload: {},
    });
    expect(own.statusCode).toBe(403);
    // ruxsati yo'q xodim — 403
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/approval-requests/${approvalId}/approve`,
          headers: bearer(viewer.at),
          payload: {},
        })
      ).statusCode,
    ).toBe(403);
    // ro'yxatda ko'rinadi (tasdiqlovchiga)
    const pending = (
      await http({
        method: 'GET',
        url: '/admin/approval-requests?status=pending',
        headers: bearer(ops2.at),
      })
    ).json();
    expect(pending.some((p: { id: string }) => p.id === approvalId)).toBe(true);
    const ok = await http({
      method: 'POST',
      url: `/admin/approval-requests/${approvalId}/approve`,
      headers: bearer(ops2.at),
      payload: {},
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().status).toBe('executed');
    expect(
      await fx.prisma.userRole.count({ where: { userId: target.userId, role: 'artist' } }),
    ).toBe(1);
    expect(
      await fx.prisma.auditLog.count({
        where: { action: 'user.roles.change', entityId: target.userId },
      }),
    ).toBe(1);
    // rollar JWT'da — eski token bekor
    expect((await http({ method: 'GET', url: '/me', headers: bearer(target.at) })).statusCode).toBe(
      401,
    );
    target = await fx.listener('+998903000404');
  });

  it("view-as: faqat o'qish, audit, boshqa adminning sessiyasi ishlamaydi", async () => {
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/users/${target.userId}/view-as`,
          headers: bearer(viewer.at),
          payload: { reason: 'murojaat tekshiruvi' },
        })
      ).statusCode,
    ).toBe(403);
    const start = await http({
      method: 'POST',
      url: `/admin/users/${target.userId}/view-as`,
      headers: bearer(ops.at),
      payload: { reason: 'murojaat #12 tekshiruvi' },
    });
    expect(start.statusCode).toBeLessThan(300);
    const sid = start.json().impersonationId;
    const v = await http({
      method: 'GET',
      url: `/admin/users/${target.userId}/view-as/${sid}`,
      headers: bearer(ops.at),
    });
    expect(v.statusCode).toBe(200);
    expect(v.json().readOnly).toBe(true);
    const other = await fx.staff('+998903000406', 'users.impersonate');
    expect(
      (
        await http({
          method: 'GET',
          url: `/admin/users/${target.userId}/view-as/${sid}`,
          headers: bearer(other.at),
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await http({
          method: 'DELETE',
          url: `/admin/users/${target.userId}/view-as/${sid}`,
          headers: bearer(ops.at),
        })
      ).statusCode,
    ).toBe(204);
    expect(
      (
        await http({
          method: 'GET',
          url: `/admin/users/${target.userId}/view-as/${sid}`,
          headers: bearer(ops.at),
        })
      ).statusCode,
    ).toBe(403);
    expect(
      await fx.prisma.auditLog.count({
        where: { action: { startsWith: 'user.view_as' }, entityId: target.userId },
      }),
    ).toBe(3);
  });

  it("xodim 2FA tiklash: to'rt ko'z + step-up; tasdiqlovchi yangi enrolment tokenini oladi va u ishlaydi", async () => {
    const lost = await fx.staff('+998903000407', 'users.read');
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/users/${target.userId}/staff-mfa-reset`,
          headers: bearer(ops.at),
          payload: { reason: "telefon yo'qolgan, tasdiqlandi" },
        })
      ).statusCode,
    ).toBe(404);
    await fx.expireStepUp(ops.userId);
    const su = await http({
      method: 'POST',
      url: `/admin/users/${lost.userId}/staff-mfa-reset`,
      headers: bearer(ops.at),
      payload: { reason: "telefon yo'qolgan, tasdiqlandi" },
    });
    expect(su.json().code).toBe('STEP_UP_REQUIRED');
    await fx.stepUp(ops);
    const req = await http({
      method: 'POST',
      url: `/admin/users/${lost.userId}/staff-mfa-reset`,
      headers: bearer(ops.at),
      payload: { reason: "telefon yo'qolgan, tasdiqlandi" },
    });
    expect(req.statusCode).toBe(202);
    const ok = await http({
      method: 'POST',
      url: `/admin/approval-requests/${req.json().approvalRequest.id}/approve`,
      headers: bearer(ops2.at),
      payload: {},
    });
    expect(ok.statusCode).toBe(200);
    const token: string = ok.json().result.enrolment.token;
    expect(token.length).toBeGreaterThan(20);
    expect(await fx.prisma.mfaFactor.count({ where: { userId: lost.userId } })).toBe(0);
    // eski sessiya bekor
    expect(
      (await http({ method: 'GET', url: '/admin/me', headers: bearer(lost.at) })).statusCode,
    ).toBe(401);
    // token so'rov tarixida saqlanmaydi
    const again = (
      await http({ method: 'GET', url: '/admin/approval-requests', headers: bearer(ops2.at) })
    ).json();
    expect(JSON.stringify(again)).not.toContain(token);
    // yangi kirish (Redis tozalanmaydi — token Redis'da) + token bilan TOTP sozlash
    const remoteAddress = '10.88.4.7';
    expect(
      (
        await http({
          method: 'POST',
          url: '/auth/phone/request',
          payload: { phone: '+998903000407' },
          remoteAddress,
        })
      ).statusCode,
    ).toBe(200);
    const login = (
      await http({
        method: 'POST',
        url: '/auth/phone/verify',
        payload: { phone: '+998903000407', code: lastOtp(app, '+998903000407') },
        remoteAddress,
      })
    ).json();
    const setup = await http({
      method: 'POST',
      url: '/auth/mfa/totp/setup',
      headers: bearer(login.tokens.accessToken),
      payload: { enrolmentToken: token },
    });
    expect(setup.statusCode).toBeLessThan(300);
    const confirm = await http({
      method: 'POST',
      url: '/auth/mfa/totp/confirm',
      headers: bearer(login.tokens.accessToken),
      payload: { code: authenticator.generate(setup.json().secret), enrolmentToken: token },
    });
    expect(confirm.statusCode).toBeLessThan(300);
  });

  it("qo'llab-quvvatlash: javob, ichki izoh, holat; ilovaning boshqa foydalanuvchiga tegishli emasligi", async () => {
    const t = await fx.prisma.supportTicket.create({
      data: { userId: target.userId, subject: "To'lov o'tmadi", category: 'payment' },
    });
    await fx.prisma.ticketMessage.create({
      data: { ticketId: t.id, authorUserId: target.userId, body: "Pul yechildi, premium yo'q" },
    });
    expect(
      (await http({ method: 'GET', url: '/admin/support/tickets', headers: bearer(viewer.at) }))
        .statusCode,
    ).toBe(403);
    const list = await http({
      method: 'GET',
      url: '/admin/support/tickets?status=open',
      headers: bearer(ops.at),
    });
    expect(list.json()[0].category).toBe('payment');
    const empty = await http({
      method: 'POST',
      url: `/admin/support/tickets/${t.id}/replies`,
      headers: bearer(ops.at),
      payload: { body: '' },
    });
    expect(empty.statusCode).toBe(400);
    const note = await http({
      method: 'POST',
      url: `/admin/support/tickets/${t.id}/replies`,
      headers: bearer(ops.at),
      payload: { body: 'Billingdan tekshirish kerak', internal: true },
    });
    expect(note.json().status).toBe('open');
    const reply = await http({
      method: 'POST',
      url: `/admin/support/tickets/${t.id}/replies`,
      headers: bearer(ops.at),
      payload: { body: 'Tekshirdik, premium yoqildi' },
    });
    expect(reply.statusCode).toBeLessThan(300);
    expect(reply.json().status).toBe('pending');
    expect(reply.json().messages).toHaveLength(3);
    expect(reply.json().firstResponseAt).toBeTruthy();
    // support.replied hodisasi xabar id'si bilan — deterministik jobId (takror bildirishnoma yo'q); ichki izoh hodisa bermaydi.
    {
      const staffMsg = await fx.prisma.ticketMessage.findFirstOrThrow({
        where: { ticketId: t.id, isStaff: true, isInternal: false },
        orderBy: { createdAt: 'desc' },
      });
      const conn = new IORedis(process.env.REDIS_URL!, { maxRetriesPerRequest: null });
      const q = new Queue(QUEUE_NAMES.domainEvents, { connection: conn });
      const jobs = (
        await q.getJobs(['waiting', 'delayed', 'prioritized', 'active', 'completed'])
      ).filter((j) => j.data?.kind === 'support.replied' && j.data.ticketId === t.id);
      await q.close();
      await conn.quit();
      expect(jobs).toHaveLength(1);
      expect(jobs[0]!.id).toBe(`support-replied-${staffMsg.id}`);
      expect(jobs[0]!.data).toMatchObject({ userId: target.userId, messageId: staffMsg.id });
    }
    // boshqa xodim yuklagan (biriktirilmagan) ilova — 400
    const foreign = await fx.prisma.mediaAsset.create({
      data: {
        kind: 'document',
        usage: 'other',
        status: 'uploaded',
        bucket: 'zornavo-private',
        storageKey: 'staff/x/y.pdf',
        mimeType: 'application/pdf',
        uploadedById: ops2.userId,
      },
    });
    const att = await http({
      method: 'POST',
      url: `/admin/support/tickets/${t.id}/replies`,
      headers: bearer(ops.at),
      payload: { body: 'ilova', attachmentAssetIds: [foreign.id] },
    });
    expect(att.statusCode).toBe(400);
    expect(
      (
        await http({
          method: 'GET',
          url: `/admin/support/tickets/${t.id}/attachments/${foreign.id}`,
          headers: bearer(ops.at),
        })
      ).statusCode,
    ).toBe(404);
    const exe = await http({
      method: 'POST',
      url: '/admin/support/attachments',
      headers: bearer(ops.at),
      payload: { filename: 'a.exe', contentType: 'application/x-msdownload', sizeBytes: 100 },
    });
    expect(exe.statusCode).toBe(400);
    const resolved = await http({
      method: 'PATCH',
      url: `/admin/support/tickets/${t.id}`,
      headers: bearer(ops.at),
      payload: { status: 'resolved' },
    });
    expect(resolved.json().status).toBe('resolved');
  });

  it("maxfiylik: SLA muddati, eksport faylsiz yakunlanmaydi, o'chirish anonimlashtiradi", async () => {
    const victim = await fx.listener('+998903000408');
    const exp = await fx.prisma.dataRequest.create({
      data: {
        userId: victim.userId,
        type: 'export',
        createdAt: new Date(Date.now() - 40 * 86_400_000),
      },
    });
    const del = await fx.prisma.dataRequest.create({
      data: { userId: victim.userId, type: 'delete' },
    });
    expect(
      (await http({ method: 'GET', url: '/admin/privacy/requests', headers: bearer(viewer.at) }))
        .statusCode,
    ).toBe(403);
    const list = (
      await http({
        method: 'GET',
        url: '/admin/privacy/requests?status=open',
        headers: bearer(ops.at),
      })
    ).json();
    expect(list.find((r: { id: string }) => r.id === exp.id).overdue).toBe(true);
    expect(list.find((r: { id: string }) => r.id === del.id).overdue).toBe(false);
    const start = await http({
      method: 'POST',
      url: `/admin/privacy/requests/${exp.id}/decision`,
      headers: bearer(ops.at),
      payload: { decision: 'start' },
    });
    expect(start.json().status).toBe('in_progress');
    const notReady = await http({
      method: 'POST',
      url: `/admin/privacy/requests/${exp.id}/decision`,
      headers: bearer(ops.at),
      payload: { decision: 'complete' },
    });
    expect(notReady.statusCode).toBe(409);
    // SEC2-L03: boshqa foydalanuvchiga tegishli maxfiy fayl (masalan, ariza hujjati) eksport natijasi qilib berilmaydi
    const foreignDoc = await fx.prisma.mediaAsset.create({
      data: {
        kind: 'document',
        usage: 'application_document',
        status: 'ready',
        bucket: 'zornavo-private',
        storageKey: 'studio/document/x/kyc.pdf',
        mimeType: 'application/pdf',
        uploadedById: target.userId,
        ownerEntityType: 'partner_application',
        ownerEntityId: victim.userId,
      },
    });
    const leak = await http({
      method: 'POST',
      url: `/admin/privacy/requests/${exp.id}/decision`,
      headers: bearer(ops.at),
      payload: { decision: 'complete', resultAssetId: foreignDoc.id },
    });
    expect(leak.statusCode).toBe(400);
    const own = await fx.prisma.mediaAsset.create({
      data: {
        kind: 'document',
        usage: 'data_export',
        status: 'uploaded',
        bucket: 'zornavo-private',
        storageKey: `staff/${ops.userId}/e/export.zip`,
        mimeType: 'application/zip',
        uploadedById: ops.userId,
      },
    });
    const ok = await http({
      method: 'POST',
      url: `/admin/privacy/requests/${exp.id}/decision`,
      headers: bearer(ops.at),
      payload: { decision: 'complete', resultAssetId: own.id },
    });
    expect(ok.statusCode).toBe(200);
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/privacy/requests/${del.id}/decision`,
          headers: bearer(ops.at),
          payload: { decision: 'reject' },
        })
      ).statusCode,
    ).toBe(400);
    const done = await http({
      method: 'POST',
      url: `/admin/privacy/requests/${del.id}/decision`,
      headers: bearer(ops.at),
      payload: { decision: 'complete', note: "Foydalanuvchi so'rovi bo'yicha" },
    });
    expect(done.statusCode).toBe(200);
    const u = await fx.prisma.user.findUniqueOrThrow({ where: { id: victim.userId } });
    expect(u.status).toBe('deleted');
    expect(u.phone).toBeNull();
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/privacy/requests/${del.id}/decision`,
          headers: bearer(ops.at),
          payload: { decision: 'complete' },
        })
      ).statusCode,
    ).toBe(409);
  });

  it("super admin rollari: oddiy xodimlar (users.roles / admins.manage) olib qo'ya olmaydi", async () => {
    const sup = await fx.staff('+998903000409', 'users.read');
    const superRole = await fx.prisma.adminRole.upsert({
      where: { code: 'super_admin' },
      create: { code: 'super_admin', name: 'Super', grantsAll: true },
      update: {},
    });
    await fx.prisma.adminRoleAssignment.create({
      data: { userId: sup.userId, adminRoleId: superRole.id },
    });
    const other = await fx.prisma.adminRole.create({
      data: { code: `plain-${Date.now()}`, name: 'Plain' },
    });
    // roles.grant (users.roles): super adminning rollarini o'zgartirish — rad
    const strip = await http({
      method: 'POST',
      url: `/admin/users/${sup.userId}/roles`,
      headers: bearer(ops.at),
      payload: { roles: ['listener'], adminRoleIds: [], reason: 'olib tashlash' },
    });
    expect(strip.statusCode).toBe(403);
    expect(strip.json().code).toBe('SUPER_ADMIN_REQUIRED');
    // admins.create (admins.manage): mavjud super adminga oddiy rol berib grantsAll'ni almashtirish — rad
    await fx.prisma.session.updateMany({
      where: { userId: ops.userId },
      data: { reauthenticatedAt: new Date() },
    });
    const recreate = await http({
      method: 'POST',
      url: '/admin/admins',
      headers: bearer(ops.at),
      payload: { userId: sup.userId, roleIds: [other.id], reason: 'almashtirish' },
    });
    expect(recreate.statusCode).toBe(403);
    expect(
      await fx.prisma.approvalRequest.count({ where: { entityId: sup.userId, status: 'pending' } }),
    ).toBe(0);
    expect(
      await fx.prisma.adminRoleAssignment.count({
        where: { userId: sup.userId, adminRoleId: superRole.id },
      }),
    ).toBe(1);
  });
});
