/**
 * Moderatsiya qarorlari har bir obyekt turiga to'g'ri qo'llanadi (W21): trek, albom reviziyasi, artist profili
 * (studio taklifi `proposed.stageName` + rasm), qo'shiq matni, video, ringtone, izoh. Albom va trek reviziyasi
 * admin-moderation.e2e-spec.ts da ham tekshiriladi.
 */
import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { AdminFixture, bearer, type Staff } from './admin-helpers';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

describe("Moderatsiya: har bir obyekt turi bo'yicha qaror", () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let fx: AdminFixture;
  let mod: Staff;

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    fx = new AdminFixture(app, http);
    await resetDb(fx.prisma);
    mod = await fx.staff('+998903000211', 'moderation.review');
    await fx.stepUp(mod);
  });

  after(async () => {
    await app.close();
  });

  const decide = async (
    itemId: string,
    decision: 'approve' | 'reject' | 'request_changes',
    extra: Record<string, unknown> = {},
  ) => {
    const r = await http({
      method: 'POST',
      url: '/admin/moderation/decisions',
      headers: bearer(mod.at),
      payload: {
        itemIds: [itemId],
        decision,
        ...(decision === 'approve' ? {} : { note: 'sabab' }),
        ...extra,
      },
    });
    expect(r.statusCode).toBe(200);
    return r.json().results[0] as { ok: boolean; status?: string; code?: string };
  };
  const itemStatus = async (id: string) =>
    (await fx.prisma.moderationItem.findUniqueOrThrow({ where: { id } })).status;

  it("trek: tasdiq → published, rad → rejected, o'zgartirish so'rash → draft", async () => {
    const artist = await fx.artist('Trek Mod');
    const mk = async () => {
      const t = await fx.track(artist.id, { status: 'in_review' });
      const item = await fx.prisma.moderationItem.create({
        data: { targetType: 'track', targetId: t.id, artistId: artist.id },
      });
      return { t, item };
    };
    const a = await mk();
    expect(await decide(a.item.id, 'approve')).toMatchObject({ ok: true, status: 'published' });
    expect((await fx.prisma.track.findUniqueOrThrow({ where: { id: a.t.id } })).status).toBe(
      'published',
    );
    expect(await itemStatus(a.item.id)).toBe('approved');
    const b = await mk();
    expect(await decide(b.item.id, 'reject')).toMatchObject({ ok: true, status: 'rejected' });
    expect((await fx.prisma.track.findUniqueOrThrow({ where: { id: b.t.id } })).status).toBe(
      'rejected',
    );
    const c = await mk();
    expect(await decide(c.item.id, 'request_changes')).toMatchObject({ ok: true, status: 'draft' });
    expect((await fx.prisma.track.findUniqueOrThrow({ where: { id: c.t.id } })).status).toBe(
      'draft',
    );
  });

  it("albom reviziyasi: tasdiq jonli albomga qo'llanadi, rad — reviziya rejected, albom o'zgarmaydi", async () => {
    const artist = await fx.artist('Albom Rev');
    const album = await fx.prisma.album.create({
      data: {
        title: 'Eski albom',
        slug: `ar-${Date.now()}`,
        type: 'album',
        status: 'published',
        publishedAt: new Date(),
        rightsHolderType: 'artist',
        ownerArtistId: artist.id,
      },
    });
    const rev = await fx.prisma.albumRevision.create({
      data: {
        entityId: album.id,
        revision: 1,
        payload: { title: 'Yangi albom', ownerArtistId: 'hack' },
        status: 'pending_review',
      },
    });
    const item = await fx.prisma.moderationItem.create({
      data: { targetType: 'album_revision', targetId: rev.id, artistId: artist.id },
    });
    expect(await decide(item.id, 'approve')).toMatchObject({ ok: true, status: 'applied' });
    const after1 = await fx.prisma.album.findUniqueOrThrow({ where: { id: album.id } });
    expect(after1.title).toBe('Yangi albom');
    expect(after1.ownerArtistId).toBe(artist.id);
    const rev2 = await fx.prisma.albumRevision.create({
      data: {
        entityId: album.id,
        revision: 2,
        payload: { title: 'Rad etiladigan' },
        status: 'pending_review',
      },
    });
    const item2 = await fx.prisma.moderationItem.create({
      data: { targetType: 'album_revision', targetId: rev2.id, artistId: artist.id },
    });
    expect(await decide(item2.id, 'reject')).toMatchObject({ ok: true, status: 'rejected' });
    expect((await fx.prisma.album.findUniqueOrThrow({ where: { id: album.id } })).title).toBe(
      'Yangi albom',
    );
    expect(
      (await fx.prisma.albumRevision.findUniqueOrThrow({ where: { id: rev2.id } })).status,
    ).toBe('rejected');
  });

  it("artist profili: studio taklifi (proposed.stageName + avatar) qo'llanadi; diff ko'rinadi; to'xtatilgan artist qayta yoqilmaydi", async () => {
    const artist = await fx.artist('Eski Sahna Nomi');
    const avatar = await fx.prisma.mediaAsset.create({
      data: {
        kind: 'image_original',
        usage: 'avatar',
        bucket: 'public',
        storageKey: `avatars/${artist.id}.jpg`,
        status: 'ready',
      } as never,
    });
    const snapshot = {
      proposed: { stageName: 'Yangi Sahna Nomi', avatarUploadId: avatar.id },
      current: { stageName: artist.name },
    };
    const item = await fx.prisma.moderationItem.create({
      data: { targetType: 'artist', targetId: artist.id, artistId: artist.id, snapshot },
    });
    const view = (
      await http({
        method: 'GET',
        url: `/admin/moderation/items/${item.id}`,
        headers: bearer(mod.at),
      })
    ).json();
    expect(view.diff).toEqual(
      expect.arrayContaining([
        { field: 'name', before: 'Eski Sahna Nomi', after: 'Yangi Sahna Nomi' },
        { field: 'avatar', before: null, after: 'yangi fayl' },
      ]),
    );
    expect(await decide(item.id, 'approve')).toMatchObject({ ok: true, status: 'active' });
    const a = await fx.prisma.artist.findUniqueOrThrow({ where: { id: artist.id } });
    expect(a.name).toBe('Yangi Sahna Nomi');
    expect(a.avatarAssetId).toBe(avatar.id);
    expect(a.status).toBe('active');

    // To'xtatilgan artist: nom qo'llanadi, lekin holat o'zgarmaydi.
    const sus = await fx.artist('Toxtatilgan');
    await fx.prisma.artist.update({ where: { id: sus.id }, data: { status: 'suspended' } });
    const it2 = await fx.prisma.moderationItem.create({
      data: {
        targetType: 'artist',
        targetId: sus.id,
        artistId: sus.id,
        snapshot: { proposed: { stageName: 'Toxtatilgan 2' } },
      },
    });
    expect((await decide(it2.id, 'approve')).ok).toBe(true);
    const s2 = await fx.prisma.artist.findUniqueOrThrow({ where: { id: sus.id } });
    expect(s2.name).toBe('Toxtatilgan 2');
    expect(s2.status).toBe('suspended');

    // Eski (tekis) snapshot ham ishlaydi; rad — artist o'zgarmaydi.
    const legacy = await fx.artist('Tekis');
    const it3 = await fx.prisma.moderationItem.create({
      data: {
        targetType: 'artist',
        targetId: legacy.id,
        artistId: legacy.id,
        snapshot: { name: 'Tekis Yangi', bio: 'Bio' },
      },
    });
    expect((await decide(it3.id, 'approve')).ok).toBe(true);
    expect(await fx.prisma.artist.findUniqueOrThrow({ where: { id: legacy.id } })).toMatchObject({
      name: 'Tekis Yangi',
      bio: 'Bio',
    });
    const it4 = await fx.prisma.moderationItem.create({
      data: {
        targetType: 'artist',
        targetId: legacy.id,
        artistId: legacy.id,
        snapshot: { proposed: { stageName: 'Rad' } },
      },
    });
    expect(await decide(it4.id, 'reject')).toMatchObject({ ok: true });
    expect((await fx.prisma.artist.findUniqueOrThrow({ where: { id: legacy.id } })).name).toBe(
      'Tekis Yangi',
    );
    expect(await itemStatus(it4.id)).toBe('rejected');
  });

  it("qo'shiq matni: tasdiq → published va tinglovchiga darhol ko'rinadi; rad → rejected; o'zgartirish → draft", async () => {
    const artist = await fx.artist('Matn Mod');
    const t = await fx.track(artist.id, { status: 'published', title: 'Matnli' });
    const lyr = await fx.prisma.lyrics.create({
      data: { trackId: t.id, language: 'uz-Latn', status: 'in_review', plainText: 'Birinchi satr' },
    });
    const item = await fx.prisma.moderationItem.create({
      data: {
        targetType: 'lyrics',
        targetId: lyr.id,
        artistId: artist.id,
        snapshot: { trackId: t.id, language: 'uz-Latn' },
      },
    });
    // Tinglovchi hali ko'rmaydi (404 keshlanmaydi).
    expect((await http({ method: 'GET', url: `/tracks/${t.id}/lyrics` })).statusCode).toBe(404);
    const view = (
      await http({
        method: 'GET',
        url: `/admin/moderation/items/${item.id}`,
        headers: bearer(mod.at),
      })
    ).json();
    expect(view).toMatchObject({ title: 'Matnli', body: 'Birinchi satr' });
    expect(await decide(item.id, 'approve')).toMatchObject({ ok: true, status: 'published' });
    expect((await fx.prisma.lyrics.findUniqueOrThrow({ where: { id: lyr.id } })).status).toBe(
      'published',
    );
    const pub = await http({ method: 'GET', url: `/tracks/${t.id}/lyrics` });
    expect(pub.statusCode).toBe(200);
    expect(JSON.stringify(pub.json())).toContain('Birinchi satr');

    const l2 = await fx.prisma.lyrics.create({
      data: { trackId: t.id, language: 'ru', status: 'in_review', plainText: 'Строка' },
    });
    const i2 = await fx.prisma.moderationItem.create({
      data: { targetType: 'lyrics', targetId: l2.id, artistId: artist.id },
    });
    expect(await decide(i2.id, 'reject')).toMatchObject({ ok: true, status: 'rejected' });
    expect((await fx.prisma.lyrics.findUniqueOrThrow({ where: { id: l2.id } })).status).toBe(
      'rejected',
    );
    const l3 = await fx.prisma.lyrics.create({
      data: { trackId: t.id, language: 'en', status: 'in_review', plainText: 'Line' },
    });
    const i3 = await fx.prisma.moderationItem.create({
      data: { targetType: 'lyrics', targetId: l3.id, artistId: artist.id },
    });
    expect(await decide(i3.id, 'request_changes')).toMatchObject({ ok: true, status: 'draft' });
    expect((await fx.prisma.lyrics.findUniqueOrThrow({ where: { id: l3.id } })).status).toBe(
      'draft',
    );
  });

  it('video: tasdiq → published, rad → rejected', async () => {
    const artist = await fx.artist('Video Mod');
    const mk = async (n: number) => {
      const v = await fx.prisma.video.create({
        data: {
          slug: `v-${n}-${Date.now()}`,
          title: `Klip ${n}`,
          source: 'youtube',
          youtubeVideoId: 'dQw4w9WgXcQ',
          status: 'in_review',
          rightsHolderType: 'artist',
          ownerArtistId: artist.id,
        },
      });
      return {
        v,
        item: await fx.prisma.moderationItem.create({
          data: { targetType: 'video', targetId: v.id, artistId: artist.id },
        }),
      };
    };
    const a = await mk(1);
    expect(await decide(a.item.id, 'approve')).toMatchObject({ ok: true, status: 'published' });
    expect(await fx.prisma.video.findUniqueOrThrow({ where: { id: a.v.id } })).toMatchObject({
      status: 'published',
    });
    const b = await mk(2);
    expect(await decide(b.item.id, 'reject')).toMatchObject({ ok: true, status: 'rejected' });
    expect((await fx.prisma.video.findUniqueOrThrow({ where: { id: b.v.id } })).status).toBe(
      'rejected',
    );
  });

  it("ringtone: tasdiq → published, rad → rejected, o'zgartirish → draft", async () => {
    const artist = await fx.artist('Ringtone Mod');
    const mk = async (n: number) => {
      const r = await fx.prisma.ringtone.create({
        data: { title: `Ring ${n}`, artistId: artist.id, status: 'in_review' },
      });
      return {
        r,
        item: await fx.prisma.moderationItem.create({
          data: { targetType: 'ringtone', targetId: r.id, artistId: artist.id },
        }),
      };
    };
    const a = await mk(1);
    const view = (
      await http({
        method: 'GET',
        url: `/admin/moderation/items/${a.item.id}`,
        headers: bearer(mod.at),
      })
    ).json();
    expect(view.title).toBe('Ring 1');
    expect(await decide(a.item.id, 'approve')).toMatchObject({ ok: true, status: 'published' });
    expect((await fx.prisma.ringtone.findUniqueOrThrow({ where: { id: a.r.id } })).status).toBe(
      'published',
    );
    const b = await mk(2);
    expect(await decide(b.item.id, 'reject')).toMatchObject({ ok: true, status: 'rejected' });
    expect((await fx.prisma.ringtone.findUniqueOrThrow({ where: { id: b.r.id } })).status).toBe(
      'rejected',
    );
    const c = await mk(3);
    expect(await decide(c.item.id, 'request_changes')).toMatchObject({ ok: true, status: 'draft' });
    expect((await fx.prisma.ringtone.findUniqueOrThrow({ where: { id: c.r.id } })).status).toBe(
      'draft',
    );
  });

  it("izoh: tasdiq → published, rad → removed; mavjud bo'lmagan izoh — 404 natija (500 emas)", async () => {
    const user = await fx.listener('+998903000212');
    const t = await fx.track((await fx.artist('Izoh Mod')).id, { status: 'published' });
    const mk = async (body: string) => {
      const c = await fx.prisma.comment.create({
        data: { userId: user.userId, trackId: t.id, body, status: 'pending' },
      });
      return {
        c,
        item: await fx.prisma.moderationItem.create({
          data: { targetType: 'comment', targetId: c.id },
        }),
      };
    };
    const a = await mk("Zo'r qo'shiq");
    expect(await decide(a.item.id, 'approve')).toMatchObject({ ok: true, status: 'published' });
    expect((await fx.prisma.comment.findUniqueOrThrow({ where: { id: a.c.id } })).status).toBe(
      'published',
    );
    const b = await mk('Spam');
    expect(await decide(b.item.id, 'reject')).toMatchObject({ ok: true, status: 'removed' });
    expect((await fx.prisma.comment.findUniqueOrThrow({ where: { id: b.c.id } })).status).toBe(
      'removed',
    );
    const ghost = await fx.prisma.moderationItem.create({
      data: { targetType: 'comment', targetId: '01900000-0000-7000-8000-000000000000' },
    });
    expect(await decide(ghost.id, 'approve')).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    expect(await itemStatus(ghost.id)).toBe('pending');
  });
});
