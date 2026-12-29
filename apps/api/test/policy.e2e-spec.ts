import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { PolicyService } from '../src/policy/policy.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { bootApp, flushRedis, resetDb } from './utils';

/** Markaziy RBAC + egalik tekshiruvi: IDOR urinishlari 404 bilan rad etiladi. */
describe('PolicyService (IDOR)', () => {
  let app: NestFastifyApplication;
  let prisma: PrismaService;
  let policy: PolicyService;
  const ids: Record<string, string> = {};

  before(async () => {
    await flushRedis();
    app = await bootApp();
    prisma = app.get(PrismaService);
    policy = app.get(PolicyService);
    await resetDb(prisma);

    const mk = (name: string) => prisma.user.create({ data: { displayName: name } });
    const [artistOwner, artistEditor, stranger, labelOwner, labelViewer, admin] = await Promise.all(
      ['artistOwner', 'artistEditor', 'stranger', 'labelOwner', 'labelViewer', 'admin'].map(mk),
    );
    Object.assign(ids, {
      artistOwner: artistOwner.id,
      artistEditor: artistEditor.id,
      stranger: stranger.id,
      labelOwner: labelOwner.id,
      labelViewer: labelViewer.id,
      admin: admin.id,
    });

    const artistA = await prisma.artist.create({ data: { slug: 'artist-a', name: 'A' } });
    const artistB = await prisma.artist.create({ data: { slug: 'artist-b', name: 'B' } });
    ids.artistA = artistA.id;
    ids.artistB = artistB.id;
    await prisma.artistMember.createMany({
      data: [
        { artistId: artistA.id, userId: artistOwner.id, role: 'owner' },
        { artistId: artistA.id, userId: artistEditor.id, role: 'manager' },
      ],
    });
    const label = await prisma.label.create({ data: { slug: 'label-x', name: 'X' } });
    ids.label = label.id;
    await prisma.labelMember.createMany({
      data: [
        { labelId: label.id, userId: labelOwner.id, role: 'owner' },
        { labelId: label.id, userId: labelViewer.id, role: 'viewer' },
      ],
    });
    // Leybl B artistni boshqaradi (yuklash bor, daromadni ko'rish yo'q)
    await prisma.labelArtist.create({
      data: {
        labelId: label.id,
        artistId: artistB.id,
        status: 'active',
        canUpload: true,
        canEditProfile: true,
        canViewRevenue: false,
      },
    });

    // Artist B bir vaqtda ikkinchi leybl (Y) bilan ham faol — bu leybl relizlarida artist tahrir qila olmaydi.
    const labelY = await prisma.label.create({ data: { slug: 'label-y', name: 'Y' } });
    ids.labelY = labelY.id;
    await prisma.labelArtist.create({
      data: {
        labelId: labelY.id,
        artistId: artistB.id,
        status: 'active',
        canUpload: false,
        canEditProfile: true,
        canViewRevenue: true,
      },
    });
    const artistBOwner = await mk('artistBOwner');
    ids.artistBOwner = artistBOwner.id;
    await prisma.artistMember.create({
      data: { artistId: artistB.id, userId: artistBOwner.id, role: 'owner' },
    });

    // Staff: faqat katalog muharriri ruxsatlari (AdminRole orqali).
    const perms = await Promise.all(
      ['catalog.read', 'catalog.write'].map((code) =>
        prisma.permission.create({ data: { code, group: 'catalog' } }),
      ),
    );
    const editorRole = await prisma.adminRole.create({
      data: {
        code: 'catalog_editor',
        name: 'Editor',
        permissions: { create: perms.map((p) => ({ permissionId: p.id })) },
      },
    });
    await prisma.adminRoleAssignment.create({
      data: { userId: admin.id, adminRoleId: editorRole.id },
    });
    const superRole = await prisma.adminRole.create({
      data: { code: 'super_admin', name: 'Super', grantsAll: true },
    });
    const superUser = await mk('super');
    ids.superUser = superUser.id;
    await prisma.adminRoleAssignment.create({
      data: { userId: superUser.id, adminRoleId: superRole.id },
    });

    const trackA = await prisma.track.create({
      data: {
        slug: 't-a',
        title: 'TA',
        durationMs: 1000,
        rightsHolderType: 'artist',
        ownerArtistId: artistA.id,
        artists: { create: { artistId: artistA.id, role: 'primary' } },
      },
    });
    const trackL = await prisma.track.create({
      data: {
        slug: 't-l',
        title: 'TL',
        durationMs: 1000,
        rightsHolderType: 'label',
        ownerLabelId: label.id,
        artists: { create: { artistId: artistB.id, role: 'primary' } },
      },
    });
    const trackY = await prisma.track.create({
      data: {
        slug: 't-y',
        title: 'TY',
        durationMs: 1000,
        rightsHolderType: 'label',
        ownerLabelId: labelY.id,
        artists: { create: { artistId: artistB.id, role: 'primary' } },
      },
    });
    const trackB = await prisma.track.create({
      data: {
        slug: 't-b',
        title: 'TB',
        durationMs: 1000,
        rightsHolderType: 'artist',
        ownerArtistId: artistB.id,
        artists: { create: { artistId: artistB.id, role: 'primary' } },
      },
    });
    ids.trackA = trackA.id;
    ids.trackL = trackL.id;
    ids.trackY = trackY.id;
    ids.trackB = trackB.id;
  });

  after(async () => {
    await app.close();
  });

  const actor = (id: string, roles: string[] = ['listener']) =>
    ({ id, sessionId: 's', roles, mfa: true, mfaEnabled: false, via: 'bearer' }) as never;
  const denied = async (p: Promise<unknown>) => {
    await expect(p).rejects.toMatchObject({ code: 'NOT_FOUND' });
  };

  it("artist a'zolari: rolga qarab", async () => {
    await expect(
      policy.assertArtist(actor(ids.artistOwner), ids.artistA, 'manage_members'),
    ).resolves.toBeUndefined();
    await expect(
      policy.assertArtist(actor(ids.artistEditor), ids.artistA, 'upload'),
    ).resolves.toBeUndefined();
    await denied(policy.assertArtist(actor(ids.artistEditor), ids.artistA, 'manage_members'));
  });

  it('begona foydalanuvchi boshqa artist/leybl/trekka kira olmaydi (IDOR)', async () => {
    await denied(policy.assertArtist(actor(ids.stranger), ids.artistA, 'view_stats'));
    await denied(policy.assertArtist(actor(ids.artistOwner), ids.artistB, 'edit_profile'));
    await denied(policy.assertLabel(actor(ids.artistOwner), ids.label, 'viewer'));
    await denied(policy.assertContent(actor(ids.artistOwner), 'track', ids.trackL, 'edit'));
    await denied(policy.assertContent(actor(ids.labelOwner), 'track', ids.trackA, 'edit'));
    await denied(policy.assertContent(actor(ids.stranger), 'track', ids.trackA, 'view_stats'));
    // mavjud bo'lmagan ID ham xuddi shunday javob (mavjudlikni oshkor qilmaydi)
    await denied(
      policy.assertContent(
        actor(ids.stranger),
        'track',
        '01a29e04-0000-7000-8000-000000000000',
        'edit',
      ),
    );
  });

  it('leybl: rol darajasi va boshqariladigan artist ruxsatlari', async () => {
    await expect(
      policy.assertLabel(actor(ids.labelViewer), ids.label, 'viewer'),
    ).resolves.toBeUndefined();
    await denied(policy.assertLabel(actor(ids.labelViewer), ids.label, 'manager'));
    await expect(
      policy.assertArtist(actor(ids.labelOwner), ids.artistB, 'upload'),
    ).resolves.toBeUndefined();
    await denied(policy.assertArtist(actor(ids.labelViewer), ids.artistB, 'upload'));
    await expect(
      policy.assertContent(actor(ids.labelOwner), 'track', ids.trackL, 'edit'),
    ).resolves.toBeUndefined();
  });

  it("bir nechta leybl: ruxsat reliz egasi bo'lgan aniq leybl bog'lanishidan", async () => {
    const b = actor(ids.artistBOwner);
    // Leybl X relizi: X bog'lanishida canUpload=true → tahrir mumkin; daromad — canViewRevenue=false.
    await expect(policy.assertContent(b, 'track', ids.trackL, 'edit')).resolves.toBeUndefined();
    await denied(policy.assertContent(b, 'track', ids.trackL, 'view_revenue'));
    // Leybl Y relizi: canUpload=false → tahrir yo'q; canViewRevenue=true → daromad bor.
    await denied(policy.assertContent(b, 'track', ids.trackY, 'edit'));
    await expect(
      policy.assertContent(b, 'track', ids.trackY, 'view_revenue'),
    ).resolves.toBeUndefined();
    // Artist nomidagi reliz — leybllar cheklamaydi.
    await expect(policy.assertContent(b, 'track', ids.trackB, 'edit')).resolves.toBeUndefined();
    // Leybl X a'zosi Y relizini ham, artistning o'z relizi daromadini ham ko'ra olmaydi.
    await denied(policy.assertContent(actor(ids.labelOwner), 'track', ids.trackY, 'view'));
    await denied(policy.assertContent(actor(ids.labelOwner), 'track', ids.trackB, 'view_revenue'));
    await denied(policy.assertArtist(actor(ids.labelOwner), ids.artistB, 'view_revenue'));
    // Aniq leybl nomidan reliz yaratish.
    expect(await policy.canActForLabel(b, ids.artistB, ids.label)).toBe(true);
    expect(await policy.canActForLabel(b, ids.artistB, ids.labelY)).toBe(false);
    expect(await policy.canActForLabel(actor(ids.labelOwner), ids.artistB, ids.label)).toBe(true);
    expect(await policy.canActForLabel(actor(ids.labelOwner), ids.artistB, ids.labelY)).toBe(false);
    // Bitta (leybl, artist) juftligida ikkinchi faol bog'lanish — DB rad etadi.
    await expect(
      prisma.labelArtist.create({
        data: { labelId: ids.label, artistId: ids.artistB, status: 'active' },
      }),
    ).rejects.toThrow();
  });

  it('staff: vakolatlar faqat AdminRole ruxsatlaridan; yoqilgan 2FA tasdiqlanishi shart', async () => {
    const editor = actor(ids.admin, ['staff']);
    await expect(
      policy.assertContent(editor, 'track', ids.trackA, 'edit'),
    ).resolves.toBeUndefined();
    await denied(policy.assertArtist(editor, ids.artistA, 'view_revenue'));
    // 2FA yoqqan xodimning tasdiqlanmagan sessiyasi xodim vakolatidan foydalana olmaydi.
    const noMfa = {
      id: ids.admin,
      sessionId: 's',
      roles: ['staff'],
      mfa: false,
      mfaEnabled: true,
      via: 'bearer',
    } as never;
    await denied(policy.assertContent(noMfa, 'track', ids.trackA, 'edit'));
    // staff roli yo'q — AdminRole tayinlangan bo'lsa ham hech narsa bermaydi.
    await denied(policy.assertContent(actor(ids.admin), 'track', ids.trackA, 'edit'));
    // grantsAll — hammasi.
    await expect(
      policy.assertArtist(actor(ids.superUser, ['staff']), ids.artistA, 'view_revenue'),
    ).resolves.toBeUndefined();
  });

  it("staff (catalog.write): pul/shartnoma/a'zolik amallari yo'q — faqat super admin", async () => {
    const editor = actor(ids.admin, ['staff']);
    // Katalog muharriri artist egasi (rekvizit, chiqarib olish, shartnoma imzosi) yoki leybl egasi (xodim taklifi) bo'la olmaydi.
    await denied(policy.assertArtist(editor, ids.artistA, 'manage_members'));
    await denied(policy.assertLabel(editor, ids.label, 'owner'));
    expect(await policy.canControlRevenue(editor, 'track', ids.trackA)).toBe(false);
    // Kontent tahriri va leybl menejeri darajasi saqlanadi.
    await expect(policy.assertLabel(editor, ids.label, 'manager')).resolves.toBeUndefined();
    await expect(policy.assertArtist(editor, ids.artistA, 'upload')).resolves.toBeUndefined();
    const sup = actor(ids.superUser, ['staff']);
    await expect(policy.assertArtist(sup, ids.artistA, 'manage_members')).resolves.toBeUndefined();
    await expect(policy.assertLabel(sup, ids.label, 'owner')).resolves.toBeUndefined();
  });

  it("daromad bo'linishi: faqat huquq egasining egasi (tahrir huquqi yetarli emas)", async () => {
    // Artist relizi: owner — ha; manager (tahrir qila oladi) — yo'q.
    expect(await policy.canControlRevenue(actor(ids.artistOwner), 'track', ids.trackA)).toBe(true);
    await expect(
      policy.assertContent(actor(ids.artistEditor), 'track', ids.trackA, 'edit'),
    ).resolves.toBeUndefined();
    expect(await policy.canControlRevenue(actor(ids.artistEditor), 'track', ids.trackA)).toBe(
      false,
    );
    // Leybl relizi: leybl owner — ha; canUpload olgan artist (tahrir qila oladi) — yo'q.
    expect(await policy.canControlRevenue(actor(ids.labelOwner), 'track', ids.trackL)).toBe(true);
    expect(await policy.canControlRevenue(actor(ids.artistBOwner), 'track', ids.trackL)).toBe(
      false,
    );
    expect(await policy.canControlRevenue(actor(ids.labelViewer), 'track', ids.trackL)).toBe(false);
    expect(await policy.canControlRevenue(actor(ids.stranger), 'track', ids.trackA)).toBe(false);
  });
});
