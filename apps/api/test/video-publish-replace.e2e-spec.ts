/**
 * Klip fayli: (1) qayta ishlash tugamasdan "Nashr qilish" — so'rov qabul qilinadi, tayyor bo'lgach ochiladi;
 * (2) faylni almashtirish (studio/admin) — eskisi yangisi tayyor (va studioda tasdiqlangan) bo'lguncha ijro etiladi.
 */
import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import {
  afterVideoProcessed,
  lockVideosOfAsset,
  readReplacement,
} from '../src/media-extras/video-lifecycle';
import type { PrismaService } from '../src/prisma/prisma.service';
import { AdminFixture, bearer, type Staff } from './admin-helpers';
import { makeUser, type TestUser } from './listener-fixtures';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

describe('Klip: nashr qilish va faylni almashtirish', () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let fx: AdminFixture;
  let prisma: PrismaService;
  let cat: Staff;
  let reader: Staff;
  let mod: Staff;
  let artistId: string;
  let owner: TestUser;
  let stranger: TestUser;

  const asset = async (uploadedById: string, status = 'processing', name = 'clip.mp4') =>
    (
      await prisma.mediaAsset.create({
        data: {
          kind: 'video_original',
          usage: 'video',
          status: status as 'ready',
          bucket: 'zornavo-originals',
          storageKey: `t/${Date.now()}-${Math.random()}/${name}`,
          originalFilename: name,
          uploadedById,
        },
      })
    ).id;

  const create = (originalAssetId: string, publish: boolean) =>
    http({
      method: 'POST',
      url: '/admin/catalog/videos',
      headers: bearer(cat.at),
      payload: { title: 'Klip', artistId, originalAssetId, publish },
    });
  const patch = (id: string, payload: object) =>
    http({
      method: 'PATCH',
      url: `/admin/catalog/videos/${id}`,
      headers: bearer(cat.at),
      payload,
    });
  /** Worker'ning yakuniy tranzaksiyasi (qayta ishlash tugadi yoki rad etildi). */
  const finish = (assetId: string, ok = true) =>
    prisma.$transaction(async (tx) => {
      await lockVideosOfAsset(tx, assetId);
      await tx.mediaAsset.updateMany({
        where: { id: assetId, status: { not: 'deleted' } },
        data: ok
          ? {
              status: 'ready',
              durationMs: 61_000,
              metadata: { hlsMaster: `hls/v/${assetId}/m.m3u8` },
            }
          : { status: 'failed', errorMessage: 'INVALID_VIDEO: buzuq' },
      });
      return afterVideoProcessed(tx, assetId);
    });
  const adminRow = async (id: string) =>
    (
      await http({
        method: 'GET',
        url: '/admin/catalog/videos?limit=100',
        headers: bearer(reader.at),
      })
    )
      .json()
      .find((v: { id: string }) => v.id === id);
  const adminReplace = (id: string, originalAssetId: string, at = cat.at) =>
    http({
      method: 'POST',
      url: `/admin/catalog/videos/${id}/file`,
      headers: bearer(at),
      payload: { originalAssetId },
    });
  const studioReplace = (id: string, uploadId: string, u = owner) =>
    http({
      method: 'POST',
      url: `/studio/videos/${id}/file`,
      headers: u.headers,
      payload: { uploadId },
    });
  const decide = async (itemId: string, decision: string) =>
    (
      await http({
        method: 'POST',
        url: '/admin/moderation/decisions',
        headers: bearer(mod.at),
        payload: { itemIds: [itemId], decision, ...(decision === 'approve' ? {} : { note: 'x' }) },
      })
    ).json().results[0];
  const openItem = (id: string) =>
    prisma.moderationItem.findFirst({
      where: { targetType: 'video', targetId: id, status: 'pending' },
    });
  /** Nashr qilingan, fayli tayyor klip. */
  const live = async () => {
    const a = await asset(cat.userId);
    await finish(a);
    const r = await create(a, true);
    expect(r.json().status).toBe('published');
    return { id: r.json().id as string, asset: a };
  };
  const visible = async (id: string) =>
    (await http({ method: 'GET', url: `/videos/${id}` })).statusCode === 200;
  const row = (id: string) => prisma.video.findUniqueOrThrow({ where: { id } });

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    fx = new AdminFixture(app, http);
    prisma = fx.prisma;
    await resetDb(prisma);
    cat = await fx.staff('+998903000301', 'catalog.read', 'catalog.write', 'moderation.takedown');
    reader = await fx.staff('+998903000302', 'catalog.read');
    mod = await fx.staff('+998903000303', 'moderation.review');
    artistId = (await fx.artist('Klip Artist')).id;
    owner = await makeUser(app, { roles: ['listener', 'artist'] });
    stranger = await makeUser(app, { roles: ['listener', 'artist'] });
    await prisma.artistMember.create({ data: { artistId, userId: owner.id, role: 'owner' } });
  });

  after(async () => {
    await app.close();
  });

  it("admin: qayta ishlanayotgan klipni darhol nashr qilish — qabul qilinadi, lekin tinglovchiga hali ko'rinmaydi", async () => {
    const a = await asset(cat.userId);
    const r = await create(a, true);
    expect(r.statusCode).toBeLessThan(300);
    expect(r.json().status).toBe('scheduled');
    expect(await visible(r.json().id)).toBe(false);

    const d = (await create(await asset(cat.userId), false)).json();
    const p = await patch(d.id, { status: 'published' });
    expect(p.statusCode).toBe(200);
    expect(await row(d.id)).toMatchObject({ status: 'scheduled', publishedAt: null });
    expect(await visible(d.id)).toBe(false);
    expect(await adminRow(d.id)).toMatchObject({
      status: 'scheduled',
      processing: 'processing',
      publishPending: true,
      replacement: null,
    });
    // takroriy bosish xato emas
    expect((await patch(d.id, { status: 'published' })).statusCode).toBe(200);

    expect(await finish(a)).toEqual([r.json().id]);
    expect(await row(r.json().id)).toMatchObject({ status: 'published' });
    expect((await row(r.json().id)).publishedAt).toBeTruthy();
    expect(await visible(r.json().id)).toBe(true);
    expect(await visible(d.id)).toBe(false);
  });

  it("admin ko'rigi: e'lon qilinmagan klipni imzolangan havola bilan ko'radi; tayyor emas / YouTube / ruxsatsiz — rad", async () => {
    const preview = (id: string, headers?: Record<string, string>) =>
      http({ method: 'GET', url: `/admin/catalog/videos/${id}/preview`, headers });
    const a = await asset(cat.userId);
    const id = (await create(a, false)).json().id;
    const early = await preview(id, bearer(reader.at));
    expect(early.statusCode).toBe(404);
    expect(early.json().code).toBe('VIDEO_NOT_READY');
    await finish(a);
    const ok = await preview(id, bearer(reader.at));
    expect(ok.statusCode).toBe(200);
    const url = new URL(ok.json().url);
    expect(url.pathname.endsWith(`/hls/v/${a}/m.m3u8`)).toBe(true);
    expect(url.searchParams.get('sig')).toBeTruthy();
    expect(new Date(ok.json().expiresAt).getTime()).toBeGreaterThan(Date.now());
    expect(await visible(id)).toBe(false);
    expect((await preview(id)).statusCode).toBe(401);
    expect((await preview(id, owner.headers)).statusCode).toBe(403);
    const yt = await http({
      method: 'POST',
      url: '/admin/catalog/videos',
      headers: bearer(cat.at),
      payload: { title: 'YT', artistId, youtubeUrl: 'https://youtu.be/dQw4w9WgXcQ' },
    });
    expect((await preview(yt.json().id, bearer(cat.at))).statusCode).toBe(404);
  });

  it("ishlov xatosi: klip ochilmaydi, xato ko'rinadi, qayta nashr — tushunarli rad", async () => {
    const a = await asset(cat.userId);
    const id = (await create(a, true)).json().id;
    expect(await finish(a, false)).toEqual([]);
    expect(await visible(id)).toBe(false);
    expect(await adminRow(id)).toMatchObject({
      status: 'scheduled',
      processing: 'failed',
      processingError: 'INVALID_VIDEO',
      publishPending: false,
    });
    const again = await patch(id, { status: 'published' });
    expect(again.statusCode).toBe(409);
    expect(again.json().code).toBe('VIDEO_PROCESSING_FAILED');

    // yaroqli fayl qo'yilsa — nashr ruxsati saqlanadi va tayyor bo'lgach ochiladi
    const b = await asset(cat.userId);
    expect((await adminReplace(id, b)).json()).toMatchObject({ switched: true });
    expect(await visible(id)).toBe(false);
    expect(await finish(b)).toEqual([id]);
    expect(await visible(id)).toBe(true);
  });

  it("premyera: fayl tayyor bo'lsa ham vaqti kelguncha ochilmaydi; takedown'dan qaytarish ham faylni kutadi", async () => {
    const a = await asset(cat.userId);
    const id = (await create(a, true)).json().id;
    await prisma.video.update({
      where: { id },
      data: { releaseAt: new Date(Date.now() + 86400_000) },
    });
    expect(await finish(a)).toEqual([]);
    expect(await visible(id)).toBe(false);
    expect((await row(id)).status).toBe('scheduled');

    const b = await asset(cat.userId);
    const t = (await create(b, true)).json().id;
    expect((await patch(t, { status: 'taken_down' })).statusCode).toBe(200);
    expect(await finish(b)).toEqual([]); // olib tashlangan klip tayyor bo'lsa ham ochilmaydi
    await prisma.mediaAsset.update({ where: { id: b }, data: { status: 'processing' } });
    expect((await patch(t, { status: 'published' })).statusCode).toBe(200);
    expect((await row(t)).status).toBe('scheduled');
    expect(await finish(b)).toEqual([t]);
  });

  it("avval noto'g'ri e'lon qilingan (fayli tayyor emas) klip tinglovchidan yashirin", async () => {
    const a = await asset(cat.userId);
    const id = (await create(a, false)).json().id;
    await prisma.video.update({
      where: { id },
      data: { status: 'published', publishedAt: new Date() },
    });
    expect(await visible(id)).toBe(false);
    await finish(a);
    expect(await visible(id)).toBe(true);
  });

  it("admin almashtirish: eskisi yangisi tayyor bo'lguncha qoladi, keyin almashadi; ruxsat, YouTube, audit", async () => {
    const v = await live();
    const b = await asset(cat.userId, 'processing', 'yangi.mp4');
    expect((await adminReplace(v.id, b, reader.at)).statusCode).toBe(403);
    // begona xodimning yuklamasi qabul qilinmaydi
    const foreign = await adminReplace(v.id, await asset(owner.id));
    expect(foreign.json().code).toBe('UPLOAD_NOT_FOUND');

    const r = await adminReplace(v.id, b);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ id: v.id, switched: false });
    expect(await row(v.id)).toMatchObject({ originalAssetId: v.asset, status: 'published' });
    expect(await visible(v.id)).toBe(true);
    expect((await adminRow(v.id)).replacement).toMatchObject({
      state: 'processing',
      fileName: 'yangi.mp4',
    });
    expect((await adminReplace(v.id, b)).json().code).toBe('UPLOAD_IN_USE');

    expect(await finish(b)).toEqual([v.id]);
    expect(await row(v.id)).toMatchObject({
      originalAssetId: b,
      status: 'published',
      durationMs: 61_000,
      metadata: null,
    });
    expect(await visible(v.id)).toBe(true);
    const old = await prisma.mediaAsset.findUniqueOrThrow({ where: { id: v.asset } });
    expect(old).toMatchObject({ status: 'deleted', metadata: { replacedAt: expect.any(String) } });
    expect(
      await prisma.auditLog.count({
        where: { action: 'catalog.video.replace_file', entityId: v.id },
      }),
    ).toBeGreaterThan(0);

    const yt = await http({
      method: 'POST',
      url: '/admin/catalog/videos',
      headers: bearer(cat.at),
      payload: { title: 'YT', artistId, youtubeUrl: 'https://youtu.be/dQw4w9WgXcQ', publish: true },
    });
    expect(yt.json().status).toBe('published');
    const no = await adminReplace(yt.json().id, await asset(cat.userId));
    expect(no.statusCode).toBe(400);
    expect(no.json().code).toBe('VIDEO_FILE_NOT_REPLACEABLE');
  });

  it("almashtirish xatosi: eski fayl ijroda qoladi; ketma-ket almashtirishda oxirgisi o'tadi", async () => {
    const v = await live();
    const bad = await asset(cat.userId);
    await adminReplace(v.id, bad);
    expect(await finish(bad, false)).toEqual([]);
    expect(await row(v.id)).toMatchObject({ originalAssetId: v.asset, status: 'published' });
    expect(await visible(v.id)).toBe(true);
    expect((await adminRow(v.id)).replacement).toMatchObject({
      state: 'failed',
      error: 'INVALID_VIDEO',
    });

    const [b, c] = [await asset(cat.userId), await asset(cat.userId)];
    await adminReplace(v.id, b);
    expect((await adminReplace(v.id, c)).statusCode).toBe(200);
    expect(await finish(b)).toEqual([]); // eskirgan fayl kech tayyor bo'ldi — o'tmaydi
    expect((await prisma.mediaAsset.findUniqueOrThrow({ where: { id: b } })).status).toBe(
      'deleted',
    );
    expect(await finish(c)).toEqual([v.id]);
    expect((await row(v.id)).originalAssetId).toBe(c);
  });

  it("studio: jonli klipning yangi fayli moderatsiyadan o'tmasdan chiqmaydi", async () => {
    const v = await live();
    const b = await asset(owner.id, 'processing', 'studio.mp4');
    expect((await studioReplace(v.id, b, stranger)).statusCode).toBe(404);
    const r = await studioReplace(v.id, b);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({
      status: 'published',
      replacement: { state: 'in_review', fileName: 'studio.mp4' },
    });
    // tayyor bo'ldi, lekin tasdiqlanmagan — eski fayl
    expect(await finish(b)).toEqual([]);
    expect((await row(v.id)).originalAssetId).toBe(v.asset);
    // ko'rilayotgan fayl ustidan almashtirib bo'lmaydi
    const again = await studioReplace(v.id, await asset(owner.id));
    expect(again.statusCode).toBe(409);
    expect(again.json().code).toBe('VIDEO_REPLACEMENT_PENDING');

    const item = await openItem(v.id);
    const shown = await http({
      method: 'GET',
      url: `/admin/moderation/items/${item!.id}`,
      headers: bearer(mod.at),
    });
    expect(shown.json().diff).toEqual([
      { field: 'videoFile', before: 'clip.mp4', after: 'studio.mp4' },
    ]);
    // moderator aynan YANGI faylni ko'radi (jonli eskisini emas)
    expect(new URL(shown.json().videoUrl).pathname.endsWith(`/hls/v/${b}/m.m3u8`)).toBe(true);
    const watch = await http({
      method: 'GET',
      url: `/admin/moderation/items/${item!.id}/preview`,
      headers: bearer(mod.at),
    });
    expect(new URL(watch.json().url).pathname.endsWith(`/hls/v/${b}/m.m3u8`)).toBe(true);
    expect(await decide(item!.id, 'approve')).toMatchObject({ ok: true, status: 'published' });
    expect((await row(v.id)).originalAssetId).toBe(b);
    expect(await visible(v.id)).toBe(true);
  });

  it("studio: tasdiq ishlovdan oldin — tayyor bo'lgach almashadi; rad/o'zgartirish — eskisi qoladi va qayta yuborish mumkin", async () => {
    const v = await live();
    for (const d of ['request_changes', 'reject']) {
      const x = await asset(owner.id);
      expect((await studioReplace(v.id, x)).statusCode).toBe(200);
      expect(await decide((await openItem(v.id))!.id, d)).toMatchObject({ ok: true });
      expect(await row(v.id)).toMatchObject({ originalAssetId: v.asset, status: 'published' });
      expect(readReplacement((await row(v.id)).metadata)).toMatchObject({
        assetId: null,
        outcome: 'rejected',
      });
      expect(await finish(x)).toEqual([]);
    }
    const b = await asset(owner.id);
    await studioReplace(v.id, b);
    expect(await decide((await openItem(v.id))!.id, 'approve')).toMatchObject({ ok: true });
    expect((await row(v.id)).originalAssetId).toBe(v.asset);
    expect(await finish(b)).toEqual([v.id]);
    expect((await row(v.id)).originalAssetId).toBe(b);

    // ishlov xatosi — moderatsiya elementi ham yopiladi
    const bad = await asset(owner.id);
    await studioReplace(v.id, bad);
    const item = await openItem(v.id);
    await finish(bad, false);
    expect(
      (await prisma.moderationItem.findUniqueOrThrow({ where: { id: item!.id } })).status,
    ).toBe('cancelled');
    expect(await visible(v.id)).toBe(true);
  });

  it("studio: qoralama — moderatsiyasiz almashadi, tayyor bo'lguncha yuborib bo'lmaydi; ko'rib chiqilayotgani — 409", async () => {
    const a = await asset(cat.userId);
    await finish(a);
    const id = (await create(a, false)).json().id;
    const b = await asset(owner.id);
    expect((await studioReplace(id, b)).json().replacement.state).toBe('processing');
    expect(await openItem(id)).toBeNull();
    const submit = () =>
      http({ method: 'POST', url: `/studio/videos/${id}/submit`, headers: owner.headers });
    expect((await submit()).json().code).toBe('VIDEO_REPLACEMENT_PENDING');
    // admin nashri tekshirilmagan studio faylini o'tkazib yubormaydi
    expect((await patch(id, { status: 'published' })).json().code).toBe(
      'VIDEO_REPLACEMENT_PENDING',
    );
    await finish(b);
    expect(await row(id)).toMatchObject({ originalAssetId: b, status: 'draft' });
    expect((await submit()).statusCode).toBeLessThan(300);
    expect((await studioReplace(id, await asset(owner.id))).json().code).toBe('VIDEO_NOT_EDITABLE');
    expect((await adminReplace(id, await asset(cat.userId))).json().code).toBe(
      'VIDEO_NOT_EDITABLE',
    );
  });

  it("moderator tayyor bo'lmagan klipni tasdiqlasa — navbatda; xatoli faylni tasdiqlab bo'lmaydi", async () => {
    await flushRedis(); // so'rov chegarasi (10/daq) oldingi testlardan
    const mk = async () => {
      const a = await asset(owner.id);
      const id = (await create(await asset(cat.userId), false)).json().id;
      // eski fayl hali tayyor emas — darhol o'tadi
      expect((await studioReplace(id, a)).statusCode).toBe(200);
      await http({ method: 'POST', url: `/studio/videos/${id}/submit`, headers: owner.headers });
      return { a, id, item: (await openItem(id))! };
    };
    const x = await mk();
    expect(await decide(x.item.id, 'approve')).toMatchObject({ ok: true, status: 'scheduled' });
    expect(await visible(x.id)).toBe(false);
    const mine = await http({
      method: 'GET',
      url: `/studio/videos/${x.id}`,
      headers: owner.headers,
    });
    expect(mine.json()).toMatchObject({ status: 'scheduled', publishPending: true });
    expect(await finish(x.a)).toEqual([x.id]);
    expect(await visible(x.id)).toBe(true);

    const y = await mk();
    const wait = { url: `/admin/moderation/items/${y.item.id}`, headers: bearer(mod.at) };
    expect((await http({ method: 'GET', ...wait })).json().videoUrl).toBeNull();
    const none = await http({ method: 'GET', ...wait, url: `${wait.url}/preview` });
    expect(none.json()).toMatchObject({ statusCode: 404, code: 'VIDEO_NOT_READY' });
    await finish(y.a, false);
    expect(await decide(y.item.id, 'approve')).toMatchObject({
      ok: false,
      code: 'VIDEO_PROCESSING_FAILED',
    });
    expect(await decide(y.item.id, 'reject')).toMatchObject({ ok: true, status: 'rejected' });
  });
});
