/** Admin katalog (tahrir, tarix/qaytarish, dublikat/birlashtirish, import, video) va muharrirlik (bosh sahifa, banner, pleylist, sahifa, tarjima). */
import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { AdminFixture, bearer, type Staff } from './admin-helpers';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

describe('Admin katalog va muharrirlik', () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let fx: AdminFixture;
  let cat: Staff;
  let reader: Staff;
  let editor: Staff;

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    fx = new AdminFixture(app, http);
    await resetDb(fx.prisma);
    cat = await fx.staff(
      '+998903000201',
      'catalog.read',
      'catalog.write',
      'catalog.merge',
      'catalog.import',
      'moderation.takedown',
    );
    reader = await fx.staff('+998903000202', 'catalog.read');
    editor = await fx.staff('+998903000203', 'editorial.manage', 'cms.manage');
  });

  after(async () => {
    await app.close();
  });

  it("trek tahriri: ruxsat, validatsiya, ISRC to'qnashuvi, tarix va qaytarish", async () => {
    const artist = await fx.artist('Katalog Artist');
    const t1 = await fx.track(artist.id, {
      status: 'published',
      title: 'Birinchi',
      isrc: 'UZA012600001',
    });
    const t2 = await fx.track(artist.id, { status: 'published', title: 'Ikkinchi' });

    const list = await http({
      method: 'GET',
      url: '/admin/catalog/tracks?q=Birinchi',
      headers: bearer(reader.at),
    });
    expect(list.statusCode).toBe(200);
    expect(list.json().map((r: { id: string }) => r.id)).toContain(t1.id);

    // faqat o'qish ruxsati bilan tahrir — 403
    expect(
      (
        await http({
          method: 'PATCH',
          url: `/admin/catalog/tracks/${t1.id}`,
          headers: bearer(reader.at),
          payload: { title: 'X' },
        })
      ).statusCode,
    ).toBe(403);
    // noma'lum maydon (strict) — 400
    expect(
      (
        await http({
          method: 'PATCH',
          url: `/admin/catalog/tracks/${t1.id}`,
          headers: bearer(cat.at),
          payload: { ownerArtistId: artist.id },
        })
      ).statusCode,
    ).toBe(400);
    // ISRC band — 409
    const dup = await http({
      method: 'PATCH',
      url: `/admin/catalog/tracks/${t2.id}`,
      headers: bearer(cat.at),
      payload: { isrc: 'UZA012600001' },
    });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().code).toBe('ISRC_CONFLICT');

    const ok = await http({
      method: 'PATCH',
      url: `/admin/catalog/tracks/${t1.id}`,
      headers: bearer(cat.at),
      payload: { title: 'Birinchi (remaster)', explicit: true },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().title).toBe('Birinchi (remaster)');

    const hist = await http({
      method: 'GET',
      url: `/admin/catalog/history?entityType=track&entityId=${t1.id}`,
      headers: bearer(reader.at),
    });
    expect(hist.statusCode).toBe(200);
    const change = hist.json()[0];
    expect(change).toBeTruthy();

    // step-up eskirgan — qaytarish 401/403 STEP_UP_REQUIRED
    await fx.expireStepUp(cat.userId);
    const su = await http({
      method: 'POST',
      url: `/admin/catalog/history/${change.id}/revert`,
      headers: bearer(cat.at),
    });
    expect(su.json().code).toBe('STEP_UP_REQUIRED');
    await fx.stepUp(cat);
    const rev = await http({
      method: 'POST',
      url: `/admin/catalog/history/${change.id}/revert`,
      headers: bearer(cat.at),
    });
    expect(rev.statusCode).toBeLessThan(300);
    const after = await fx.prisma.track.findUniqueOrThrow({ where: { id: t1.id } });
    expect(after.title).toBe('Birinchi');
    expect(after.explicit).toBe(false);
    // ikkinchi marta — 409
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/catalog/history/${change.id}/revert`,
          headers: bearer(cat.at),
        })
      ).statusCode,
    ).toBe(409);
  });

  it("olib tashlash (takedown) va copyright takedown'ni oddiy PATCH bilan qaytarib bo'lmaydi", async () => {
    const artist = await fx.artist('Takedown Artist');
    const t = await fx.track(artist.id, { status: 'published' });
    const down = await http({
      method: 'PATCH',
      url: `/admin/catalog/tracks/${t.id}`,
      headers: bearer(cat.at),
      payload: { status: 'taken_down', takedownReason: 'copyright' },
    });
    expect(down.statusCode).toBe(200);
    const back = await http({
      method: 'PATCH',
      url: `/admin/catalog/tracks/${t.id}`,
      headers: bearer(cat.at),
      payload: { status: 'published' },
    });
    expect(back.statusCode).toBe(409);
    expect(back.json().code).toBe('TAKEDOWN_RESTORE_REQUIRES_APPROVAL');
  });

  it("artistlarni birlashtirish: kreditlar ko'chadi, slug yo'naltiriladi, EntityMerge yoziladi", async () => {
    const a = await fx.artist('Merge Asosiy');
    const b = await fx.artist('Merge Dublikat');
    const tb = await fx.track(b.id, { status: 'published' });
    const r = await http({
      method: 'POST',
      url: '/admin/catalog/merge',
      headers: bearer(cat.at),
      payload: { entityType: 'artist', targetId: a.id, sourceIds: [b.id] },
    });
    expect(r.statusCode).toBeLessThan(300);
    expect(await fx.prisma.trackArtist.count({ where: { trackId: tb.id, artistId: a.id } })).toBe(
      1,
    );
    expect(
      (await fx.prisma.artist.findUniqueOrThrow({ where: { id: b.id } })).deletedAt,
    ).not.toBeNull();
    expect(await fx.prisma.entityMerge.count({ where: { targetId: a.id } })).toBe(1);
    // o'zini o'ziga — 400
    expect(
      (
        await http({
          method: 'POST',
          url: '/admin/catalog/merge',
          headers: bearer(cat.at),
          payload: { entityType: 'artist', targetId: a.id, sourceIds: [a.id] },
        })
      ).statusCode,
    ).toBe(400);
    // catalog.merge ruxsatisiz — 403
    expect(
      (
        await http({
          method: 'POST',
          url: '/admin/catalog/merge',
          headers: bearer(reader.at),
          payload: { entityType: 'artist', targetId: a.id, sourceIds: [b.id] },
        })
      ).statusCode,
    ).toBe(403);
  });

  it('CSV import: dry run hisobot, keyin qoralama treklar', async () => {
    await fx.artist('Import Artist');
    const csv =
      "title,artist,isrc,explicit\nYangi qo'shiq,Import Artist,UZA012600099,false\nXato,Yo'q Artist,BAD,maybe\n";
    const dry = await http({
      method: 'POST',
      url: '/admin/catalog/import',
      headers: bearer(cat.at),
      payload: { csv, dryRun: true },
    });
    expect(dry.statusCode).toBeLessThan(300);
    const rep = dry.json();
    expect(rep.dryRun).toBe(true);
    expect(rep.totalRows).toBe(2);
    expect(rep.validRows).toBe(1);
    expect(rep.failedRows).toBe(1);
    expect(rep.createdTracks).toBe(0);
    expect(rep.rows[1].errors.length).toBeGreaterThan(0);
    const real = await http({
      method: 'POST',
      url: '/admin/catalog/import',
      headers: bearer(cat.at),
      payload: { csv, dryRun: false },
    });
    expect(real.json().createdTracks).toBe(1);
    expect(await fx.prisma.track.count({ where: { isrc: 'UZA012600099', status: 'draft' } })).toBe(
      1,
    );
    const job = await http({
      method: 'GET',
      url: `/admin/catalog/import/${real.json().jobId}`,
      headers: bearer(cat.at),
    });
    expect(job.statusCode).toBe(200);
    expect(
      (
        await http({
          method: 'POST',
          url: '/admin/catalog/import',
          headers: bearer(reader.at),
          payload: { csv },
        })
      ).statusCode,
    ).toBe(403);
  });

  it('video: YouTube havolasi tekshiriladi', async () => {
    const artist = await fx.artist('Video Artist');
    const bad = await http({
      method: 'POST',
      url: '/admin/catalog/videos',
      headers: bearer(cat.at),
      payload: {
        title: 'Klip',
        artistId: artist.id,
        youtubeUrl: 'https://evil.example/watch?v=dQw4w9WgXcQ',
      },
    });
    expect(bad.statusCode).toBe(400);
    const ok = await http({
      method: 'POST',
      url: '/admin/catalog/videos',
      headers: bearer(cat.at),
      payload: { title: 'Klip', artistId: artist.id, youtubeUrl: 'https://youtu.be/dQw4w9WgXcQ' },
    });
    expect(ok.statusCode).toBeLessThan(300);
    const list = await http({
      method: 'GET',
      url: '/admin/catalog/videos',
      headers: bearer(reader.at),
    });
    expect(list.json().some((v: { title: string }) => v.title === 'Klip')).toBe(true);
  });

  it("bosh sahifa: bo'lim yaratish, til bo'yicha tartib e'lon qilish", async () => {
    expect(
      (
        await http({
          method: 'GET',
          url: '/admin/editorial/home-sections',
          headers: bearer(cat.at),
        })
      ).statusCode,
    ).toBe(403);
    const mk = (type: string, t: string) =>
      http({
        method: 'POST',
        url: '/admin/editorial/home-sections',
        headers: bearer(editor.at),
        payload: { type, title: { 'uz-Latn': t }, locales: ['uz-Latn', 'ru'] },
      });
    const s1 = (await mk('trending', 'Trendda')).json();
    const s2 = (await mk('new_releases', 'Yangi')).json();
    expect(s1.id).toBeTruthy();
    const badWin = await http({
      method: 'PATCH',
      url: `/admin/editorial/home-sections/${s1.id}`,
      headers: bearer(editor.at),
      payload: { startsAt: '2027-01-02T00:00:00.000Z', endsAt: '2027-01-01T00:00:00.000Z' },
    });
    expect(badWin.statusCode).toBe(400);
    const pub = await http({
      method: 'POST',
      url: '/admin/editorial/home/publish',
      headers: bearer(editor.at),
      payload: { locale: 'ru', order: [s2.id, s1.id] },
    });
    expect(pub.statusCode).toBe(200);
    expect(pub.json().map((s: { id: string }) => s.id)).toEqual([s2.id, s1.id]);
    const unknown = await http({
      method: 'POST',
      url: '/admin/editorial/home/publish',
      headers: bearer(editor.at),
      payload: { locale: 'ru', order: ['00000000-0000-4000-8000-000000000000'] },
    });
    expect(unknown.statusCode).toBe(400);
  });

  it('banner, premyera va muharrir pleylisti', async () => {
    const artist = await fx.artist('Editorial Artist');
    const t = await fx.track(artist.id, { status: 'published' });
    const draft = await fx.track(artist.id, { status: 'draft' });
    const b = await http({
      method: 'POST',
      url: '/admin/editorial/banners',
      headers: bearer(editor.at),
      payload: {
        title: { 'uz-Latn': 'Yangi hit', en: 'New hit' },
        targetUrl: `zornavo://track/${t.id}`,
        startsAt: new Date().toISOString(),
        locales: ['uz-Latn'],
      },
    });
    expect(b.statusCode).toBeLessThan(300);
    expect(b.json().locales).toEqual(['uz-Latn']);
    const js = await http({
      method: 'POST',
      url: '/admin/editorial/banners',
      headers: bearer(editor.at),
      payload: {
        title: { 'uz-Latn': 'x' },
        targetUrl: 'javascript:alert(1)',
        startsAt: new Date().toISOString(),
        locales: ['uz-Latn'],
      },
    });
    expect(js.statusCode).toBe(400);

    const p = await http({
      method: 'POST',
      url: '/admin/editorial/premieres',
      headers: bearer(editor.at),
      payload: {
        kind: 'premiere',
        targetType: 'track',
        targetId: t.id,
        startsAt: new Date(Date.now() + 86_400_000).toISOString(),
        endsAt: new Date(Date.now() + 2 * 86_400_000).toISOString(),
      },
    });
    expect(p.statusCode).toBeLessThan(300);
    expect(p.json().status).toBe('scheduled');

    const notLive = await http({
      method: 'POST',
      url: '/admin/editorial/playlists',
      headers: bearer(editor.at),
      payload: { name: 'Haftalik', trackIds: [draft.id] },
    });
    expect(notLive.statusCode).toBe(400);
    expect(notLive.json().code).toBe('TRACK_NOT_AVAILABLE');
    const pl = await http({
      method: 'POST',
      url: '/admin/editorial/playlists',
      headers: bearer(editor.at),
      payload: { name: 'Haftalik', trackIds: [t.id], status: 'published' },
    });
    expect(pl.statusCode).toBeLessThan(300);
    expect(pl.json().trackIds).toEqual([t.id]);
    const row = await fx.prisma.playlist.findUniqueOrThrow({ where: { id: pl.json().id } });
    expect(row.kind).toBe('editorial');
    expect(row.ownerUserId).toBeNull();
    const patched = await http({
      method: 'PATCH',
      url: `/admin/editorial/playlists/${row.id}`,
      headers: bearer(editor.at),
      payload: { trackIds: [] },
    });
    expect(patched.json().trackIds).toEqual([]);
  });

  it('statik sahifalar HTML qabul qilmaydi; tarjimalar', async () => {
    const xss = await http({
      method: 'POST',
      url: '/admin/editorial/pages',
      headers: bearer(editor.at),
      payload: {
        slug: 'shartlar',
        title: { 'uz-Latn': 'Shartlar' },
        body: { 'uz-Latn': '<script>alert(1)</script>' },
      },
    });
    expect(xss.statusCode).toBe(400);
    expect(xss.json().code).toBe('HTML_NOT_ALLOWED');
    const ok = await http({
      method: 'POST',
      url: '/admin/editorial/pages',
      headers: bearer(editor.at),
      payload: {
        slug: 'shartlar',
        title: { 'uz-Latn': 'Shartlar', ru: 'Условия' },
        body: { 'uz-Latn': '# Shartlar\n\n1 < 2 matn' },
        status: 'published',
      },
    });
    expect(ok.statusCode).toBeLessThan(300);
    expect(ok.json().title.ru).toBe('Условия');
    const again = await http({
      method: 'POST',
      url: '/admin/editorial/pages',
      headers: bearer(editor.at),
      payload: { slug: 'shartlar', title: { 'uz-Latn': 'X' }, body: {} },
    });
    expect(again.statusCode).toBe(409);
    const tr = await http({
      method: 'PATCH',
      url: '/admin/editorial/translations/home.title',
      headers: bearer(editor.at),
      payload: { ru: 'Главная', en: 'Home' },
    });
    expect(tr.statusCode).toBe(200);
    expect(tr.json().ru).toBe('Главная');
    const list = await http({
      method: 'GET',
      url: '/admin/editorial/translations?q=home',
      headers: bearer(editor.at),
    });
    expect(list.json().find((r: { key: string }) => r.key === 'home.title').en).toBe('Home');
    expect(
      (
        await http({
          method: 'PATCH',
          url: '/admin/editorial/translations/bad key!',
          headers: bearer(editor.at),
          payload: { ru: 'x' },
        })
      ).statusCode,
    ).toBe(400);
  });
});
