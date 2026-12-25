/**
 * Admin UI bo'shliqlari (W26) uchun API kafolatlari: maxfiy javoblar keshlanmaydi (no-store), ariza hujjatlari meta +
 * auditlanadigan imzolangan havola, xodim 2FA enrolment tokeni (o'ziga/oddiy foydalanuvchiga/2FA yoqilganga — yo'q),
 * tasdiqdan keyingi bir martalik token faqat tasdiqlash javobida.
 */
import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { randomUUID } from 'node:crypto';
import { PartnerApplicationCrypto } from '../src/partners/partner-application.crypto';
import { AdminFixture, bearer, type Staff } from './admin-helpers';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

describe("Admin UI bo'shliqlari: maxfiy javoblar va xodim 2FA", () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let fx: AdminFixture;
  let partner: Staff;
  let admins: Staff;
  let admins2: Staff;
  let plain: Staff;

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    fx = new AdminFixture(app, http);
    await resetDb(fx.prisma);
    partner = await fx.staff('+998903002601', 'partners.manage');
    admins = await fx.staff('+998903002602', 'admins.manage', 'users.read');
    admins2 = await fx.staff('+998903002603', 'admins.manage', 'users.read');
    plain = await fx.staff('+998903002604', 'users.read');
  });

  after(async () => {
    await app.close();
  });

  it('ariza: decrypt hujjat metasini qaytaradi va keshlanmaydi; hujjat havolasi faqat shu arizaniki, auditda', async () => {
    const applicant = await fx.listener('+998903002605');
    const id = randomUUID();
    const doc = await fx.prisma.mediaAsset.create({
      data: {
        kind: 'document',
        usage: 'other',
        status: 'uploaded',
        bucket: 'zornavo-private',
        storageKey: `partner-docs/${id}/passport.pdf`,
        mimeType: 'application/pdf',
        sizeBytes: 123456n,
        originalFilename: 'passport.pdf',
        uploadedById: applicant.userId,
      },
    });
    const foreign = await fx.prisma.mediaAsset.create({
      data: {
        kind: 'document',
        usage: 'other',
        status: 'uploaded',
        bucket: 'zornavo-private',
        storageKey: 'partner-docs/other/x.pdf',
        mimeType: 'application/pdf',
      },
    });
    const payloadEnc = app
      .get(PartnerApplicationCrypto)
      .seal(id, {
        kind: 'artist',
        fullName: 'Asal Karimova',
        birthDate: '1996-03-01',
        phone: '+998903002605',
        pinfl: '32109876543210',
      });
    await fx.prisma.partnerApplication.create({
      data: {
        id,
        userId: applicant.userId,
        kind: 'artist',
        status: 'submitted',
        submittedAt: new Date(),
        payloadEnc,
        documentAssetIds: [doc.id],
        summary: { displayName: 'Asal', genres: ['pop'], links: [] },
      },
    });

    // ruxsatsiz — yo'q
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/partners/applications/${id}/decrypt`,
          headers: bearer(plain.at),
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await http({
          method: 'GET',
          url: `/admin/partners/applications/${id}/documents/${doc.id}`,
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
    expect(dec.headers['cache-control']).toBe('no-store');
    expect(dec.json().files).toEqual([
      { id: doc.id, filename: 'passport.pdf', mimeType: 'application/pdf', sizeBytes: 123456 },
    ]);
    expect(dec.json().documents).toEqual([doc.id]);

    const url = await http({
      method: 'GET',
      url: `/admin/partners/applications/${id}/documents/${doc.id}`,
      headers: bearer(partner.at),
    });
    expect(url.statusCode).toBe(200);
    expect(url.headers['cache-control']).toBe('no-store');
    expect(typeof url.json().url).toBe('string');
    // I-7: PDF — inline (yangi oynada ko'rinadi, bo'sh oyna qolmaydi), to'g'ri Content-Type bilan
    expect(url.json().disposition).toBe('inline');
    const signed = new URL(url.json().url);
    expect(signed.searchParams.get('response-content-disposition')).toBe(
      'inline; filename="passport.pdf"',
    );
    expect(signed.searchParams.get('response-content-type')).toBe('application/pdf');
    expect(
      await fx.prisma.auditLog.count({
        where: { action: 'partner.application.document', entityId: id },
      }),
    ).toBe(1);
    // Ko'rsatib bo'lmaydigan tur (HTML/SVG/docx) — attachment (skript inline bajarilmaydi)
    const html = await fx.prisma.mediaAsset.create({
      data: {
        kind: 'document',
        usage: 'other',
        status: 'uploaded',
        bucket: 'zornavo-private',
        storageKey: `partner-docs/${id}/x.html`,
        mimeType: 'text/html',
        originalFilename: 'x.html',
      },
    });
    await fx.prisma.partnerApplication.update({
      where: { id },
      data: { documentAssetIds: { push: html.id } },
    });
    const att = (
      await http({
        method: 'GET',
        url: `/admin/partners/applications/${id}/documents/${html.id}`,
        headers: bearer(partner.at),
      })
    ).json();
    expect(att.disposition).toBe('attachment');
    expect(new URL(att.url).searchParams.get('response-content-disposition')).toBe(
      'attachment; filename="x.html"',
    );
    expect(new URL(att.url).searchParams.get('response-content-type')).toBeNull();

    // boshqa arizaning (yoki umuman bog'lanmagan) fayli — 404 (IDOR), mavjud bo'lmagan ariza — 404, noto'g'ri ID — 400
    expect(
      (
        await http({
          method: 'GET',
          url: `/admin/partners/applications/${id}/documents/${foreign.id}`,
          headers: bearer(partner.at),
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await http({
          method: 'GET',
          url: `/admin/partners/applications/${randomUUID()}/documents/${doc.id}`,
          headers: bearer(partner.at),
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await http({
          method: 'GET',
          url: `/admin/partners/applications/${id}/documents/not-a-uuid`,
          headers: bearer(partner.at),
        })
      ).statusCode,
    ).toBe(400);
  });

  it("enrolment tokeni: faqat 2FA siz xodimga, o'ziga emas, ruxsat bilan; javob keshlanmaydi", async () => {
    const listener = await fx.listener('+998903002606');
    const fresh = await fx.listener('+998903002607');
    await fx.prisma.userRole.create({ data: { userId: fresh.userId, role: 'staff' } });

    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/users/${fresh.userId}/mfa-enrolment-token`,
          headers: bearer(plain.at),
        })
      ).statusCode,
    ).toBe(403);
    await fx.stepUp(admins);
    const self = await http({
      method: 'POST',
      url: `/admin/users/${admins.userId}/mfa-enrolment-token`,
      headers: bearer(admins.at),
    });
    expect(self.statusCode).toBe(403);
    expect(self.json().code).toBe('FOUR_EYES_SELF');
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/users/${listener.userId}/mfa-enrolment-token`,
          headers: bearer(admins.at),
        })
      ).statusCode,
    ).toBe(404);
    const enabled = await http({
      method: 'POST',
      url: `/admin/users/${admins2.userId}/mfa-enrolment-token`,
      headers: bearer(admins.at),
    });
    expect(enabled.statusCode).toBe(409);
    expect(enabled.json().code).toBe('MFA_ALREADY_ENABLED');
    expect(
      (
        await http({
          method: 'POST',
          url: '/admin/users/not-a-uuid/mfa-enrolment-token',
          headers: bearer(admins.at),
        })
      ).statusCode,
    ).toBe(400);

    const ok = await http({
      method: 'POST',
      url: `/admin/users/${fresh.userId}/mfa-enrolment-token`,
      headers: bearer(admins.at),
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.headers['cache-control']).toBe('no-store');
    expect(ok.json().token.length).toBeGreaterThan(20);
    expect(new Date(ok.json().expiresAt).getTime()).toBeGreaterThan(Date.now());
    const audit = await fx.prisma.auditLog.findFirstOrThrow({
      where: { action: 'auth.mfa.enrolment_token.issue', entityId: fresh.userId },
    });
    expect(JSON.stringify(audit)).not.toContain(ok.json().token);
  });

  it("2FA tiklash tasdig'i: bir martalik token faqat tasdiqlash javobida (no-store), ro'yxatda yo'q", async () => {
    const lost = await fx.staff('+998903002608', 'users.read');
    const req = await http({
      method: 'POST',
      url: `/admin/users/${lost.userId}/staff-mfa-reset`,
      headers: bearer(admins.at),
      payload: { reason: "telefon yo'qolgan, video orqali tasdiqlandi" },
    });
    expect(req.statusCode).toBe(202);
    const approvalId: string = req.json().approvalRequest.id;
    // o'z so'rovini tasdiqlay olmaydi
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/approval-requests/${approvalId}/approve`,
          headers: bearer(admins.at),
          payload: {},
        })
      ).statusCode,
    ).toBe(403);
    await fx.stepUp(admins2);
    const ok = await http({
      method: 'POST',
      url: `/admin/approval-requests/${approvalId}/approve`,
      headers: bearer(admins2.at),
      payload: {},
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.headers['cache-control']).toBe('no-store');
    const token: string = ok.json().result.enrolment.token;
    expect(token.length).toBeGreaterThan(20);
    const list = await http({
      method: 'GET',
      url: '/admin/approval-requests',
      headers: bearer(admins2.at),
    });
    expect(JSON.stringify(list.json())).not.toContain(token);
  });
});
