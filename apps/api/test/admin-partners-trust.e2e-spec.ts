/** Admin hamkorlar (arizalar, da'volar, leybl bog'lanishlari, shartnomalar) va ishonch (firibgarlik, takedown, shikoyatlar). */
import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { createHash, randomUUID } from 'node:crypto';
import { PartnerApplicationCrypto } from '../src/partners/partner-application.crypto';
import { AdminFixture, bearer, type Staff } from './admin-helpers';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

describe('Admin hamkorlar va ishonch', () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let fx: AdminFixture;
  let partner: Staff;
  let trust: Staff;
  let trust2: Staff;
  let plain: Staff;

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    fx = new AdminFixture(app, http);
    await resetDb(fx.prisma);
    partner = await fx.staff('+998903000501', 'partners.manage', 'contracts.manage');
    trust = await fx.staff(
      '+998903000502',
      'fraud.review',
      'copyright.manage',
      'moderation.review',
    );
    trust2 = await fx.staff('+998903000503', 'copyright.manage');
    plain = await fx.staff('+998903000504', 'users.read');
  });

  after(async () => {
    await app.close();
  });

  it('artist arizasi: shifr faqat ruxsat bilan ochiladi (audit), tasdiq artist + owner yaratadi', async () => {
    const applicant = await fx.listener('+998903000505');
    const id = randomUUID();
    const payloadEnc = app.get(PartnerApplicationCrypto).seal(id, {
      kind: 'artist',
      fullName: 'Ali Valiyev',
      birthDate: '1995-01-01',
      phone: '+998903000505',
      pinfl: '12345678901234',
    });
    await fx.prisma.partnerApplication.create({
      data: {
        id,
        userId: applicant.userId,
        kind: 'artist',
        status: 'submitted',
        submittedAt: new Date(),
        payloadEnc,
        summary: { displayName: 'Ali V', genres: ['pop'], links: [] },
      },
    });
    // Studiya arizasi bilan birga yaratiladigan moderatsiya elementi (studio-applications.service).
    const modItem = await fx.prisma.moderationItem.create({
      data: {
        targetType: 'partner_application',
        targetId: id,
        submittedById: applicant.userId,
        snapshot: { kind: 'artist' },
      },
    });

    expect(
      (
        await http({
          method: 'GET',
          url: '/admin/partners/applications',
          headers: bearer(plain.at),
        })
      ).statusCode,
    ).toBe(403);
    const list = await http({
      method: 'GET',
      url: '/admin/partners/applications?status=open',
      headers: bearer(partner.at),
    });
    expect(list.statusCode).toBe(200);
    const row = list.json().find((r: { id: string }) => r.id === id);
    expect(row.name).toBe('Ali V');
    expect(JSON.stringify(row)).not.toContain('12345678901234');

    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/partners/applications/${id}/decrypt`,
          headers: bearer(plain.at),
        })
      ).statusCode,
    ).toBe(403);
    const dec = await http({
      method: 'POST',
      url: `/admin/partners/applications/${id}/decrypt`,
      headers: bearer(partner.at),
    });
    expect(dec.statusCode).toBe(200);
    expect(dec.json().payload.pinfl).toBe('12345678901234');
    const audit = await fx.prisma.auditLog.findFirstOrThrow({
      where: { action: 'partner.application.decrypt', entityId: id },
    });
    expect(JSON.stringify(audit)).not.toContain('12345678901234');

    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/partners/applications/${id}/decision`,
          headers: bearer(partner.at),
          payload: { decision: 'reject' },
        })
      ).statusCode,
    ).toBe(400);
    const ok = await http({
      method: 'POST',
      url: `/admin/partners/applications/${id}/decision`,
      headers: bearer(partner.at),
      payload: { decision: 'approve' },
    });
    expect(ok.statusCode).toBe(200);
    expect(
      await fx.prisma.artistMember.count({
        where: { artistId: ok.json().artistId, userId: applicant.userId, role: 'owner' },
      }),
    ).toBe(1);
    expect(
      await fx.prisma.userRole.count({ where: { userId: applicant.userId, role: 'artist' } }),
    ).toBe(1);
    // Ariza qarori moderatsiya elementini ham yopadi (admin "Moderatsiya" hisoblagichida qolmaydi).
    expect(
      (await fx.prisma.moderationItem.findUniqueOrThrow({ where: { id: modItem.id } })).status,
    ).toBe('approved');
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/partners/applications/${id}/decision`,
          headers: bearer(partner.at),
          payload: { decision: 'approve' },
        })
      ).statusCode,
    ).toBe(409);
  });

  it("sahifa da'vosi va leybl ↔ artist bog'lanishi", async () => {
    const claimant = await fx.listener('+998903000506');
    const artist = await fx.artist("Da'vo Artist");
    const c = await fx.prisma.artistProfileClaim.create({
      data: { artistId: artist.id, userId: claimant.userId, message: 'Men shu artistman' },
    });
    const ok = await http({
      method: 'POST',
      url: `/admin/partners/claims/${c.id}/decision`,
      headers: bearer(partner.at),
      payload: { decision: 'approve' },
    });
    expect(ok.statusCode).toBe(200);
    expect(
      await fx.prisma.artistMember.count({
        where: { artistId: artist.id, userId: claimant.userId },
      }),
    ).toBe(1);

    const label = await fx.prisma.label.create({
      data: { name: 'Test Leybl', slug: 'test-leybl', status: 'active' },
    });
    const link = await http({
      method: 'POST',
      url: '/admin/partners/label-artists',
      headers: bearer(partner.at),
      payload: { labelId: label.id, artistId: artist.id },
    });
    expect(link.statusCode).toBeLessThan(300);
    expect(
      (
        await http({
          method: 'POST',
          url: '/admin/partners/label-artists',
          headers: bearer(partner.at),
          payload: { labelId: label.id, artistId: artist.id },
        })
      ).statusCode,
    ).toBe(409);
    const labels = (
      await http({ method: 'GET', url: '/admin/partners/labels', headers: bearer(partner.at) })
    ).json();
    expect(labels.find((l: { id: string }) => l.id === label.id).artists).toBe(1);
    expect(
      (
        await http({
          method: 'DELETE',
          url: `/admin/partners/label-artists/${link.json().id}`,
          headers: bearer(partner.at),
          payload: { reason: 'shartnoma tugadi' },
        })
      ).statusCode,
    ).toBe(204);
  });

  it('leybl tahriri: nom va STIR tekshiriladi, ruxsat va audit (STIR yashirilgan)', async () => {
    const label = await fx.prisma.label.create({
      data: {
        name: 'Eski Leybl',
        slug: 'eski-leybl',
        status: 'active',
        taxId: '305123456',
        autoApprove: true,
      },
    });
    const patch = (at: string, payload: Record<string, unknown>) =>
      http({
        method: 'PATCH',
        url: `/admin/partners/labels/${label.id}`,
        headers: bearer(at),
        payload,
      });
    expect((await patch(plain.at, { name: 'Yangi' })).statusCode).toBe(403);
    for (const bad of [
      { name: ' x ' },
      { name: 'a'.repeat(161) },
      { inn: '12345' },
      { inn: '305***56' },
      { ownerUserId: partner.userId },
    ])
      expect((await patch(partner.at, bad)).statusCode).toBe(400);

    const ok = await patch(partner.at, {
      name: '  Yangi Leybl ',
      inn: '306987654',
      verified: true,
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({
      id: label.id,
      name: 'Yangi Leybl',
      inn: '306***54',
      verified: true,
      status: 'active',
    });
    // Yuborilmagan maydonlar va slug (manzil) o'zgarmaydi.
    expect(await fx.prisma.label.findUniqueOrThrow({ where: { id: label.id } })).toMatchObject({
      taxId: '306987654',
      slug: 'eski-leybl',
      autoApprove: true,
    });
    const change = await fx.prisma.entityChange.findFirstOrThrow({
      where: { entityType: 'label', entityId: label.id },
    });
    expect(change.actorUserId).toBe(partner.userId);
    expect(change.diff).toMatchObject({
      name: { from: 'Eski Leybl', to: 'Yangi Leybl' },
      innMasked: { from: '305***56', to: '306***54' },
      verified: { from: false, to: true },
    });
    expect(JSON.stringify(change.diff)).not.toMatch(/305123456|306987654/);
  });

  it("shartnoma: qoralama → chop etish (o'zgarmas), imzo va qarshi imzo", async () => {
    const tpl = await http({
      method: 'POST',
      url: '/admin/contracts/templates',
      headers: bearer(partner.at),
      payload: {
        code: 'artist-test',
        audience: 'artist',
        title: { 'uz-Latn': 'Artist shartnomasi' },
      },
    });
    expect(tpl.statusCode).toBeLessThan(300);
    const html = await http({
      method: 'POST',
      url: `/admin/contracts/templates/${tpl.json().id}/draft`,
      headers: bearer(partner.at),
      payload: { texts: { 'uz-Latn': '<b>x</b>' } },
    });
    expect(html.statusCode).toBe(400);
    const draft = await http({
      method: 'POST',
      url: `/admin/contracts/templates/${tpl.json().id}/draft`,
      headers: bearer(partner.at),
      payload: { texts: { 'uz-Latn': 'Shartnoma matni v1' }, changelog: 'Birinchi' },
    });
    expect(draft.json().version).toBe(1);
    const pub = await http({
      method: 'POST',
      url: `/admin/contracts/versions/${draft.json().id}/publish`,
      headers: bearer(partner.at),
      payload: {},
    });
    expect(pub.statusCode).toBe(200);
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/contracts/versions/${draft.json().id}/publish`,
          headers: bearer(partner.at),
          payload: {},
        })
      ).json().code,
    ).toBe('VERSION_IMMUTABLE');
    // keyingi qoralama — yangi versiya, chop etilgani o'zgarmaydi
    const v2 = await http({
      method: 'POST',
      url: `/admin/contracts/templates/${tpl.json().id}/draft`,
      headers: bearer(partner.at),
      payload: { texts: { 'uz-Latn': 'v2' } },
    });
    expect(v2.json().version).toBe(2);
    const v1Text = await fx.prisma.contractVersionText.findFirstOrThrow({
      where: { versionId: draft.json().id },
    });
    expect(v1Text.body).toBe('Shartnoma matni v1');

    const signer = await fx.listener('+998903000507');
    const sig = await fx.prisma.contractSignature.create({
      data: {
        versionId: draft.json().id,
        signerUserId: signer.userId,
        method: 'sms_otp',
        locale: 'uz-Latn',
        textSha256: createHash('sha256').update('Shartnoma matni v1').digest('hex'),
        ip: '10.0.0.1',
        userAgent: 'test',
      },
    });
    const list = (
      await http({ method: 'GET', url: '/admin/contracts/signatures', headers: bearer(partner.at) })
    ).json();
    expect(list.find((s: { id: string }) => s.id === sig.id).countersignedAt).toBeNull();
    const cs = await http({
      method: 'POST',
      url: `/admin/contracts/signatures/${sig.id}/countersign`,
      headers: bearer(partner.at),
      payload: {},
    });
    expect(cs.statusCode).toBe(200);
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/contracts/signatures/${sig.id}/countersign`,
          headers: bearer(partner.at),
          payload: {},
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/contracts/signatures/${sig.id}/countersign`,
          headers: bearer(plain.at),
          payload: {},
        })
      ).statusCode,
    ).toBe(403);
  });

  it('firibgarlik: tasdiqlash tinglashlarni royaltidan chiqaradi, qayta ochish qaytaradi', async () => {
    const artist = await fx.artist('Fraud Artist');
    const t = await fx.track(artist.id, { status: 'published' });
    const listener = await fx.listener('+998903000508');
    const now = Date.now();
    for (let i = 0; i < 3; i++) {
      await fx.prisma.playEvent.create({
        data: {
          occurredAt: new Date(now - (i + 1) * 60_000),
          clientEventId: randomUUID(),
          userId: listener.userId,
          trackId: t.id,
          rightsHolderType: 'artist',
          rightsHolderId: artist.id,
          durationListenedMs: 31_000,
          trackDurationMs: 180_000,
          counted: true,
        },
      });
    }
    const flag = await fx.prisma.fraudFlag.create({
      data: {
        targetType: 'track',
        targetId: t.id,
        rule: 'looping',
        score: 88,
        details: { plays: 3, devices: 1, ips: 1 },
        periodStart: new Date(now - 3600_000),
        periodEnd: new Date(now),
      },
    });
    expect(
      (await http({ method: 'GET', url: '/admin/trust/fraud-flags', headers: bearer(plain.at) }))
        .statusCode,
    ).toBe(403);
    const list = (
      await http({
        method: 'GET',
        url: '/admin/trust/fraud-flags?status=open',
        headers: bearer(trust.at),
      })
    ).json();
    expect(list[0]).toMatchObject({
      id: flag.id,
      pattern: 'looping',
      trackTitle: t.title,
      suspiciousStreams: 3,
    });
    const ex = await http({
      method: 'POST',
      url: `/admin/trust/fraud-flags/${flag.id}/decision`,
      headers: bearer(trust.at),
      payload: { decision: 'exclude' },
    });
    expect(ex.statusCode).toBe(200);
    expect(ex.json()).toMatchObject({ status: 'excluded', playsAffected: 3 });
    expect(await fx.prisma.playEvent.count({ where: { trackId: t.id, fraudFlagged: true } })).toBe(
      3,
    );
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/trust/fraud-flags/${flag.id}/decision`,
          headers: bearer(trust.at),
          payload: { decision: 'exclude' },
        })
      ).statusCode,
    ).toBe(409);
    const re = await http({
      method: 'POST',
      url: `/admin/trust/fraud-flags/${flag.id}/decision`,
      headers: bearer(trust.at),
      payload: { decision: 'reopen' },
    });
    expect(re.json().status).toBe('open');
    expect(await fx.prisma.playEvent.count({ where: { trackId: t.id, fraudFlagged: true } })).toBe(
      0,
    );
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/trust/fraud-flags/${flag.id}/decision`,
          headers: bearer(trust.at),
          payload: { decision: 'nuke' },
        })
      ).statusCode,
    ).toBe(400);
  });

  it("takedown: bildirishnoma → yashirish (royalti ushlanadi) → e'tiroz → qaytarish faqat to'rt ko'z bilan", async () => {
    const artist = await fx.artist('Copyright Artist');
    const t = await fx.track(artist.id, { status: 'published' });
    const create = await http({
      method: 'POST',
      url: '/admin/trust/takedowns',
      headers: bearer(trust.at),
      payload: {
        claimantName: 'Huquq egasi MChJ',
        targetType: 'track',
        targetId: t.id,
        description: 'Bu trek bizning asarimizdan nusxa',
        declarationAccepted: true,
      },
    });
    expect(create.statusCode).toBeLessThan(300);
    const id = create.json().id;
    expect(create.json().status).toBe('received');
    expect(
      (
        await http({
          method: 'POST',
          url: '/admin/trust/takedowns',
          headers: bearer(trust.at),
          payload: {
            claimantName: 'Boshqa',
            targetType: 'track',
            targetId: t.id,
            description: 'Takroriy bildirishnoma',
            declarationAccepted: true,
          },
        })
      ).statusCode,
    ).toBe(409);

    const hide = await http({
      method: 'POST',
      url: `/admin/trust/takedowns/${id}/actions`,
      headers: bearer(trust.at),
      payload: { action: 'hide' },
    });
    expect(hide.statusCode).toBe(200);
    expect(hide.json().status).toBe('content_hidden');
    const tr = await fx.prisma.track.findUniqueOrThrow({ where: { id: t.id } });
    expect(tr.status).toBe('taken_down');
    expect(tr.takedownReason).toBe('copyright');
    expect(await fx.prisma.royaltyHold.count({ where: { claimId: id, validTo: null } })).toBe(1);

    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/trust/takedowns/${id}/actions`,
          headers: bearer(trust.at),
          payload: { action: 'counter_notice' },
        })
      ).statusCode,
    ).toBe(400);
    const cn = await http({
      method: 'POST',
      url: `/admin/trust/takedowns/${id}/actions`,
      headers: bearer(trust.at),
      payload: { action: 'counter_notice', statement: "Trek o'zimizniki, litsenziya bor" },
    });
    expect(cn.json().status).toBe('disputed');

    const restore = await http({
      method: 'POST',
      url: `/admin/trust/takedowns/${id}/actions`,
      headers: bearer(trust.at),
      payload: { action: 'restore', note: 'Litsenziya tasdiqlandi' },
    });
    expect(restore.statusCode).toBe(202);
    expect((await fx.prisma.track.findUniqueOrThrow({ where: { id: t.id } })).status).toBe(
      'taken_down',
    );
    const approvalId = restore.json().approvalRequest.id;
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/approval-requests/${approvalId}/approve`,
          headers: bearer(trust.at),
          payload: {},
        })
      ).statusCode,
    ).toBe(403);
    const ok = await http({
      method: 'POST',
      url: `/admin/approval-requests/${approvalId}/approve`,
      headers: bearer(trust2.at),
      payload: {},
    });
    expect(ok.statusCode).toBe(200);
    expect((await fx.prisma.track.findUniqueOrThrow({ where: { id: t.id } })).status).toBe(
      'published',
    );
    expect((await fx.prisma.copyrightClaim.findUniqueOrThrow({ where: { id } })).status).toBe(
      'reinstated',
    );
    expect(
      await fx.prisma.royaltyHold.count({ where: { claimId: id, resolution: 'released' } }),
    ).toBe(1);
  });

  it('izoh shikoyatlari: olib tashlash boshqa shikoyatlarni ham yopadi', async () => {
    const artist = await fx.artist('Comment Artist');
    const t = await fx.track(artist.id, { status: 'published' });
    const author = await fx.listener('+998903000509');
    const comment = await fx.prisma.comment.create({
      data: { userId: author.userId, trackId: t.id, body: 'haqoratli izoh' },
    });
    const r1 = await fx.prisma.report.create({
      data: { targetType: 'comment', targetId: comment.id, reason: 'abuse' },
    });
    await fx.prisma.report.create({
      data: { targetType: 'comment', targetId: comment.id, reason: 'hate' },
    });
    expect(
      (await http({ method: 'GET', url: '/admin/trust/reports', headers: bearer(plain.at) }))
        .statusCode,
    ).toBe(403);
    const list = (
      await http({
        method: 'GET',
        url: '/admin/trust/reports?targetType=comment',
        headers: bearer(trust.at),
      })
    ).json();
    expect(list.find((r: { id: string }) => r.id === r1.id).comment.body).toBe('haqoratli izoh');
    const ok = await http({
      method: 'POST',
      url: `/admin/trust/reports/${r1.id}/decision`,
      headers: bearer(trust.at),
      payload: { decision: 'remove_content' },
    });
    expect(ok.statusCode).toBe(200);
    expect((await fx.prisma.comment.findUniqueOrThrow({ where: { id: comment.id } })).status).toBe(
      'removed',
    );
    expect(
      await fx.prisma.report.count({ where: { targetId: comment.id, status: 'resolved' } }),
    ).toBe(2);
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/trust/reports/${r1.id}/decision`,
          headers: bearer(trust.at),
          payload: { decision: 'dismiss' },
        })
      ).statusCode,
    ).toBe(409);
  });
});
