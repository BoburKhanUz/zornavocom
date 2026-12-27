/** Admin moderatsiya: ruxsat/2FA/step-up, qulflash, tasdiq → e'lon + navbatlar, rad, o'zgartirish so'rash, ISRC, reviziya. */
import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { QUEUE_NAMES } from '@zornavo/shared';
import { Queue } from 'bullmq';
import IORedis from 'ioredis';
import { AdminFixture, bearer, type Staff } from './admin-helpers';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

describe('Admin moderatsiya', () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let fx: AdminFixture;
  let mod: Staff;
  let mod2: Staff;

  const jobs = async (name: string) => {
    const conn = new IORedis(process.env.REDIS_URL!, { maxRetriesPerRequest: null });
    const q = new Queue(name, { connection: conn });
    const all = await q.getJobs(['waiting', 'delayed', 'prioritized']);
    await q.close();
    await conn.quit();
    return all;
  };

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    fx = new AdminFixture(app, http);
    await resetDb(fx.prisma);
    mod = await fx.staff('+998903000101', 'moderation.review');
    mod2 = await fx.staff('+998903000102', 'moderation.review');
  });

  after(async () => {
    await app.close();
  });

  it("ruxsatsiz / 2FA'siz / oddiy foydalanuvchi navbatni ko'ra olmaydi", async () => {
    const plain = await fx.listener('+998903000103');
    expect(
      (await http({ method: 'GET', url: '/admin/moderation/items', headers: bearer(plain.at) }))
        .statusCode,
    ).toBe(403);
    const noPerm = await fx.staff('+998903000104', 'catalog.read');
    expect(
      (await http({ method: 'GET', url: '/admin/moderation/items', headers: bearer(noPerm.at) }))
        .statusCode,
    ).toBe(403);
    // 2FA'siz sessiya (yangi telefon kirishi) — MFA_REQUIRED
    const s = await fx.phoneLogin('+998903000101');
    const r = await http({
      method: 'GET',
      url: '/admin/moderation/items',
      headers: bearer(s.tokens.accessToken),
    });
    expect(r.json().code).toBe('MFA_REQUIRED');
    expect((await http({ method: 'GET', url: '/admin/moderation/items' })).statusCode).toBe(401);
  });

  it('navbat: auto-check natijalari, ustuvorlik, validatsiya', async () => {
    const artist = await fx.artist('Navbat Artist');
    const { item, tracks } = await fx.releaseInReview(artist.id, {
      autoChecks: {
        loudness: { lufs: -2 },
        explicitLyrics: { detected: true },
        fingerprint: { matches: [{ score: 0.95 }] },
      },
    });
    await fx.prisma.moderationItem.update({ where: { id: item.id }, data: { priority: 10 } });
    const r = await http({
      method: 'GET',
      url: '/admin/moderation/items?type=album&priority=high',
      headers: bearer(mod.at),
    });
    expect(r.statusCode).toBe(200);
    const row = r.json().find((x: { id: string }) => x.id === item.id);
    expect(row).toBeTruthy();
    expect(row.type).toBe('album');
    expect(row.priority).toBe('high');
    expect(row.tracks[0].id).toBe(tracks[0]!.id);
    const byCode = Object.fromEntries(
      row.checks.map((c: { code: string; status: string }) => [c.code, c.status]),
    );
    expect(byCode).toMatchObject({
      loudness: 'fail',
      fingerprint: 'fail',
      explicit_lyrics: 'fail',
      cover_size: 'fail',
    });
    expect(
      (
        await http({
          method: 'GET',
          url: '/admin/moderation/items?limit=999',
          headers: bearer(mod.at),
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await http({
          method: 'GET',
          url: '/admin/moderation/items/not-a-uuid',
          headers: bearer(mod.at),
        })
      ).statusCode,
    ).toBe(400);
  });

  it('qulflash: boshqa moderator qulflangan elementni ololmaydi va qaror qilolmaydi', async () => {
    const artist = await fx.artist('Lock Artist');
    const { item } = await fx.releaseInReview(artist.id);
    const c = await http({
      method: 'POST',
      url: `/admin/moderation/items/${item.id}/claim`,
      headers: bearer(mod.at),
    });
    expect(c.statusCode).toBe(200);
    expect(c.json().status).toBe('in_review');
    expect(c.json().lockedUntil).toBeTruthy();
    const c2 = await http({
      method: 'POST',
      url: `/admin/moderation/items/${item.id}/claim`,
      headers: bearer(mod2.at),
    });
    expect(c2.json().code).toBe('MODERATION_LOCKED');
    const d = await http({
      method: 'POST',
      url: '/admin/moderation/decisions',
      headers: bearer(mod2.at),
      payload: { itemIds: [item.id], decision: 'approve' },
    });
    expect(d.statusCode).toBe(200);
    expect(d.json().results[0]).toMatchObject({ ok: false, code: 'MODERATION_LOCKED' });
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/moderation/items/${item.id}/release`,
          headers: bearer(mod.at),
        })
      ).statusCode,
    ).toBe(204);
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/moderation/items/${item.id}/claim`,
          headers: bearer(mod2.at),
        })
      ).statusCode,
    ).toBe(200);
  });

  it("tasdiq: step-up talab qilinadi; reliz va treklar e'lon qilinadi, indeks va bildirishnoma navbatga", async () => {
    const owner = await fx.listener('+998903000105');
    const artist = await fx.artist('Publish Artist');
    const { item, album, tracks } = await fx.releaseInReview(artist.id, {
      trackCount: 2,
      submittedById: owner.userId,
    });

    // I-10: sarlavha — haqiqiy reliz turi (single, "Albom" emas) va artist nomi ("Tinglovchi" emas); PII yo'q.
    await fx.prisma.user.update({
      where: { id: owner.userId },
      data: { displayName: 'Tinglovchi' },
    });
    const plainView = (
      await http({
        method: 'GET',
        url: `/admin/moderation/items/${item.id}`,
        headers: bearer(mod.at),
      })
    ).json();
    expect(plainView).toMatchObject({ submittedBy: 'Publish Artist', submittedByUser: null });
    await fx.prisma.user.update({
      where: { id: owner.userId },
      data: { username: 'publish_owner' },
    });
    const view = (
      await http({
        method: 'GET',
        url: `/admin/moderation/items/${item.id}`,
        headers: bearer(mod.at),
      })
    ).json();
    expect(view).toMatchObject({
      type: 'album',
      releaseType: 'single',
      submittedBy: 'Publish Artist',
    });
    expect(view.submittedByUser).toMatch(/· @publish_owner$/);
    expect(view.submittedByUser).not.toContain('+998');

    // Studiyada qoralama trekka yozilgan matn (draft) reliz bilan birga e'lon qilinishi kerak.
    const lyr = await fx.prisma.lyrics.create({
      data: {
        trackId: tracks[0]!.id,
        language: 'uz-Latn',
        plainText: 'Tong otdi',
        status: 'draft',
        source: 'studio',
      },
    });

    await fx.expireStepUp(mod.userId);
    const noStep = await http({
      method: 'POST',
      url: '/admin/moderation/decisions',
      headers: bearer(mod.at),
      payload: { itemIds: [item.id], decision: 'approve' },
    });
    expect(noStep.json().code).toBe('STEP_UP_REQUIRED');
    await fx.stepUp(mod);

    const bad = await http({
      method: 'POST',
      url: '/admin/moderation/decisions',
      headers: bearer(mod.at),
      payload: { itemIds: [], decision: 'approve' },
    });
    expect(bad.statusCode).toBe(400);

    const r = await http({
      method: 'POST',
      url: '/admin/moderation/decisions',
      headers: bearer(mod.at),
      payload: { itemIds: [item.id], decision: 'approve', note: 'ok' },
    });
    expect(r.statusCode).toBe(200);
    expect(r.json().results[0]).toMatchObject({ ok: true, status: 'published' });
    expect((await fx.prisma.album.findUniqueOrThrow({ where: { id: album.id } })).status).toBe(
      'published',
    );
    for (const t of tracks)
      expect((await fx.prisma.track.findUniqueOrThrow({ where: { id: t.id } })).status).toBe(
        'published',
      );
    expect(
      (await fx.prisma.moderationItem.findUniqueOrThrow({ where: { id: item.id } })).status,
    ).toBe('approved');
    expect((await fx.prisma.lyrics.findUniqueOrThrow({ where: { id: lyr.id } })).status).toBe(
      'published',
    );
    const pubLyrics = await http({ method: 'GET', url: `/tracks/${tracks[0]!.id}/lyrics` });
    expect(pubLyrics.statusCode).toBe(200);

    const idx = await jobs(QUEUE_NAMES.searchIndex);
    expect(idx.some((j) => j.data.entity === 'album' && j.data.ids.includes(album.id))).toBe(true);
    expect(
      idx.some((j) => j.data.entity === 'track' && tracks.every((t) => j.data.ids.includes(t.id))),
    ).toBe(true);
    const notes = await jobs(QUEUE_NAMES.domainEvents);
    expect(
      notes.some((j) => j.data.kind === 'release.published' && j.data.albumId === album.id),
    ).toBe(true);
    expect(
      notes.some((j) => j.data.kind === 'moderation.decided' && j.data.userId === owner.userId),
    ).toBe(true);
    await new Promise((res) => setTimeout(res, 50));
    expect(
      await fx.prisma.auditLog.count({
        where: { action: 'moderation.approve', entityId: album.id },
      }),
    ).toBe(1);

    // Takror qaror — element yopiq
    const again = await http({
      method: 'POST',
      url: '/admin/moderation/decisions',
      headers: bearer(mod.at),
      payload: { itemIds: [item.id], decision: 'reject', reason: 'other' },
    });
    expect(again.json().results[0]).toMatchObject({ ok: false, code: 'MODERATION_NOT_OPEN' });
  });

  it("rad etish sababsiz — 400; sabab bilan — rejected; o'zgartirish so'rash — draft", async () => {
    const artist = await fx.artist('Reject Artist');
    const a = await fx.releaseInReview(artist.id);
    expect(
      (
        await http({
          method: 'POST',
          url: '/admin/moderation/decisions',
          headers: bearer(mod.at),
          payload: { itemIds: [a.item.id], decision: 'reject' },
        })
      ).json().code,
    ).toBe('REASON_REQUIRED');
    // Sabab kodi (REJECTION_REASONS) seed'dagi moderation_reasons kodi bilan bog'lanadi — izohga xom "[kod]" tushmaydi.
    const reason = await fx.prisma.moderationReason.upsert({
      where: { code: 'cover_low_resolution' },
      create: {
        code: 'cover_low_resolution',
        labelI18n: { 'uz-Latn': 'Muqova sifati past' },
        targetTypes: ['album'],
      },
      update: {},
    });
    const r = await http({
      method: 'POST',
      url: '/admin/moderation/decisions',
      headers: bearer(mod.at),
      payload: {
        itemIds: [a.item.id],
        decision: 'reject',
        reason: 'cover_low_resolution',
        note: 'Muqova 500px',
      },
    });
    expect(r.json().results[0]).toMatchObject({ ok: true, status: 'rejected' });
    expect((await fx.prisma.album.findUniqueOrThrow({ where: { id: a.album.id } })).status).toBe(
      'rejected',
    );
    expect(
      (await fx.prisma.track.findUniqueOrThrow({ where: { id: a.tracks[0]!.id } })).status,
    ).toBe('rejected');
    const dec = await fx.prisma.moderationDecision.findFirstOrThrow({
      where: { itemId: a.item.id, action: 'reject' },
    });
    expect(dec.note).toBe('Muqova 500px');
    expect(dec.reasonId).toBe(reason.id);

    const b = await fx.releaseInReview(artist.id);
    const rc = await http({
      method: 'POST',
      url: '/admin/moderation/decisions',
      headers: bearer(mod.at),
      payload: {
        itemIds: [b.item.id],
        decision: 'request_changes',
        note: "Metama'lumotni tuzating",
      },
    });
    expect(rc.json().results[0]).toMatchObject({ ok: true, status: 'changes_requested' });
    expect((await fx.prisma.album.findUniqueOrThrow({ where: { id: b.album.id } })).status).toBe(
      'draft',
    );
    expect(
      (await fx.prisma.moderationItem.findUniqueOrThrow({ where: { id: b.item.id } })).status,
    ).toBe('changes_requested');
    const h = await http({
      method: 'GET',
      url: `/admin/moderation/items/${b.item.id}/history`,
      headers: bearer(mod.at),
    });
    expect(h.json().map((x: { action: string }) => x.action)).toContain('request_changes');
  });

  it("ISRC to'qnashuvi: oddiy tasdiq 409, clear_new bilan tasdiqlanadi va o'zgarish yoziladi", async () => {
    const artist = await fx.artist('Isrc Artist');
    await fx.track(artist.id, { status: 'published', isrc: 'UZAAA2600001' });
    const { item, tracks } = await fx.releaseInReview(artist.id, {
      isrc: 'UZAAA2600001',
      autoChecks: {
        isrcConflict: [{ trackId: 'x', isrc: 'UZAAA2600001', conflictingTrackIds: [] }],
      },
    });
    const list = (
      await http({ method: 'GET', url: '/admin/moderation/items', headers: bearer(mod.at) })
    ).json();
    expect(
      list
        .find((x: { id: string }) => x.id === item.id)
        .checks.some((c: { code: string }) => c.code === 'isrc_conflict'),
    ).toBe(true);
    const r = await http({
      method: 'POST',
      url: '/admin/moderation/decisions',
      headers: bearer(mod.at),
      payload: { itemIds: [item.id], decision: 'approve' },
    });
    expect(r.json().results[0]).toMatchObject({ ok: false, code: 'ISRC_CONFLICT' });
    expect((await fx.prisma.track.findUniqueOrThrow({ where: { id: tracks[0]!.id } })).status).toBe(
      'in_review',
    );
    const ok = await http({
      method: 'POST',
      url: '/admin/moderation/decisions',
      headers: bearer(mod.at),
      payload: { itemIds: [item.id], decision: 'approve', isrcResolution: 'clear_new' },
    });
    expect(ok.json().results[0]).toMatchObject({ ok: true, status: 'published' });
    const t = await fx.prisma.track.findUniqueOrThrow({ where: { id: tracks[0]!.id } });
    expect(t.isrc).toBeNull();
    expect(
      await fx.prisma.entityChange.count({
        where: { entityId: t.id, source: 'moderation.isrc_conflict' },
      }),
    ).toBe(1);
  });

  it("trek reviziyasi tasdiqlansa jonli trekka qo'llanadi (entity_changes)", async () => {
    const artist = await fx.artist('Rev Artist');
    const t = await fx.track(artist.id, { status: 'published', title: 'Eski nom' });
    const rev = await fx.prisma.trackRevision.create({
      data: {
        entityId: t.id,
        revision: 1,
        payload: { title: 'Yangi nom', explicit: true, ownerArtistId: 'hack' },
        status: 'pending_review',
      },
    });
    const item = await fx.prisma.moderationItem.create({
      data: { targetType: 'track_revision', targetId: rev.id, artistId: artist.id },
    });
    const v = (
      await http({
        method: 'GET',
        url: `/admin/moderation/items/${item.id}`,
        headers: bearer(mod.at),
      })
    ).json();
    expect(v.diff).toEqual(
      expect.arrayContaining([{ field: 'title', before: 'Eski nom', after: 'Yangi nom' }]),
    );
    const r = await http({
      method: 'POST',
      url: '/admin/moderation/decisions',
      headers: bearer(mod.at),
      payload: { itemIds: [item.id], decision: 'approve' },
    });
    expect(r.json().results[0]).toMatchObject({ ok: true, status: 'applied' });
    const after = await fx.prisma.track.findUniqueOrThrow({ where: { id: t.id } });
    expect(after.title).toBe('Yangi nom');
    expect(after.explicit).toBe(true);
    expect(after.ownerArtistId).toBe(artist.id); // ruxsat etilmagan maydon e'tiborsiz
    expect(
      (await fx.prisma.trackRevision.findUniqueOrThrow({ where: { id: rev.id } })).status,
    ).toBe('applied');
    expect(
      await fx.prisma.entityChange.count({ where: { entityId: t.id, source: 'moderation' } }),
    ).toBe(1);
  });

  it("preview: audio tayyor bo'lmasa 404, tayyor bo'lsa qisqa imzolangan havola", async () => {
    const artist = await fx.artist('Preview Artist');
    const { item, tracks } = await fx.releaseInReview(artist.id);
    expect(
      (
        await http({
          method: 'GET',
          url: `/admin/moderation/items/${item.id}/preview`,
          headers: bearer(mod.at),
        })
      ).json().code,
    ).toBe('AUDIO_NOT_READY');
    const orig = await fx.prisma.mediaAsset.create({
      data: {
        kind: 'audio_original',
        usage: 'track_audio',
        status: 'ready',
        bucket: 'zornavo-originals',
        storageKey: `o/${tracks[0]!.id}/a.wav`,
      },
    });
    await fx.prisma.mediaAsset.create({
      data: {
        parentId: orig.id,
        kind: 'audio_stream',
        usage: 'track_audio',
        status: 'ready',
        bucket: 'zornavo-media',
        storageKey: `hls/${tracks[0]!.id}/normal/index.m3u8`,
        audioQuality: 'normal',
      },
    });
    await fx.prisma.track.update({ where: { id: tracks[0]!.id }, data: { audioAssetId: orig.id } });
    const p = await http({
      method: 'GET',
      url: `/admin/moderation/items/${item.id}/preview`,
      headers: bearer(mod.at),
    });
    expect(p.statusCode).toBe(200);
    expect(p.json().url).toMatch(/sig=/);
    expect(new Date(p.json().expiresAt).getTime() - Date.now()).toBeLessThanOrEqual(121_000);
    const other = await fx.track(artist.id);
    expect(
      (
        await http({
          method: 'GET',
          url: `/admin/moderation/items/${item.id}/preview?trackId=${other.id}`,
          headers: bearer(mod.at),
        })
      ).statusCode,
    ).toBe(404);
  });
});
