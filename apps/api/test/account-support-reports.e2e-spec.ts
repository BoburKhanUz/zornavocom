/** Tinglovchi akkaunti: eksportni yuklab olish, o'chirish holati/qayta tasdiqlash, murojaatlar, shikoyatlar (+ admin ko'rib chiqishi). */
import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppConfig } from '../src/config/app-config.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { AdminFixture, bearer, type Staff } from './admin-helpers';
import {
  makeCatalog,
  makeUser,
  setSetting,
  type CatalogFixture,
  type TestUser,
} from './listener-fixtures';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

describe('Akkaunt: maxfiylik, murojaatlar, shikoyatlar', () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let prisma: PrismaService;
  let fx: AdminFixture;
  let privateBucket: string;
  let a: TestUser;
  let b: TestUser;
  let cat: CatalogFixture;
  let supportStaff: Staff;
  let trust: Staff;
  let plain: Staff;

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    prisma = app.get(PrismaService);
    fx = new AdminFixture(app, http);
    await resetDb(prisma);
    privateBucket = app.get(AppConfig).get('S3_BUCKET_PRIVATE_LOCAL');
    supportStaff = await fx.staff('+998903002501', 'support.manage');
    trust = await fx.staff('+998903002502', 'moderation.review');
    plain = await fx.staff('+998903002503', 'users.read');
    a = await makeUser(app, { name: 'Aziza' });
    b = await makeUser(app, { name: 'Bobur' });
    cat = await makeCatalog(app, 2);
  });

  after(async () => {
    await app.close();
  });

  it("eksport: faqat tayyor va o'z so'rovi yuklab olinadi (imzolangan havola, audit)", async () => {
    const req = await prisma.dataRequest.create({ data: { userId: a.id, type: 'export' } });
    const url = `/me/data-requests/${req.id}/download`;
    expect((await http({ method: 'GET', url, headers: a.headers })).json().code).toBe(
      'EXPORT_NOT_READY',
    );
    const asset = await prisma.mediaAsset.create({
      data: {
        kind: 'document',
        usage: 'data_export',
        status: 'ready',
        bucket: privateBucket,
        storageKey: `exports/${a.id}/${req.id}.zip`,
        uploadedById: a.id,
      },
    });
    await prisma.dataRequest.update({
      where: { id: req.id },
      data: {
        status: 'completed',
        resultAssetId: asset.id,
        processedAt: new Date(),
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });

    const list = (
      await http({ method: 'GET', url: '/me/data-requests', headers: a.headers })
    ).json();
    expect(list.items[0]).toMatchObject({ id: req.id, downloadReady: true });
    // IDOR: boshqa foydalanuvchi — 404
    expect((await http({ method: 'GET', url, headers: b.headers })).statusCode).toBe(404);
    expect((await http({ method: 'GET', url })).statusCode).toBe(401);
    const ok = await http({ method: 'GET', url, headers: a.headers });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().url).toContain(`exports/${a.id}/${req.id}.zip`);
    expect(ok.json().url).toContain('X-Amz-Signature');
    expect(
      await prisma.auditLog.count({
        where: { actorUserId: a.id, action: 'privacy.export_downloaded', entityId: req.id },
      }),
    ).toBe(1);

    await prisma.dataRequest.update({
      where: { id: req.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const gone = await http({ method: 'GET', url, headers: a.headers });
    expect(gone.statusCode).toBe(410);
    expect(gone.json().code).toBe('EXPORT_EXPIRED');
    expect(
      (
        await http({
          method: 'GET',
          url: '/me/data-requests/not-a-uuid/download',
          headers: a.headers,
        })
      ).statusCode,
    ).toBe(400);
  });

  it("o'chirish holati: imtiyoz muddati, qayta tasdiqlash usullari, step-up talabi", async () => {
    await setSetting(app, 'account_deletion_grace_days', 21);
    // Ijtimoiy kirishli (parol/telefon yo'q) va yangi sessiya — relogin + fresh
    let st = (
      await http({ method: 'GET', url: '/me/account-deletion', headers: a.headers })
    ).json();
    expect(st).toEqual({
      graceDays: 21,
      pending: null,
      reauthMethods: ['relogin'],
      reauthFresh: true,
    });

    // Telefon bog'langan — sms usuli, eski sessiya: fresh emas, POST 403 + details.methods
    await prisma.user.update({ where: { id: a.id }, data: { phone: '+998903002599' } });
    await prisma.session.updateMany({
      where: { userId: a.id },
      data: { createdAt: new Date(Date.now() - 3600_000) },
    });
    st = (await http({ method: 'GET', url: '/me/account-deletion', headers: a.headers })).json();
    expect(st).toMatchObject({ reauthMethods: ['sms'], reauthFresh: false });
    const denied = await http({
      method: 'POST',
      url: '/me/account-deletion',
      headers: a.headers,
      payload: {},
    });
    expect(denied.statusCode).toBe(403);
    expect(denied.json()).toMatchObject({
      code: 'STEP_UP_REQUIRED',
      details: { methods: ['sms'] },
    });

    // Yangi kirish telefonli akkauntda step-up o'rnini bosmaydi; step-up'dan keyin — o'tadi
    await prisma.session.updateMany({ where: { userId: a.id }, data: { createdAt: new Date() } });
    expect(
      (await http({ method: 'POST', url: '/me/account-deletion', headers: a.headers, payload: {} }))
        .statusCode,
    ).toBe(403);
    await prisma.session.updateMany({
      where: { userId: a.id },
      data: { reauthenticatedAt: new Date() },
    });
    const r = await http({
      method: 'POST',
      url: '/me/account-deletion',
      headers: a.headers,
      payload: { reason: 'test' },
    });
    expect(r.statusCode).toBe(201);
    st = (await http({ method: 'GET', url: '/me/account-deletion', headers: a.headers })).json();
    expect(st.pending).toMatchObject({ id: r.json().id, type: 'delete', status: 'pending' });
    expect(new Date(st.pending.scheduledFor).getTime() - Date.now()).toBeGreaterThan(
      20.9 * 86_400_000,
    );
    expect(
      (await http({ method: 'DELETE', url: '/me/account-deletion', headers: a.headers })).json()
        .status,
    ).toBe('cancelled');
    await prisma.user.update({ where: { id: a.id }, data: { phone: null } });
  });

  it("murojaatlar: yaratish, ro'yxat, javob, IDOR, ichki izoh yashirin, admin bilan bir jadval", async () => {
    const bad = await http({
      method: 'POST',
      url: '/support/tickets',
      headers: a.headers,
      payload: { subject: 'x', category: 'payment', body: 'qisqa' },
    });
    expect(bad.statusCode).toBe(400);
    expect(
      (
        await http({
          method: 'POST',
          url: '/support/tickets',
          headers: a.headers,
          payload: {
            subject: "To'lov",
            category: 'artist',
            body: "Pul yechildi lekin premium yo'q",
          },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await http({
          method: 'POST',
          url: '/support/tickets',
          payload: {
            subject: "To'lov o'tmadi",
            category: 'payment',
            body: "Pul yechildi lekin premium yo'q",
          },
        })
      ).statusCode,
    ).toBe(401);

    const created = await http({
      method: 'POST',
      url: '/support/tickets',
      headers: a.headers,
      payload: {
        subject: "To'lov o'tmadi",
        category: 'payment',
        body: "Pul yechildi lekin premium yo'q",
      },
    });
    expect(created.statusCode).toBe(201);
    const t = created.json();
    expect(t).toMatchObject({
      subject: "To'lov o'tmadi",
      category: 'payment',
      status: 'open',
      awaitingYou: false,
    });
    expect(t.number).toBeGreaterThan(0);
    expect(t.messages).toHaveLength(1);
    expect(t.messages[0]).toMatchObject({
      fromStaff: false,
      body: "Pul yechildi lekin premium yo'q",
      attachments: [],
    });
    expect(
      await prisma.auditLog.count({ where: { action: 'support.ticket_created', entityId: t.id } }),
    ).toBe(1);

    // IDOR: boshqa foydalanuvchi ko'ra/yoza olmaydi
    expect(
      (await http({ method: 'GET', url: `/support/tickets/${t.id}`, headers: b.headers }))
        .statusCode,
    ).toBe(404);
    expect(
      (
        await http({
          method: 'POST',
          url: `/support/tickets/${t.id}/messages`,
          headers: b.headers,
          payload: { body: 'begona xabar matni' },
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (await http({ method: 'GET', url: '/support/tickets', headers: b.headers })).json().items,
    ).toEqual([]);

    // Admin sahifasi shu murojaatni ko'radi va javob beradi (ichki izoh ham)
    expect(
      (await http({ method: 'GET', url: '/admin/support/tickets', headers: bearer(plain.at) }))
        .statusCode,
    ).toBe(403);
    const adminList = (
      await http({ method: 'GET', url: '/admin/support/tickets', headers: bearer(supportStaff.at) })
    ).json();
    expect(adminList.find((x: { id: string }) => x.id === t.id)).toMatchObject({
      subject: "To'lov o'tmadi",
      userName: 'Aziza',
      status: 'open',
    });
    await http({
      method: 'POST',
      url: `/admin/support/tickets/${t.id}/replies`,
      headers: bearer(supportStaff.at),
      payload: { body: 'ICHKI: karta tekshirilsin', internal: true },
    });
    const rep = await http({
      method: 'POST',
      url: `/admin/support/tickets/${t.id}/replies`,
      headers: bearer(supportStaff.at),
      payload: { body: 'Tekshirdik, premium yoqildi' },
    });
    expect(rep.statusCode).toBeLessThan(300);

    const mine = (
      await http({ method: 'GET', url: '/support/tickets', headers: a.headers })
    ).json();
    expect(mine.items[0]).toMatchObject({ id: t.id, status: 'pending_user', awaitingYou: true });
    const detail = (
      await http({ method: 'GET', url: `/support/tickets/${t.id}`, headers: a.headers })
    ).json();
    expect(detail.messages.map((m: { body: string }) => m.body)).toEqual([
      "Pul yechildi lekin premium yo'q",
      'Tekshirdik, premium yoqildi',
    ]);
    expect(JSON.stringify(detail)).not.toContain('ICHKI');

    const replied = (
      await http({
        method: 'POST',
        url: `/support/tickets/${t.id}/messages`,
        headers: a.headers,
        payload: { body: 'Rahmat, ishladi!!' },
      })
    ).json();
    expect(replied).toMatchObject({ status: 'pending_staff', awaitingYou: false });
    expect(
      (
        await http({ method: 'POST', url: `/support/tickets/${t.id}/resolve`, headers: a.headers })
      ).json().status,
    ).toBe('resolved');
    expect(
      (await http({ method: 'POST', url: `/support/tickets/${t.id}/resolve`, headers: b.headers }))
        .statusCode,
    ).toBe(404);
    // Yopilgan murojaatga yozib bo'lmaydi
    await prisma.supportTicket.update({ where: { id: t.id }, data: { status: 'closed' } });
    expect(
      (
        await http({
          method: 'POST',
          url: `/support/tickets/${t.id}/messages`,
          headers: a.headers,
          payload: { body: 'yana bir savol bor' },
        })
      ).json().code,
    ).toBe('TICKET_CLOSED');
  });

  it("murojaat ilovalari: faqat o'zi yuklagan maxfiy fayl, egasi yuklab oladi", async () => {
    const bad = await http({
      method: 'POST',
      url: '/support/attachments',
      headers: a.headers,
      payload: { filename: 'x.exe', contentType: 'application/x-msdownload', sizeBytes: 100 },
    });
    expect(bad.statusCode).toBe(400);
    expect(
      (
        await http({
          method: 'POST',
          url: '/support/attachments',
          headers: a.headers,
          payload: { filename: 'big.png', contentType: 'image/png', sizeBytes: 50 * 1024 * 1024 },
        })
      ).statusCode,
    ).toBe(400);
    const up = await http({
      method: 'POST',
      url: '/support/attachments',
      headers: a.headers,
      payload: { filename: 'chek.png', contentType: 'image/png', sizeBytes: 1234 },
    });
    expect(up.statusCode).toBe(201);
    const assetId = up.json().assetId as string;
    // Yuklanmagan (pending_upload) — rad
    const payload = {
      subject: 'Chek ilova qilindi',
      category: 'payment',
      body: "Chek rasmini yubordim, ko'ring",
      attachmentAssetIds: [assetId],
    };
    expect(
      (await http({ method: 'POST', url: '/support/tickets', headers: a.headers, payload })).json()
        .code,
    ).toBe('ATTACHMENT_INVALID');
    await prisma.mediaAsset.update({ where: { id: assetId }, data: { status: 'uploaded' } });
    // Boshqa foydalanuvchi a'ning faylini biriktira olmaydi
    expect(
      (await http({ method: 'POST', url: '/support/tickets', headers: b.headers, payload })).json()
        .code,
    ).toBe('ATTACHMENT_INVALID');
    const t = (
      await http({ method: 'POST', url: '/support/tickets', headers: a.headers, payload })
    ).json();
    expect(t.messages[0].attachments).toEqual([
      { id: assetId, filename: 'chek.png', contentType: 'image/png' },
    ]);
    // Bir marta biriktirilgan fayl qayta ishlatilmaydi
    expect(
      (
        await http({
          method: 'POST',
          url: `/support/tickets/${t.id}/messages`,
          headers: a.headers,
          payload: { body: "yana o'sha fayl", attachmentAssetIds: [assetId] },
        })
      ).json().code,
    ).toBe('ATTACHMENT_INVALID');
    const dl = await http({
      method: 'GET',
      url: `/support/tickets/${t.id}/attachments/${assetId}`,
      headers: a.headers,
    });
    expect(dl.statusCode).toBe(200);
    expect(dl.json().url).toContain('X-Amz-Signature');
    expect(
      (
        await http({
          method: 'GET',
          url: `/support/tickets/${t.id}/attachments/${assetId}`,
          headers: b.headers,
        })
      ).statusCode,
    ).toBe(404);
  });

  it('murojaat chegaralari: kunlik va ochiq murojaatlar (settings)', async () => {
    await flushRedis(); // IP throttler hisoblagichi (oldingi testlar) — bu yerda foydalanuvchi chegaralari tekshiriladi
    await setSetting(app, 'support_open_tickets_max', 1);
    const body = {
      subject: 'Ilova sekin ishlayapti',
      category: 'technical',
      body: "Qo'shiqlar sekin yuklanmoqda",
    };
    expect(
      (await http({ method: 'POST', url: '/support/tickets', headers: b.headers, payload: body }))
        .statusCode,
    ).toBe(201);
    expect(
      (
        await http({ method: 'POST', url: '/support/tickets', headers: b.headers, payload: body })
      ).json().code,
    ).toBe('SUPPORT_TOO_MANY_OPEN');
    await setSetting(app, 'support_open_tickets_max', 10);
    await setSetting(app, 'support_tickets_per_day', 2);
    expect(
      (await http({ method: 'POST', url: '/support/tickets', headers: b.headers, payload: body }))
        .statusCode,
    ).toBe(201);
    const limited = await http({
      method: 'POST',
      url: '/support/tickets',
      headers: b.headers,
      payload: body,
    });
    expect(limited.statusCode).toBe(429);
    expect(limited.json().code).toBe('SUPPORT_RATE_LIMITED');
  });

  it("shikoyatlar: trek/pleylist/profil/izoh, takrorlanmaydi, o'z kontenti va yopiq pleylist rad", async () => {
    const track = await http({
      method: 'POST',
      url: '/reports',
      headers: a.headers,
      payload: {
        targetType: 'track',
        targetId: cat.trackIds[0],
        reason: 'copyright',
        details: "Bu mening qo'shig'im",
      },
    });
    expect(track.statusCode).toBe(201);
    expect(track.json().created).toBe(true);
    expect(
      (
        await http({
          method: 'POST',
          url: '/reports',
          headers: a.headers,
          payload: { targetType: 'track', targetId: cat.trackIds[0], reason: 'copyright' },
        })
      ).json(),
    ).toEqual({ reportId: track.json().reportId, created: false });
    // Sabab nishonga mos emas
    expect(
      (
        await http({
          method: 'POST',
          url: '/reports',
          headers: a.headers,
          payload: { targetType: 'track', targetId: cat.trackIds[0], reason: 'impersonation' },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await http({
          method: 'POST',
          url: '/reports',
          payload: { targetType: 'track', targetId: cat.trackIds[0], reason: 'copyright' },
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await http({
          method: 'POST',
          url: '/reports',
          headers: a.headers,
          payload: {
            targetType: 'track',
            targetId: '00000000-0000-4000-8000-000000000000',
            reason: 'copyright',
          },
        })
      ).statusCode,
    ).toBe(404);

    expect(
      (
        await http({
          method: 'POST',
          url: '/reports',
          headers: a.headers,
          payload: { targetType: 'user', targetId: a.id, reason: 'spam' },
        })
      ).json().code,
    ).toBe('REPORT_OWN_CONTENT');
    expect(
      (
        await http({
          method: 'POST',
          url: '/reports',
          headers: a.headers,
          payload: { targetType: 'user', targetId: b.id, reason: 'impersonation' },
        })
      ).statusCode,
    ).toBe(201);

    const pub = await prisma.playlist.create({
      data: {
        ownerUserId: b.id,
        title: 'Reklama pleylisti',
        description: 'spam spam',
        visibility: 'public',
        shareToken: 'tok-pub-w25',
      },
    });
    const priv = await prisma.playlist.create({
      data: {
        ownerUserId: b.id,
        title: 'Yopiq',
        visibility: 'private',
        shareToken: 'tok-priv-w25',
      },
    });
    expect(
      (
        await http({
          method: 'POST',
          url: '/reports',
          headers: a.headers,
          payload: { targetType: 'playlist', targetId: priv.id, reason: 'spam' },
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await http({
          method: 'POST',
          url: '/reports',
          headers: b.headers,
          payload: { targetType: 'playlist', targetId: pub.id, reason: 'spam' },
        })
      ).json().code,
    ).toBe('REPORT_OWN_CONTENT');
    const pr = await http({
      method: 'POST',
      url: '/reports',
      headers: a.headers,
      payload: { targetType: 'playlist', targetId: pub.id, reason: 'spam' },
    });
    expect(pr.statusCode).toBe(201);

    const comment = await prisma.comment.create({
      data: { userId: b.id, trackId: cat.trackIds[1], body: 'yomon izoh' },
    });
    const cr = await http({
      method: 'POST',
      url: '/reports',
      headers: a.headers,
      payload: { targetType: 'comment', targetId: comment.id, reason: 'abuse' },
    });
    expect(cr.json().created).toBe(true);
    expect(
      await prisma.report.count({ where: { targetType: 'comment', targetId: comment.id } }),
    ).toBe(1);
    expect(
      await prisma.auditLog.count({ where: { actorUserId: a.id, action: 'report.created' } }),
    ).toBe(4);
    // Audit'da shikoyat matni yo'q
    expect(
      JSON.stringify(await prisma.auditLog.findMany({ where: { action: 'report.created' } })),
    ).not.toContain('mening');

    // Admin: ro'yxat (nishon ko'rinishi bilan), ruxsat, qarorlar
    expect(
      (await http({ method: 'GET', url: '/admin/trust/reports', headers: bearer(plain.at) }))
        .statusCode,
    ).toBe(403);
    const list = (
      await http({ method: 'GET', url: '/admin/trust/reports', headers: bearer(trust.at) })
    ).json();
    const row = (id: string) => list.find((x: { id: string }) => x.id === id);
    expect(row(track.json().reportId)).toMatchObject({
      targetType: 'track',
      reason: 'copyright',
      reporter: 'Aziza',
      openCount: 1,
      target: { visible: true },
    });
    expect(row(pr.json().reportId).target).toMatchObject({
      title: 'Reklama pleylisti',
      subtitle: 'Bobur',
      excerpt: 'spam spam',
      visible: true,
      ownerUserId: b.id,
    });
    expect(row(cr.json().reportId).comment.body).toBe('yomon izoh');

    // Trekni bu yerda olib tashlab bo'lmaydi; resolve izohsiz — 400
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/trust/reports/${track.json().reportId}/decision`,
          headers: bearer(trust.at),
          payload: { decision: 'remove_content' },
        })
      ).json().code,
    ).toBe('UNSUPPORTED_TARGET');
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/trust/reports/${track.json().reportId}/decision`,
          headers: bearer(trust.at),
          payload: { decision: 'resolve' },
        })
      ).json().code,
    ).toBe('REASON_REQUIRED');
    const res = await http({
      method: 'POST',
      url: `/admin/trust/reports/${track.json().reportId}/decision`,
      headers: bearer(trust.at),
      payload: { decision: 'resolve', note: 'Takedown ochildi' },
    });
    expect(res.json()).toEqual({ id: track.json().reportId, status: 'resolved' });

    // Pleylistni yopish: private + egasi qayta ochiq qila olmaydi
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/trust/reports/${pr.json().reportId}/decision`,
          headers: bearer(trust.at),
          payload: { decision: 'remove_content', note: 'spam' },
        })
      ).statusCode,
    ).toBe(200);
    expect((await prisma.playlist.findUniqueOrThrow({ where: { id: pub.id } })).visibility).toBe(
      'private',
    );
    const reopen = await http({
      method: 'PATCH',
      url: `/playlists/${pub.id}`,
      headers: b.headers,
      payload: { visibility: 'public' },
    });
    expect(reopen.statusCode).toBe(403);
    expect(reopen.json().code).toBe('PLAYLIST_HIDDEN_BY_MODERATION');
    expect(
      (
        await http({
          method: 'PATCH',
          url: `/playlists/${pub.id}`,
          headers: b.headers,
          payload: { title: 'Yangi nom' },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      await prisma.auditLog.count({
        where: {
          actorUserId: trust.userId,
          action: { in: ['report.resolve', 'report.remove_content'] },
        },
      }),
    ).toBe(2);

    const closed = (
      await http({
        method: 'GET',
        url: '/admin/trust/reports?status=resolved',
        headers: bearer(trust.at),
      })
    ).json();
    expect(closed.find((x: { id: string }) => x.id === track.json().reportId)).toMatchObject({
      status: 'resolved',
      resolutionNote: 'Takedown ochildi',
    });
  });

  it('shikoyat chegarasi: soatlik (settings)', async () => {
    await setSetting(app, 'reports_per_hour', 1);
    const c = await makeUser(app, { name: 'Cobra' });
    expect(
      (
        await http({
          method: 'POST',
          url: '/reports',
          headers: c.headers,
          payload: { targetType: 'artist', targetId: cat.artistId, reason: 'impersonation' },
        })
      ).statusCode,
    ).toBe(201);
    const limited = await http({
      method: 'POST',
      url: '/reports',
      headers: c.headers,
      payload: { targetType: 'album', targetId: cat.albumId, reason: 'wrong_metadata' },
    });
    expect(limited.statusCode).toBe(429);
    expect(limited.json().code).toBe('REPORT_RATE_LIMITED');
  });
});
