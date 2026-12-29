import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { notificationJobSchema, privacyJobSchema } from '@zornavo/shared';
import { Queue } from 'bullmq';
import Redis from 'ioredis';
import { NotificationsService } from '../src/notifications/notifications.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { makeUser, setSetting, type TestUser } from './listener-fixtures';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

describe('Bildirishnomalar, profil va maxfiylik', () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let prisma: PrismaService;
  let notifications: NotificationsService;
  let redis: Redis;
  let nq: Queue;
  let pq: Queue;
  let a: TestUser;
  let b: TestUser;

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    prisma = app.get(PrismaService);
    notifications = app.get(NotificationsService);
    await resetDb(prisma);
    redis = new Redis(process.env.REDIS_URL!, { maxRetriesPerRequest: null });
    nq = new Queue('notifications', { connection: redis });
    pq = new Queue('privacy', { connection: redis });
    a = await makeUser(app, { name: 'Aziza' });
    b = await makeUser(app, { name: 'Bobur' });
  });

  after(async () => {
    await nq.close();
    await pq.close();
    await redis.quit();
    await app.close();
  });

  it("inbox: ro'yxat, o'qilmaganlar, o'qildi, o'chirish, IDOR", async () => {
    const n1 = await notifications.notify(a.id, {
      type: 'new_release',
      titleKey: 'notifications.new_release',
      params: { artistName: 'X' },
      data: { albumId: 'a' },
    });
    await notifications.notify(a.id, { type: 'system', titleKey: 'notifications.system' });
    const nb = await notifications.notify(b.id, {
      type: 'system',
      titleKey: 'notifications.system',
    });

    // navbat kontrakti
    const job = await nq.getJob(`notif-${n1.id}`);
    expect(job?.name).toBe('deliver');
    const payload = notificationJobSchema.parse(job!.data);
    expect(payload).toMatchObject({
      version: 1,
      userId: a.id,
      type: 'new_release',
      channels: ['push', 'email'],
    });

    const list = (
      await http({ method: 'GET', url: '/me/notifications', headers: a.headers })
    ).json();
    expect(list.items).toHaveLength(2);
    expect(list.items[1]).toMatchObject({ id: n1.id, read: false, params: { artistName: 'X' } });
    expect(
      (
        await http({ method: 'GET', url: '/me/notifications/unread-count', headers: a.headers })
      ).json(),
    ).toEqual({ unread: 2 });

    // begona bildirishnomani o'qildi qilish/o'chirish — ta'sir yo'q / 404
    expect(
      (
        await http({
          method: 'POST',
          url: '/me/notifications/read',
          headers: a.headers,
          payload: { ids: [nb.id] },
        })
      ).json(),
    ).toEqual({ updated: 0, unread: 2 });
    expect(
      (await http({ method: 'DELETE', url: `/me/notifications/${nb.id}`, headers: a.headers }))
        .statusCode,
    ).toBe(404);

    expect(
      (
        await http({ method: 'POST', url: `/me/notifications/${n1.id}/read`, headers: a.headers })
      ).json(),
    ).toEqual({ updated: 1, unread: 1 });
    expect(
      (
        await http({ method: 'GET', url: '/me/notifications?unreadOnly=true', headers: a.headers })
      ).json().items,
    ).toHaveLength(1);
    expect(
      (
        await http({
          method: 'POST',
          url: '/me/notifications/read',
          headers: a.headers,
          payload: { all: true },
        })
      ).json(),
    ).toEqual({ updated: 1, unread: 0 });
    expect(
      (
        await http({ method: 'DELETE', url: `/me/notifications/${n1.id}`, headers: a.headers })
      ).json(),
    ).toEqual({ deleted: true });
    expect(
      (
        await http({ method: 'GET', url: '/me/notifications/unread-count', headers: b.headers })
      ).json(),
    ).toEqual({ unread: 1 });
    expect(
      (
        await http({
          method: 'POST',
          url: '/me/notifications/read',
          headers: a.headers,
          payload: {},
        })
      ).statusCode,
    ).toBe(400);
  });

  it("sozlamalar: kanallarni o'chirish navbatga ta'sir qiladi, system qulflangan", async () => {
    const prefs = (
      await http({ method: 'GET', url: '/me/notification-preferences', headers: a.headers })
    ).json();
    expect(prefs.items).toContainEqual({ type: 'marketing', channel: 'push', enabled: false });
    expect(prefs.items).toContainEqual({ type: 'new_release', channel: 'push', enabled: true });
    const upd = await http({
      method: 'PUT',
      url: '/me/notification-preferences',
      headers: a.headers,
      payload: {
        items: [
          { type: 'new_release', channel: 'push', enabled: false },
          { type: 'new_release', channel: 'email', enabled: false },
        ],
      },
    });
    expect(upd.statusCode).toBe(200);
    expect(upd.json().items).toContainEqual({
      type: 'new_release',
      channel: 'push',
      enabled: false,
    });
    const n = await notifications.notify(a.id, {
      type: 'new_release',
      titleKey: 'notifications.new_release',
    });
    expect(await nq.getJob(`notif-${n.id}`)).toBeUndefined();
    expect(await prisma.notification.count({ where: { id: n.id } })).toBe(1); // inbox baribir
    expect(
      (
        await http({
          method: 'PUT',
          url: '/me/notification-preferences',
          headers: a.headers,
          payload: { items: [{ type: 'system', channel: 'push', enabled: false }] },
        })
      ).json().code,
    ).toBe('NOTIFICATION_TYPE_LOCKED');
    expect(
      (
        await http({
          method: 'PUT',
          url: '/me/notification-preferences',
          headers: a.headers,
          payload: { items: [{ type: 'new_release', channel: 'sms', enabled: false }] },
        })
      ).statusCode,
    ).toBe(400);
  });

  it("push tokenlar: ro'yxatga olish, boshqa foydalanuvchiga o'tkazish, o'chirish", async () => {
    const token = 'ExponentPushToken[abcdefghijk]';
    const r = await http({
      method: 'POST',
      url: '/me/push-tokens',
      headers: a.headers,
      payload: { provider: 'expo', token, locale: 'ru' },
    });
    expect(r.statusCode).toBe(201);
    expect(await prisma.pushToken.count({ where: { userId: a.id, token } })).toBe(1);
    // xuddi shu qurilmada boshqa akkaunt — token unga o'tadi
    await http({
      method: 'POST',
      url: '/me/push-tokens',
      headers: b.headers,
      payload: { provider: 'expo', token },
    });
    expect(await prisma.pushToken.count({ where: { token } })).toBe(1);
    expect((await prisma.pushToken.findFirst({ where: { token } }))!.userId).toBe(b.id);
    // begona token o'chirilmaydi
    expect(
      (
        await http({
          method: 'POST',
          url: '/me/push-tokens/unregister',
          headers: a.headers,
          payload: { token },
        })
      ).json(),
    ).toEqual({ removed: false });
    expect(
      (
        await http({
          method: 'POST',
          url: '/me/push-tokens/unregister',
          headers: b.headers,
          payload: { token },
        })
      ).json(),
    ).toEqual({ removed: true });
    expect(
      (
        await http({
          method: 'POST',
          url: '/me/push-tokens',
          headers: a.headers,
          payload: { provider: 'carrier-pigeon', token },
        })
      ).statusCode,
    ).toBe(400);
  });

  it('profil: PATCH /me sozlamalari va avatar', async () => {
    const me = (
      await http({
        method: 'PATCH',
        url: '/me',
        headers: a.headers,
        payload: {
          displayName: 'Aziza K',
          locale: 'uz-Cyrl',
          hideExplicit: true,
          audioQuality: 'high',
        },
      })
    ).json();
    expect(me).toMatchObject({
      displayName: 'Aziza K',
      locale: 'uz-Cyrl',
      hideExplicit: true,
      preferences: { audioQuality: 'high', privateSession: false },
    });
    expect(typeof me.premium).toBe('boolean');
    expect(
      (await http({ method: 'GET', url: '/me', headers: a.headers })).json().preferences
        .audioQuality,
    ).toBe('high');
    expect(
      (
        await http({
          method: 'PATCH',
          url: '/me',
          headers: a.headers,
          payload: { audioQuality: 'ultra' },
        })
      ).statusCode,
    ).toBe(400);

    const mine = await prisma.mediaAsset.create({
      data: {
        kind: 'image_original',
        usage: 'avatar',
        status: 'uploaded',
        bucket: 'up',
        storageKey: `u/${a.id}/av.jpg`,
        uploadedById: a.id,
      },
    });
    const foreign = await prisma.mediaAsset.create({
      data: {
        kind: 'image_original',
        usage: 'avatar',
        status: 'uploaded',
        bucket: 'up',
        storageKey: `u/${b.id}/av.jpg`,
        uploadedById: b.id,
      },
    });
    const wrongUsage = await prisma.mediaAsset.create({
      data: {
        kind: 'image_original',
        usage: 'playlist_cover',
        status: 'uploaded',
        bucket: 'up',
        storageKey: `u/${a.id}/c.jpg`,
        uploadedById: a.id,
      },
    });
    expect(
      (
        await http({
          method: 'PUT',
          url: '/me/avatar',
          headers: a.headers,
          payload: { assetId: foreign.id },
        })
      ).json().code,
    ).toBe('INVALID_AVATAR_ASSET');
    expect(
      (
        await http({
          method: 'PUT',
          url: '/me/avatar',
          headers: a.headers,
          payload: { assetId: wrongUsage.id },
        })
      ).json().code,
    ).toBe('INVALID_AVATAR_ASSET');
    expect(
      (
        await http({
          method: 'PUT',
          url: '/me/avatar',
          headers: a.headers,
          payload: { assetId: mine.id },
        })
      ).json().avatarUrl,
    ).toBeNull(); // hali qayta ishlanmagan: yopiq bucket kaliti havola sifatida berilmaydi
    await prisma.mediaAsset.update({
      where: { id: mine.id },
      data: { status: 'ready', storageKey: `img/${mine.id}/1/display.jpg` },
    });
    expect(
      (await http({ method: 'GET', url: '/me', headers: a.headers })).json().avatarUrl,
    ).toContain(`img/${mine.id}/1/display.jpg`);
    expect(
      (await http({ method: 'DELETE', url: '/me/avatar', headers: a.headers })).json().avatarUrl,
    ).toBeNull();
  });

  it("ma'lumot eksporti: privacy navbati, bitta ochiq so'rov, cooldown, audit", async () => {
    const r = await http({ method: 'POST', url: '/me/data-export', headers: a.headers });
    expect(r.statusCode).toBe(201);
    const req = r.json();
    expect(req).toMatchObject({ type: 'export', status: 'pending', scheduledFor: null });
    const job = await pq.getJob(`privacy-${req.id}`);
    expect(job?.name).toBe('export');
    expect(privacyJobSchema.parse(job!.data)).toMatchObject({
      requestId: req.id,
      userId: a.id,
      type: 'export',
    });
    expect(
      (await http({ method: 'POST', url: '/me/data-export', headers: a.headers })).json().code,
    ).toBe('DATA_EXPORT_IN_PROGRESS');
    await prisma.dataRequest.update({
      where: { id: req.id },
      data: { status: 'completed', processedAt: new Date() },
    });
    const cd = await http({ method: 'POST', url: '/me/data-export', headers: a.headers });
    expect(cd.statusCode).toBe(429);
    expect(cd.json().code).toBe('DATA_EXPORT_COOLDOWN');
    await setSetting(app, 'data_export_cooldown_hours', 0);
    expect(
      (await http({ method: 'POST', url: '/me/data-export', headers: a.headers })).statusCode,
    ).toBe(201);
    const list = (
      await http({ method: 'GET', url: '/me/data-requests', headers: a.headers })
    ).json();
    expect(list.items).toHaveLength(2);
    expect(
      (await http({ method: 'GET', url: '/me/data-requests', headers: b.headers })).json().items,
    ).toEqual([]);
    expect(
      await prisma.auditLog.count({
        where: { actorUserId: a.id, action: 'privacy.export_requested' },
      }),
    ).toBe(2);
  });

  it("akkauntni o'chirish: step-up, imtiyoz muddati, kechiktirilgan job, bekor qilish", async () => {
    // Faqat ijtimoiy kirishli akkaunt (parol/telefon yo'q): yangi kirish 10 daqiqa ichida qayta tasdiqlash hisoblanadi.
    await prisma.session.updateMany({
      where: { userId: b.id },
      data: { createdAt: new Date(Date.now() - 3600_000) },
    });
    const noStep = await http({
      method: 'POST',
      url: '/me/account-deletion',
      headers: b.headers,
      payload: {},
    });
    expect(noStep.statusCode).toBe(403);
    expect(noStep.json()).toMatchObject({
      code: 'STEP_UP_REQUIRED',
      details: { methods: ['relogin'] },
    });
    await prisma.session.updateMany({
      where: { userId: b.id },
      data: { reauthenticatedAt: new Date() },
    });
    await setSetting(app, 'account_deletion_grace_days', 7);
    const r = await http({
      method: 'POST',
      url: '/me/account-deletion',
      headers: b.headers,
      payload: { reason: 'boshqa ilova' },
    });
    expect(r.statusCode).toBe(201);
    const req = r.json();
    expect(req).toMatchObject({ type: 'delete', status: 'pending' });
    const due = new Date(req.scheduledFor).getTime() - Date.now();
    expect(due).toBeGreaterThan(6.9 * 86_400_000);
    expect((await prisma.user.findUnique({ where: { id: b.id } }))!.status).toBe(
      'pending_deletion',
    );
    const job = await pq.getJob(`privacy-${req.id}`);
    expect(job?.name).toBe('delete');
    expect(job!.opts.delay).toBeGreaterThan(6.9 * 86_400_000);
    expect(
      (
        await http({ method: 'POST', url: '/me/account-deletion', headers: b.headers, payload: {} })
      ).json().code,
    ).toBe('ACCOUNT_DELETION_PENDING');

    // imtiyoz muddatida kira oladi va bekor qiladi
    const c = await http({ method: 'DELETE', url: '/me/account-deletion', headers: b.headers });
    expect(c.statusCode).toBe(200);
    expect(c.json().status).toBe('cancelled');
    expect((await prisma.user.findUnique({ where: { id: b.id } }))!.status).toBe('active');
    expect(await pq.getJob(`privacy-${req.id}`)).toBeUndefined();
    expect(
      (await http({ method: 'DELETE', url: '/me/account-deletion', headers: b.headers })).json()
        .code,
    ).toBe('NO_PENDING_DELETION');
    expect(
      await prisma.auditLog.count({
        where: {
          actorUserId: b.id,
          action: { in: ['privacy.deletion_requested', 'privacy.deletion_cancelled'] },
        },
      }),
    ).toBe(2);
    expect((await http({ method: 'POST', url: '/me/data-export' })).statusCode).toBe(401);

    // Poyga: worker so'rovni `processing` ga o'tkazgan paytda bekor qilish — rad (anonimlashtirish boshlangan).
    await prisma.session.updateMany({
      where: { userId: b.id },
      data: { reauthenticatedAt: new Date() },
    });
    const r2 = (
      await http({ method: 'POST', url: '/me/account-deletion', headers: b.headers, payload: {} })
    ).json();
    const origFind = prisma.dataRequest.findFirst;
    (prisma.dataRequest as { findFirst: unknown }).findFirst = async (...a: unknown[]) => {
      (prisma.dataRequest as { findFirst: unknown }).findFirst = origFind;
      const row = await (origFind as (...x: unknown[]) => Promise<unknown>).apply(
        prisma.dataRequest,
        a,
      );
      await prisma.dataRequest.update({ where: { id: r2.id }, data: { status: 'processing' } });
      return row;
    };
    const late = await http({ method: 'DELETE', url: '/me/account-deletion', headers: b.headers });
    (prisma.dataRequest as { findFirst: unknown }).findFirst = origFind;
    expect(late.json().code).toBe('NO_PENDING_DELETION');
    expect((await prisma.dataRequest.findUniqueOrThrow({ where: { id: r2.id } })).status).toBe(
      'processing',
    );
    expect((await prisma.user.findUnique({ where: { id: b.id } }))!.status).toBe(
      'pending_deletion',
    );
  });
});
