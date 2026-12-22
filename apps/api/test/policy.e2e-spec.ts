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
    Object.assign(ids, { artistOwner: artistOwner.id, artistEditor: artistEditor.id, stranger: stranger.id, labelOwner: labelOwner.id, labelViewer: labelViewer.id, admin: admin.id });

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
    await prisma.labelArtist.create({ data: { labelId: label.id, artistId: artistB.id, status: 'active', canUpload: true, canEditProfile: true, canViewRevenue: false } });

    const trackA = await prisma.track.create({ data: { slug: 't-a', title: 'TA', durationMs: 1000, rightsHolderType: 'artist', ownerArtistId: artistA.id, artists: { create: { artistId: artistA.id, role: 'primary' } } } });
    const trackL = await prisma.track.create({ data: { slug: 't-l', title: 'TL', durationMs: 1000, rightsHolderType: 'label', ownerLabelId: label.id, artists: { create: { artistId: artistB.id, role: 'primary' } } } });
    ids.trackA = trackA.id;
    ids.trackL = trackL.id;
  });

  after(async () => {
    await app.close();
  });

  const actor = (id: string, roles: string[] = ['listener']) => ({ id, sessionId: 's', roles, mfa: true, mfaEnabled: false, via: 'bearer' }) as never;
  const denied = async (p: Promise<unknown>) => {
    await expect(p).rejects.toMatchObject({ code: 'NOT_FOUND' });
  };

  it("artist a'zolari: rolga qarab", async () => {
    await expect(policy.assertArtist(actor(ids.artistOwner), ids.artistA, 'manage_members')).resolves.toBeUndefined();
    await expect(policy.assertArtist(actor(ids.artistEditor), ids.artistA, 'upload')).resolves.toBeUndefined();
    await denied(policy.assertArtist(actor(ids.artistEditor), ids.artistA, 'manage_members'));
  });

  it("begona foydalanuvchi boshqa artist/leybl/trekka kira olmaydi (IDOR)", async () => {
    await denied(policy.assertArtist(actor(ids.stranger), ids.artistA, 'view_stats'));
    await denied(policy.assertArtist(actor(ids.artistOwner), ids.artistB, 'edit_profile'));
    await denied(policy.assertLabel(actor(ids.artistOwner), ids.label, 'viewer'));
    await denied(policy.assertContent(actor(ids.artistOwner), 'track', ids.trackL, 'edit'));
    await denied(policy.assertContent(actor(ids.labelOwner), 'track', ids.trackA, 'edit'));
    await denied(policy.assertContent(actor(ids.stranger), 'track', ids.trackA, 'view_stats'));
    // mavjud bo'lmagan ID ham xuddi shunday javob (mavjudlikni oshkor qilmaydi)
    await denied(policy.assertContent(actor(ids.stranger), 'track', '01a29e04-0000-7000-8000-000000000000', 'edit'));
  });

  it('leybl: rol darajasi va boshqariladigan artist ruxsatlari', async () => {
    await expect(policy.assertLabel(actor(ids.labelViewer), ids.label, 'viewer')).resolves.toBeUndefined();
    await denied(policy.assertLabel(actor(ids.labelViewer), ids.label, 'manager'));
    await expect(policy.assertArtist(actor(ids.labelOwner), ids.artistB, 'upload')).resolves.toBeUndefined();
    await denied(policy.assertArtist(actor(ids.labelViewer), ids.artistB, 'upload'));
    await expect(policy.assertContent(actor(ids.labelOwner), 'track', ids.trackL, 'edit')).resolves.toBeUndefined();
  });

  it('admin hamma narsaga kira oladi', async () => {
    await expect(policy.assertContent(actor(ids.admin, ['admin']), 'track', ids.trackA, 'edit')).resolves.toBeUndefined();
    await expect(policy.assertArtist(actor(ids.admin, ['admin']), ids.artistA, 'view_revenue')).resolves.toBeUndefined();
  });
});
