import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import { randomUUID } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { ReleaseService } from '../src/catalog/release.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { UsersService } from '../src/users/users.service';
import { bootApp, flushRedis, resetDb } from './utils';

/** DB invariantlari (qo'lda yozilgan SQL migratsiya) va reliz oqimi. */
describe('DB invariantlari va reliz oqimi', () => {
  let app: NestFastifyApplication;
  let prisma: PrismaService;

  before(async () => {
    await flushRedis();
    app = await bootApp();
    prisma = app.get(PrismaService);
    await resetDb(prisma);
  });

  after(async () => {
    await app.close();
  });

  const play = (clientEventId: string, occurredAt: Date) =>
    prisma.playEvent.create({
      data: {
        clientEventId,
        occurredAt,
        userId: randomUUID(),
        trackId: randomUUID(),
        rightsHolderType: 'artist',
        rightsHolderId: randomUUID(),
        durationListenedMs: 40_000,
        trackDurationMs: 200_000,
      },
    });

  it('play_events: idempotent (client_event_id), uuidv7 default, oraliqdan tashqari vaqt rad etiladi', async () => {
    const cid = randomUUID();
    const at = new Date(Date.now() - 60_000);
    const first = await play(cid, at);
    expect(first.id[14]).toBe('7');
    await expect(play(cid, at)).rejects.toMatchObject({ code: 'P2002' });
    // Default partitsiya yo'q.
    await expect(play(randomUUID(), new Date('2001-01-01T00:00:00Z'))).rejects.toThrow();
  });

  it('track_rights_splits: append-only va oynalar kesishmaydi', async () => {
    const artist = await prisma.artist.create({ data: { slug: 'split-artist', name: 'S' } });
    const track = await prisma.track.create({
      data: { slug: 'split-t', title: 'T', rightsHolderType: 'artist', ownerArtistId: artist.id },
    });
    const s1 = await prisma.trackRightsSplit.create({
      data: {
        trackId: track.id,
        holderType: 'artist',
        artistId: artist.id,
        shareBps: 10_000,
        validFrom: new Date('2026-01-01'),
      },
    });
    await expect(
      prisma.trackRightsSplit.create({
        data: {
          trackId: track.id,
          holderType: 'artist',
          artistId: artist.id,
          shareBps: 5_000,
          validFrom: new Date('2026-06-01'),
        },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.trackRightsSplit.update({ where: { id: s1.id }, data: { shareBps: 9_000 } }),
    ).rejects.toThrow();
    await expect(prisma.trackRightsSplit.delete({ where: { id: s1.id } })).rejects.toThrow();
    // To'g'ri yo'l: eski oynani yopish, yangi qator qo'shish.
    await prisma.trackRightsSplit.update({
      where: { id: s1.id },
      data: { validTo: new Date('2026-06-01') },
    });
    await prisma.trackRightsSplit.create({
      data: {
        trackId: track.id,
        holderType: 'artist',
        artistId: artist.id,
        shareBps: 10_000,
        validFrom: new Date('2026-06-01'),
      },
    });
    // Yopilgan oynani qayta ochib/o'zgartirib bo'lmaydi.
    await expect(
      prisma.trackRightsSplit.update({ where: { id: s1.id }, data: { validTo: null } }),
    ).rejects.toThrow();
  });

  it("shartnoma: e'lon qilingan versiya va matni o'zgarmaydi", async () => {
    const tpl = await prisma.contractTemplate.create({
      data: { code: 'artist_distribution_test', audience: 'artist', titleI18n: {} },
    });
    const v = await prisma.contractVersion.create({
      data: {
        templateId: tpl.id,
        version: 1,
        texts: { create: { locale: 'uz-Latn', body: 'Matn', sha256: 'a'.repeat(64) } },
      },
      include: { texts: true },
    });
    await prisma.contractVersionText.update({
      where: { id: v.texts[0].id },
      data: { body: 'Matn 2' },
    }); // draft — mumkin
    await prisma.contractVersion.update({
      where: { id: v.id },
      data: { status: 'published', publishedAt: new Date() },
    });
    await expect(
      prisma.contractVersionText.update({ where: { id: v.texts[0].id }, data: { body: 'Hiyla' } }),
    ).rejects.toThrow();
    await expect(
      prisma.contractVersionText.create({
        data: { versionId: v.id, locale: 'ru', body: 'X', sha256: 'b'.repeat(64) },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.contractVersion.update({ where: { id: v.id }, data: { changelog: 'yangi' } }),
    ).rejects.toThrow();
    await expect(
      prisma.contractVersion.update({ where: { id: v.id }, data: { status: 'draft' } }),
    ).rejects.toThrow();
    await prisma.contractVersion.update({ where: { id: v.id }, data: { status: 'retired' } });
  });

  it("foydalanuvchi: email/telefon registrsiz unikal (jonlilar orasida), anonimlashtirish bo'shatadi", async () => {
    const u1 = await prisma.user.create({
      data: { displayName: 'A', email: 'dup@example.com', phone: '+998901112233' },
    });
    await prisma.authIdentity.create({
      data: { userId: u1.id, provider: 'phone', providerUserId: '+998901112233' },
    });
    await expect(
      prisma.user.create({ data: { displayName: 'B', email: 'dup@example.com' } }),
    ).rejects.toMatchObject({ code: 'P2002' });
    await expect(
      prisma.user.create({ data: { displayName: 'B', username: 'Ali' } }),
    ).resolves.toBeTruthy();
    await expect(
      prisma.user.create({ data: { displayName: 'C', username: 'ALI' } }),
    ).rejects.toMatchObject({ code: 'P2002' });
    await app.get(UsersService).anonymize(u1.id);
    const anon = await prisma.user.findUniqueOrThrow({ where: { id: u1.id } });
    expect(anon).toMatchObject({ email: null, phone: null, username: null, status: 'deleted' });
    expect(await prisma.authIdentity.count({ where: { userId: u1.id } })).toBe(0);
    await expect(
      prisma.user.create({
        data: { displayName: 'D', email: 'dup@example.com', phone: '+998901112233' },
      }),
    ).resolves.toBeTruthy();
  });

  it("obuna: foydalanuvchida bitta jonli Premium, bir davr uchun bitta to'lov", async () => {
    const u = await prisma.user.create({ data: { displayName: 'P' } });
    const plan = await prisma.plan.create({
      data: { code: 'individual_t', nameI18n: {}, features: {} },
    });
    const sub = await prisma.subscription.create({
      data: { userId: u.id, planId: plan.id, provider: 'click', status: 'active' },
    });
    await expect(
      prisma.subscription.create({
        data: { userId: u.id, planId: plan.id, provider: 'payme', status: 'trialing' },
      }),
    ).rejects.toMatchObject({
      code: 'P2002',
    });
    await prisma.subscription.create({
      data: { userId: u.id, planId: plan.id, provider: 'payme', status: 'canceled' },
    });
    const period = new Date('2026-12-01T00:00:00Z');
    const pay = (orderRef: string, status: 'pending' | 'failed') =>
      prisma.payment.create({
        data: {
          userId: u.id,
          subscriptionId: sub.id,
          purpose: 'subscription',
          provider: 'click',
          status,
          amountMinor: 100n,
          orderRef,
          billingPeriodStart: period,
        },
      });
    await pay('o-1', 'pending');
    await expect(pay('o-2', 'pending')).rejects.toMatchObject({ code: 'P2002' });
    await pay('o-3', 'failed');
  });

  it("reliz: trek statusi relizdan, ISRC to'qnashuvi moderatsiyaga va tasdiqda 409", async () => {
    const owner = await prisma.user.create({ data: { displayName: 'Owner' } });
    const artist = await prisma.artist.create({
      data: {
        slug: 'rel-artist',
        name: 'R',
        members: { create: { userId: owner.id, role: 'owner' } },
      },
    });
    const base = {
      rightsHolderType: 'artist' as const,
      ownerArtistId: artist.id,
      durationMs: 180_000,
    };
    await prisma.track.create({
      data: { ...base, slug: 'live', title: 'Live', isrc: 'UZABC2600001', status: 'published' },
    });
    const t1 = await prisma.track.create({
      data: { ...base, slug: 'new-1', title: 'New 1', isrc: 'UZABC2600001' },
    });
    const t2 = await prisma.track.create({ data: { ...base, slug: 'new-2', title: 'New 2' } });
    const album = await prisma.album.create({
      data: {
        slug: 'rel-album',
        title: 'Album',
        type: 'ep',
        rightsHolderType: 'artist',
        ownerArtistId: artist.id,
        releaseTracks: {
          create: [
            { trackId: t1.id, position: 1 },
            { trackId: t2.id, position: 2 },
          ],
        },
      },
    });
    const releases = app.get(ReleaseService);
    const user = {
      id: owner.id,
      sessionId: 's',
      roles: ['artist'],
      mfa: false,
      mfaEnabled: false,
      via: 'bearer',
    } as never;
    const submitted = await releases.submitRelease(user, album.id);
    expect(submitted.isrcConflicts).toHaveLength(1);
    const item = await prisma.moderationItem.findUniqueOrThrow({
      where: { id: submitted.moderationItemId },
    });
    expect(item.autoChecks).toMatchObject({
      isrcConflict: [{ trackId: t1.id, isrc: 'UZABC2600001' }],
    });
    expect((await prisma.track.findUniqueOrThrow({ where: { id: t2.id } })).status).toBe(
      'in_review',
    );
    // Bitta ob'ektga ikkinchi ochiq moderatsiya elementi — DB rad etadi.
    await expect(
      prisma.moderationItem.create({ data: { targetType: 'album', targetId: album.id } }),
    ).rejects.toMatchObject({ code: 'P2002' });

    await expect(releases.approveRelease(randomUUID(), album.id)).rejects.toMatchObject({
      code: 'ISRC_CONFLICT',
    });
    expect((await prisma.album.findUniqueOrThrow({ where: { id: album.id } })).status).toBe(
      'in_review',
    );

    // To'qnashuv hal qilindi (ISRC tuzatildi) — tasdiq relizni va treklarni birga e'lon qiladi.
    await prisma.track.update({ where: { id: t1.id }, data: { isrc: 'UZABC2600002' } });
    await expect(releases.approveRelease(randomUUID(), album.id)).resolves.toBe('published');
    const statuses = await prisma.track.findMany({
      where: { id: { in: [t1.id, t2.id] } },
      select: { status: true },
    });
    expect(statuses.every((s) => s.status === 'published')).toBe(true);
  });
});
