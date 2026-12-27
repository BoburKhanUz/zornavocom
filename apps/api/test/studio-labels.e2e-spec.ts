import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { DOCUMENTS_QUEUE } from '@zornavo/shared';
import { Queue } from 'bullmq';
import { createHash } from 'node:crypto';
import { MockSmsProvider } from '../src/sms/providers/mock.provider';
import { PrismaService } from '../src/prisma/prisma.service';
import { bearer, phoneLogin, smsStepUp } from './studio-helpers';
import { bootApp, flushRedis, injector, lastOtp, resetDb, type Inject } from './utils';

const tokenFrom = (url: string) => new URL(url).searchParams.get('token')!;

/** Studio: leybl (roster, takliflar, ruxsatlar, xodimlar) va shartnomalar (OTP bilan imzo). */
describe('Studio API: leybl va shartnomalar', () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let prisma: PrismaService;
  const u: Record<string, { userId: string; at: string }> = {};
  const ids: Record<string, string> = {};
  const P = {
    owner: '+998904000001',
    manager: '+998904000002',
    artist: '+998904000003',
    stranger: '+998904000004',
    newbie: '+998904000005',
    artist2: '+998904000006',
  };

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    for (const [k, phone] of Object.entries(P)) u[k] = await phoneLogin(app, http, phone);
    const label = await prisma.label.create({
      data: { slug: 'sado', name: 'Sado Records', status: 'active' },
    });
    const otherLabel = await prisma.label.create({
      data: { slug: 'other', name: 'Other Label', status: 'active' },
    });
    ids.label = label.id;
    ids.otherLabel = otherLabel.id;
    await prisma.labelMember.createMany({
      data: [
        { labelId: label.id, userId: u.owner.userId, role: 'owner' },
        { labelId: label.id, userId: u.manager.userId, role: 'manager' },
        { labelId: otherLabel.id, userId: u.stranger.userId, role: 'owner' },
      ],
    });
    const artist = await prisma.artist.create({ data: { slug: 'aziza', name: 'Aziza' } });
    const artist2 = await prisma.artist.create({ data: { slug: 'bek', name: 'Bek' } });
    ids.artist = artist.id;
    ids.artist2 = artist2.id;
    await prisma.artistMember.create({
      data: { artistId: artist.id, userId: u.artist.userId, role: 'owner' },
    });
    await prisma.artistMember.create({
      data: { artistId: artist2.id, userId: u.artist2.userId, role: 'owner' },
    });
  });

  after(async () => {
    await app.close();
  });

  it("leybl profili: ko'rish, manager tahrirlaydi, begona — 404", async () => {
    const g = await http({ method: 'GET', url: '/studio/label', headers: bearer(u.manager.at) });
    expect(g.statusCode).toBe(200);
    expect(g.json()).toMatchObject({ id: ids.label, name: 'Sado Records', role: 'manager' });
    const p = await http({
      method: 'PATCH',
      url: '/studio/label',
      headers: bearer(u.manager.at),
      payload: {
        description: 'Eng yaxshi leybl',
        website: 'https://sado.uz',
        socials: { instagram: 'https://instagram.com/sado' },
      },
    });
    expect(p.statusCode).toBe(200);
    expect(p.json()).toMatchObject({ description: 'Eng yaxshi leybl', website: 'https://sado.uz' });
    expect(
      (
        await http({
          method: 'GET',
          url: `/studio/label?labelId=${ids.label}`,
          headers: bearer(u.stranger.at),
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (await http({ method: 'GET', url: '/studio/label', headers: bearer(u.artist.at) })).json()
        .code,
    ).toBe('NO_LABEL');
    expect(
      (
        await http({
          method: 'PATCH',
          url: '/studio/label',
          headers: bearer(u.manager.at),
          payload: { website: 'not a url' },
        })
      ).statusCode,
    ).toBe(400);
  });

  it('artistni taklif qilish (telefon): SMS havola, qabul, roster, ruxsatlar', async () => {
    const r = await http({
      method: 'POST',
      url: '/studio/label/artists/invite',
      headers: bearer(u.manager.at),
      payload: {
        phone: P.artist,
        permissions: { canUpload: true, canEditProfile: false, canViewRevenue: true },
        message: "Bizga qo'shiling",
      },
    });
    expect(r.statusCode).toBe(201);
    const inv = r.json();
    expect(inv.inviteUrl).toContain('/invitations?token=');
    const row = await prisma.labelInvitation.findUniqueOrThrow({ where: { id: inv.invitationId } });
    expect(row.tokenHash).toBe(createHash('sha256').update(tokenFrom(inv.inviteUrl)).digest('hex'));
    expect(app.get(MockSmsProvider).lastTo(P.artist)).toContain('Sado Records');
    // Takroriy taklif — rad
    expect(
      (
        await http({
          method: 'POST',
          url: '/studio/label/artists/invite',
          headers: bearer(u.manager.at),
          payload: {
            phone: P.artist,
            permissions: { canUpload: true, canEditProfile: true, canViewRevenue: false },
          },
        })
      ).json().code,
    ).toBe('INVITATION_EXISTS');
    // Validatsiya: ruxsatlar majburiy; manzilsiz taklif — ochiq havola (keyin bekor qilinadi)
    expect(
      (
        await http({
          method: 'POST',
          url: '/studio/label/artists/invite',
          headers: bearer(u.manager.at),
          payload: { phone: P.newbie },
        })
      ).statusCode,
    ).toBe(400);
    const open = await http({
      method: 'POST',
      url: '/studio/label/artists/invite',
      headers: bearer(u.manager.at),
      payload: { permissions: { canUpload: true, canEditProfile: true, canViewRevenue: false } },
    });
    expect(open.statusCode).toBe(201);
    expect(
      (
        await http({
          method: 'DELETE',
          url: `/studio/label/invitations/${open.json().invitationId}`,
          headers: bearer(u.manager.at),
        })
      ).statusCode,
    ).toBe(204);
    expect(
      (
        await http({
          method: 'POST',
          url: '/studio/invitations/accept-token',
          headers: bearer(u.artist.at),
          payload: { token: tokenFrom(open.json().inviteUrl) },
        })
      ).json().code,
    ).toBe('INVITATION_NOT_PENDING');
    // Begona leybl nomidan — 404
    expect(
      (
        await http({
          method: 'POST',
          url: `/studio/label/artists/invite?labelId=${ids.label}`,
          headers: bearer(u.stranger.at),
          payload: {
            phone: P.newbie,
            permissions: { canUpload: true, canEditProfile: true, canViewRevenue: false },
          },
        })
      ).statusCode,
    ).toBe(404);

    // Artist o'z takliflarini ko'radi (telefon bo'yicha); begona — ko'rmaydi va qabul qila olmaydi
    const mine = (
      await http({ method: 'GET', url: '/studio/artist/invitations', headers: bearer(u.artist.at) })
    ).json();
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({
      id: inv.invitationId,
      labelName: 'Sado Records',
      status: 'pending',
      permissions: { canEditProfile: false },
    });
    expect(
      (
        await http({ method: 'GET', url: '/studio/invitations', headers: bearer(u.artist2.at) })
      ).json(),
    ).toHaveLength(0);
    expect(
      (
        await http({
          method: 'POST',
          url: `/studio/artist/invitations/${inv.invitationId}/accept`,
          headers: bearer(u.artist2.at),
        })
      ).statusCode,
    ).toBe(404);
    // Token boshqa raqamga yuborilgan — boshqa foydalanuvchi token bilan ham qabul qila olmaydi
    expect(
      (
        await http({
          method: 'POST',
          url: '/studio/invitations/accept-token',
          headers: bearer(u.artist2.at),
          payload: { token: tokenFrom(inv.inviteUrl) },
        })
      ).json().code,
    ).toBe('INVITATION_NOT_FOR_YOU');
    expect(
      (
        await http({
          method: 'POST',
          url: '/studio/invitations/preview-token',
          headers: bearer(u.artist2.at),
          payload: { token: tokenFrom(inv.inviteUrl) },
        })
      ).json().code,
    ).toBe('INVITATION_NOT_FOR_YOU');

    const acc = await http({
      method: 'POST',
      url: `/studio/artist/invitations/${inv.invitationId}/accept`,
      headers: bearer(u.artist.at),
    });
    expect(acc.statusCode).toBe(200);
    expect(acc.json().status).toBe('accepted');
    const link = await prisma.labelArtist.findFirstOrThrow({
      where: { labelId: ids.label, artistId: ids.artist, status: 'active' },
    });
    expect(link).toMatchObject({
      canUpload: true,
      canEditProfile: false,
      canViewRevenue: true,
      invitationId: inv.invitationId,
    });
    expect(
      (
        await http({
          method: 'POST',
          url: `/studio/artist/invitations/${inv.invitationId}/accept`,
          headers: bearer(u.artist.at),
        })
      ).json().code,
    ).toBe('INVITATION_NOT_PENDING');

    const ctx = (
      await http({ method: 'GET', url: '/studio/context', headers: bearer(u.artist.at) })
    ).json();
    expect(ctx.artist.labels.map((l: { labelId: string }) => l.labelId)).toEqual([ids.label]);

    const roster = (
      await http({ method: 'GET', url: '/studio/label/artists', headers: bearer(u.owner.at) })
    ).json();
    expect(roster).toEqual([
      expect.objectContaining({
        artistId: ids.artist,
        status: 'active',
        permissions: { canUpload: true, canEditProfile: false, canViewRevenue: true },
      }),
    ]);
    // Ruxsatlarni o'zgartirish
    const upd = await http({
      method: 'PATCH',
      url: `/studio/label/artists/${ids.artist}`,
      headers: bearer(u.manager.at),
      payload: { permissions: { canUpload: false, canEditProfile: true, canViewRevenue: false } },
    });
    expect(upd.json().permissions).toEqual({
      canUpload: false,
      canEditProfile: true,
      canViewRevenue: false,
    });
    expect(
      (
        await http({
          method: 'PATCH',
          url: `/studio/label/artists/${ids.artist}?labelId=${ids.label}`,
          headers: bearer(u.stranger.at),
          payload: { permissions: { canUpload: true, canEditProfile: true, canViewRevenue: true } },
        })
      ).statusCode,
    ).toBe(404);
  });

  it("artistni artistId bo'yicha taklif, rad etish, token bilan qabul; ko'p leybl", async () => {
    const r = (
      await http({
        method: 'POST',
        url: '/studio/label/artists/invite',
        headers: bearer(u.owner.at),
        payload: {
          artistId: ids.artist2,
          permissions: { canUpload: true, canEditProfile: true, canViewRevenue: false },
        },
      })
    ).json();
    expect(
      (await http({ method: 'GET', url: '/studio/label/artists', headers: bearer(u.owner.at) }))
        .json()
        .find((a: { artistId: string }) => a.artistId === ids.artist2).status,
    ).toBe('invited');
    const dec = await http({
      method: 'POST',
      url: `/studio/invitations/${r.invitationId}/decline`,
      headers: bearer(u.artist2.at),
    });
    expect(dec.json().status).toBe('declined');

    // Boshqa leybl ham artist2ni taklif qiladi — token bilan qabul (artistId biriktirilgan)
    const r2 = (
      await http({
        method: 'POST',
        url: '/studio/label/artists/invite',
        headers: bearer(u.stranger.at),
        payload: {
          artistId: ids.artist2,
          permissions: { canUpload: true, canEditProfile: true, canViewRevenue: false },
        },
      })
    ).json();
    expect(
      (
        await http({
          method: 'POST',
          url: '/studio/invitations/accept-token',
          headers: bearer(u.artist.at),
          payload: { token: tokenFrom(r2.inviteUrl) },
        })
      ).json().code,
    ).toBe('ARTIST_OWNER_REQUIRED');
    // I-11: qabul qilishdan oldin ko'rish — leybl nomi va huquqlar; holat o'zgarmaydi; begonaga / buzuq token — xato
    const pv = await http({
      method: 'POST',
      url: '/studio/invitations/preview-token',
      headers: bearer(u.artist2.at),
      payload: { token: tokenFrom(r2.inviteUrl) },
    });
    expect(pv.statusCode).toBe(200);
    expect(pv.json()).toMatchObject({
      id: r2.invitationId,
      type: 'artist',
      status: 'pending',
      permissions: { canUpload: true, canEditProfile: true, canViewRevenue: false },
    });
    expect(pv.json().labelName).toBe(
      (
        await prisma.labelInvitation.findUniqueOrThrow({
          where: { id: r2.invitationId },
          include: { label: true },
        })
      ).label.name,
    );
    expect(
      (await prisma.labelInvitation.findUniqueOrThrow({ where: { id: r2.invitationId } })).status,
    ).toBe('pending');
    expect(
      (
        await http({
          method: 'POST',
          url: '/studio/invitations/preview-token',
          headers: bearer(u.artist2.at),
          payload: { token: 'x'.repeat(43) },
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await http({
          method: 'POST',
          url: '/studio/invitations/preview-token',
          headers: bearer(u.artist2.at),
          payload: { token: 'short' },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await http({
          method: 'POST',
          url: '/studio/invitations/preview-token',
          payload: { token: tokenFrom(r2.inviteUrl) },
        })
      ).statusCode,
    ).toBe(401);
    const ok = await http({
      method: 'POST',
      url: '/studio/invitations/accept-token',
      headers: bearer(u.artist2.at),
      payload: { token: tokenFrom(r2.inviteUrl) },
    });
    expect(ok.statusCode).toBe(200);
    expect(
      (
        await http({
          method: 'POST',
          url: '/studio/invitations/preview-token',
          headers: bearer(u.artist2.at),
          payload: { token: tokenFrom(r2.inviteUrl) },
        })
      ).json().code,
    ).toBe('INVITATION_NOT_PENDING');
    expect(
      (
        await http({
          method: 'POST',
          url: '/studio/invitations/accept-token',
          headers: bearer(u.artist2.at),
          payload: { token: 'x'.repeat(43) },
        })
      ).statusCode,
    ).toBe(404);

    // Artist1 ikkinchi leyblga ham qo'shiladi (multi-label)
    const r3 = (
      await http({
        method: 'POST',
        url: '/studio/label/artists/invite',
        headers: bearer(u.stranger.at),
        payload: {
          artistId: ids.artist,
          permissions: { canUpload: false, canEditProfile: false, canViewRevenue: false },
        },
      })
    ).json();
    await http({
      method: 'POST',
      url: `/studio/invitations/${r3.invitationId}/accept`,
      headers: bearer(u.artist.at),
      payload: {},
    });
    const ctx = (
      await http({ method: 'GET', url: '/studio/context', headers: bearer(u.artist.at) })
    ).json();
    expect(ctx.artist.labels.map((l: { labelId: string }) => l.labelId).sort()).toEqual(
      [ids.label, ids.otherLabel].sort(),
    );
    // Leybl faqat o'z rosterini ko'radi
    const own = (
      await http({ method: 'GET', url: '/studio/label/artists', headers: bearer(u.stranger.at) })
    ).json();
    expect(own.map((a: { artistId: string }) => a.artistId).sort()).toEqual(
      [ids.artist, ids.artist2].sort(),
    );

    // Artist ikkinchi leybldan chiqadi; leybl birinchisidan chiqaradi
    expect(
      (
        await http({
          method: 'DELETE',
          url: `/studio/artist/labels/${ids.otherLabel}`,
          headers: bearer(u.artist.at),
        })
      ).statusCode,
    ).toBe(204);
    expect(
      (
        await http({
          method: 'DELETE',
          url: `/studio/artist/labels/${ids.otherLabel}`,
          headers: bearer(u.artist2.at),
        })
      ).statusCode,
    ).toBe(204);
    expect(
      (
        await http({
          method: 'DELETE',
          url: `/studio/label/artists/${ids.artist}?labelId=${ids.label}`,
          headers: bearer(u.stranger.at),
        })
      ).statusCode,
    ).toBe(404);
    // Yuborilgan takliflar va bekor qilish
    const sent = (
      await http({ method: 'GET', url: '/studio/label/invitations', headers: bearer(u.owner.at) })
    ).json();
    expect(sent.map((s: { status: string }) => s.status).sort()).toEqual([
      'accepted',
      'declined',
      'revoked',
    ]);
    expect(
      (
        await http({
          method: 'GET',
          url: '/studio/label/invitations',
          headers: bearer(u.artist.at),
        })
      ).json().code,
    ).toBe('NO_LABEL');
  });

  it('xodimlar: owner taklif qiladi, qabul (label_member roli), rol (step-up), oxirgi egani himoya', async () => {
    // Manager xodim taklif qila olmaydi
    expect(
      (
        await http({
          method: 'POST',
          url: '/studio/label/team',
          headers: bearer(u.manager.at),
          payload: { phone: P.newbie, role: 'viewer' },
        })
      ).statusCode,
    ).toBe(404);
    const r = await http({
      method: 'POST',
      url: '/studio/label/team',
      headers: bearer(u.owner.at),
      payload: { phone: P.newbie, role: 'viewer' },
    });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ status: 'invited', role: 'viewer' });
    const team = (
      await http({ method: 'GET', url: '/studio/label/team', headers: bearer(u.manager.at) })
    ).json();
    expect(team.map((m: { status: string }) => m.status).sort()).toEqual([
      'active',
      'active',
      'invited',
    ]);

    const mine = (
      await http({ method: 'GET', url: '/studio/invitations', headers: bearer(u.newbie.at) })
    ).json();
    expect(mine[0]).toMatchObject({ type: 'member', labelName: 'Sado Records', role: 'viewer' });
    const acc = await http({
      method: 'POST',
      url: `/studio/invitations/${mine[0].id}/accept`,
      headers: bearer(u.newbie.at),
      payload: {},
    });
    expect(acc.statusCode).toBe(200);
    expect(
      await prisma.userRole.count({ where: { userId: u.newbie.userId, role: 'label_member' } }),
    ).toBe(1);
    expect(
      (await http({ method: 'GET', url: '/studio/context', headers: bearer(u.newbie.at) })).json()
        .label,
    ).toMatchObject({ id: ids.label, role: 'viewer' });

    // Rol o'zgartirish — step-up talab qilinadi
    const noStep = await http({
      method: 'PATCH',
      url: `/studio/label/team/${u.newbie.userId}`,
      headers: bearer(u.owner.at),
      payload: { role: 'manager' },
    });
    expect(noStep.statusCode).toBe(403);
    expect(noStep.json().code).toBe('STEP_UP_REQUIRED');
    await smsStepUp(app, http, P.owner, u.owner.at);
    const ch = await http({
      method: 'PATCH',
      url: `/studio/label/team/${u.newbie.userId}`,
      headers: bearer(u.owner.at),
      payload: { role: 'manager' },
    });
    expect(ch.statusCode).toBe(200);
    expect(ch.json().role).toBe('manager');
    // Oxirgi egani pasaytirish/o'chirish — rad
    expect(
      (
        await http({
          method: 'PATCH',
          url: `/studio/label/team/${u.owner.userId}`,
          headers: bearer(u.owner.at),
          payload: { role: 'viewer' },
        })
      ).json().code,
    ).toBe('LAST_OWNER');
    expect(
      (
        await http({
          method: 'DELETE',
          url: `/studio/label/team/${u.owner.userId}`,
          headers: bearer(u.owner.at),
        })
      ).json().code,
    ).toBe('LAST_OWNER');
    // Xodimni chiqarish → label_member roli olinadi
    expect(
      (
        await http({
          method: 'DELETE',
          url: `/studio/label/team/${u.newbie.userId}`,
          headers: bearer(u.owner.at),
        })
      ).statusCode,
    ).toBe(204);
    expect(
      await prisma.userRole.count({ where: { userId: u.newbie.userId, role: 'label_member' } }),
    ).toBe(0);
    expect(
      (
        await http({
          method: 'PATCH',
          url: `/studio/label/team/${u.manager.userId}?labelId=${ids.label}`,
          headers: bearer(u.stranger.at),
          payload: { role: 'owner' },
        })
      ).statusCode,
    ).toBe(403);
  });

  it("shartnomalar: ro'yxat, imzolash (roziman + SMS OTP), yozuv, PDF vazifasi, ruxsatlar", async () => {
    const tpl = await prisma.contractTemplate.create({
      data: {
        code: 'artist_distribution',
        audience: 'artist',
        titleI18n: { 'uz-Latn': 'Tarqatish shartnomasi', ru: 'Договор дистрибуции' },
      },
    });
    const body = 'Shartnoma matni. 1-band...';
    const v1 = await prisma.contractVersion.create({
      data: {
        templateId: tpl.id,
        version: 1,
        status: 'draft',
        texts: {
          create: [
            { locale: 'uz-Latn', body, sha256: createHash('sha256').update(body).digest('hex') },
          ],
        },
      },
    });
    await prisma.contractVersion.update({
      where: { id: v1.id },
      data: { status: 'published', publishedAt: new Date() },
    });
    await prisma.contractTemplate.create({
      data: {
        code: 'label_distribution',
        audience: 'label',
        titleI18n: { 'uz-Latn': 'Leybl shartnomasi' },
      },
    });

    const list = (
      await http({ method: 'GET', url: '/studio/contracts', headers: bearer(u.artist.at) })
    ).json();
    expect(list).toEqual([
      expect.objectContaining({
        id: v1.id,
        templateCode: 'artist_distribution',
        title: 'Tarqatish shartnomasi',
        status: 'pending',
        body,
      }),
    ]);
    // Leybl kabinetida artist shartnomasi ko'rinmaydi
    expect(
      (
        await http({
          method: 'GET',
          url: '/studio/contracts?mode=label',
          headers: bearer(u.owner.at),
        })
      ).json(),
    ).toEqual([]);
    expect(
      (
        await http({
          method: 'GET',
          url: `/studio/contracts/${v1.id}?mode=label`,
          headers: bearer(u.owner.at),
        })
      ).statusCode,
    ).toBe(404);

    // Tasdiqlashsiz — rad; boshlamay confirm — rad
    expect(
      (
        await http({
          method: 'POST',
          url: `/studio/contracts/${v1.id}/sign`,
          headers: bearer(u.artist.at),
          payload: { agree: false },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await http({
          method: 'POST',
          url: `/studio/contracts/${v1.id}/confirm`,
          headers: bearer(u.artist.at),
          payload: { code: '123456' },
        })
      ).json().code,
    ).toBe('SIGN_NOT_STARTED');
    // Begona artist nomidan — 404
    expect(
      (
        await http({
          method: 'POST',
          url: `/studio/contracts/${v1.id}/sign?artistId=${ids.artist}`,
          headers: bearer(u.artist2.at),
          payload: { agree: true },
        })
      ).statusCode,
    ).toBe(404);

    await flushRedis();
    const s = await http({
      method: 'POST',
      url: `/studio/contracts/${v1.id}/sign`,
      headers: bearer(u.artist.at),
      payload: { agree: true },
    });
    expect(s.statusCode).toBe(200);
    expect(s.json()).toMatchObject({ sent: true, phoneMasked: expect.stringContaining('***') });
    const wrong = await http({
      method: 'POST',
      url: `/studio/contracts/${v1.id}/confirm`,
      headers: bearer(u.artist.at),
      payload: { code: '000000' },
    });
    expect(wrong.statusCode).toBe(400);
    const ok = await http({
      method: 'POST',
      url: `/studio/contracts/${v1.id}/confirm`,
      headers: bearer(u.artist.at),
      payload: { code: lastOtp(app, P.artist) },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({
      status: 'signed',
      textHash: createHash('sha256').update(body).digest('hex'),
    });

    const sig = await prisma.contractSignature.findFirstOrThrow({ where: { versionId: v1.id } });
    expect(sig).toMatchObject({
      artistId: ids.artist,
      signerUserId: u.artist.userId,
      method: 'sms_otp',
      signerPhone: P.artist,
      locale: 'uz-Latn',
    });
    expect(sig.otpCodeId).toBeTruthy();
    expect(sig.ip).toBeTruthy();
    const q = new Queue(DOCUMENTS_QUEUE, { connection: { url: process.env.REDIS_URL } as never });
    expect((await q.getJob(`contract-pdf-${sig.id}`))?.data).toEqual({
      type: 'contract-pdf',
      signatureId: sig.id,
    });
    await q.close();
    expect(
      await prisma.auditLog.count({ where: { action: 'studio.contract.sign', entityId: sig.id } }),
    ).toBe(1);

    // Qayta imzolash — rad; PDF hali tayyor emas; imzolar ro'yxati
    expect(
      (
        await http({
          method: 'POST',
          url: `/studio/contracts/${v1.id}/sign`,
          headers: bearer(u.artist.at),
          payload: { agree: true },
        })
      ).json().code,
    ).toBe('CONTRACT_ALREADY_SIGNED');
    const sigs = (
      await http({
        method: 'GET',
        url: '/studio/contracts/signatures',
        headers: bearer(u.artist.at),
      })
    ).json();
    expect(sigs).toEqual([expect.objectContaining({ id: sig.id, pdfReady: false })]);
    expect(
      (
        await http({
          method: 'GET',
          url: `/studio/contracts/signatures/${sig.id}/pdf`,
          headers: bearer(u.artist.at),
        })
      ).json().code,
    ).toBe('PDF_NOT_READY');
    expect(
      (
        await http({
          method: 'GET',
          url: `/studio/contracts/signatures/${sig.id}/pdf?artistId=${ids.artist2}`,
          headers: bearer(u.artist2.at),
        })
      ).statusCode,
    ).toBe(404);
    // Worker PDF ni yozgach — imzolangan havola (maxfiy bucket)
    await prisma.contractSignature.update({
      where: { id: sig.id },
      data: { pdfStorageKey: `contracts/${sig.id}.pdf`, pdfSha256: 'a'.repeat(64) },
    });
    const pdf = (
      await http({
        method: 'GET',
        url: `/studio/contracts/signatures/${sig.id}/pdf`,
        headers: bearer(u.artist.at),
      })
    ).json();
    expect(pdf.url).toContain(`contracts/${sig.id}.pdf`);

    // Yangi versiya (qayta imzo talab) — yana pending
    const body2 = 'Yangilangan matn';
    const v2 = await prisma.contractVersion.create({
      data: {
        templateId: tpl.id,
        version: 2,
        status: 'draft',
        texts: {
          create: [
            {
              locale: 'uz-Latn',
              body: body2,
              sha256: createHash('sha256').update(body2).digest('hex'),
            },
          ],
        },
      },
    });
    await prisma.contractVersion.update({
      where: { id: v2.id },
      data: { status: 'published', publishedAt: new Date() },
    });
    await prisma.contractVersion.update({ where: { id: v1.id }, data: { status: 'retired' } });
    const l2 = (
      await http({ method: 'GET', url: '/studio/contracts', headers: bearer(u.artist.at) })
    ).json();
    expect(l2).toEqual([expect.objectContaining({ version: 2, status: 'pending' })]);

    // Faqat kuchdagi versiya imzolanadi: kelajakda kuchga kiradigan v3 (published, upcoming) va o'rni
    // egallangan, lekin hali `published` qolgan v2 — CONTRACT_VERSION_NOT_CURRENT.
    const body3 = 'Kelajakdagi matn';
    const v3 = await prisma.contractVersion.create({
      data: {
        templateId: tpl.id,
        version: 3,
        status: 'draft',
        texts: {
          create: [
            {
              locale: 'uz-Latn',
              body: body3,
              sha256: createHash('sha256').update(body3).digest('hex'),
            },
          ],
        },
      },
    });
    await prisma.contractVersion.update({
      where: { id: v3.id },
      data: {
        status: 'published',
        publishedAt: new Date(),
        effectiveAt: new Date(Date.now() + 30 * 86_400_000),
      },
    });
    await flushRedis();
    expect(
      (
        await http({
          method: 'POST',
          url: `/studio/contracts/${v3.id}/sign`,
          headers: bearer(u.artist.at),
          payload: { agree: true },
        })
      ).json().code,
    ).toBe('CONTRACT_VERSION_NOT_CURRENT');
    const v4 = await prisma.contractVersion.create({
      data: {
        templateId: tpl.id,
        version: 4,
        status: 'draft',
        texts: {
          create: [
            {
              locale: 'uz-Latn',
              body: 'v4',
              sha256: createHash('sha256').update('v4').digest('hex'),
            },
          ],
        },
      },
    });
    await prisma.contractVersion.update({
      where: { id: v4.id },
      data: {
        status: 'published',
        publishedAt: new Date(Date.now() - 1000),
        effectiveAt: new Date(Date.now() - 1000),
      },
    });
    expect(
      (
        await http({
          method: 'POST',
          url: `/studio/contracts/${v2.id}/sign`,
          headers: bearer(u.artist.at),
          payload: { agree: true },
        })
      ).json().code,
    ).toBe('CONTRACT_VERSION_NOT_CURRENT');
    expect(
      (
        await http({
          method: 'POST',
          url: `/studio/contracts/${v4.id}/sign`,
          headers: bearer(u.artist.at),
          payload: { agree: true },
        })
      ).statusCode,
    ).toBe(200);
  });
  it("ochiq havola taklifi bir martalik: parallel qabul qilishda faqat bitta artist bog'lanadi", async () => {
    const label = await prisma.label.create({
      data: { slug: 'race-label', name: 'Race', status: 'active' },
    });
    const token = 'r'.repeat(43);
    await prisma.labelInvitation.create({
      data: {
        labelId: label.id,
        type: 'artist',
        tokenHash: createHash('sha256').update(token).digest('hex'),
        invitedById: u.owner.userId,
        expiresAt: new Date(Date.now() + 86400_000),
      },
    });
    const res = await Promise.all(
      [u.artist, u.artist2].map((x) =>
        http({
          method: 'POST',
          url: '/studio/invitations/accept-token',
          headers: bearer(x.at),
          payload: { token },
        }),
      ),
    );
    expect(res.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(await prisma.labelArtist.count({ where: { labelId: label.id } })).toBe(1);
  });
});
