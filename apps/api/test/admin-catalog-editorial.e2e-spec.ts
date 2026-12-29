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

  it('CSV import tekshiruvi: hisobot, artist/janr id, hech narsa yaratilmaydi', async () => {
    const artist = await fx.artist('Import Artist');
    const genre = await fx.prisma.genre.findFirst({ select: { id: true, slug: true } });
    const g =
      genre ??
      (await fx.prisma.genre.create({
        data: { slug: 'import-pop', nameI18n: { 'uz-Latn': 'Import pop' } },
        select: { id: true, slug: true },
      }));
    const before = await fx.prisma.track.count();
    const csv =
      'title,artist,isrc,genre,language,explicit,audio_file\n' +
      `Yangi qo'shiq,Import Artist,UZA012600099,${g.slug},uz,false,a.wav\n` +
      `Yangi artist,Yo'q Artist,,${g.slug},uz,false,b.wav\n` +
      'Xato,Import Artist,BAD,,xx,maybe,a.wav\n';
    const check = (extra: object, at = cat.at) =>
      http({
        method: 'POST',
        url: '/admin/catalog/import',
        headers: bearer(at),
        payload: { csv, ...extra },
      });
    const rep = (await check({ fileNames: ['A.wav'] })).json();
    expect(rep).toMatchObject({ dryRun: true, totalRows: 3, validRows: 1, createdTracks: 0 });
    expect(rep.rows[0]).toMatchObject({ artistId: artist.id, genreId: g.id, errors: [] });
    expect(rep.rows[1].errors).toHaveLength(2); // artist yo'q + b.wav tanlanmagan
    expect(rep.rows[2].errors).toHaveLength(5); // isrc, janr, til, explicit, audio takror
    const withNew = (await check({ allowNewArtists: true })).json();
    expect(withNew.rows[1]).toMatchObject({ errors: [], artistId: null });
    // Import endi treklarni audiosiz yaratmaydi
    expect((await check({ dryRun: false })).statusCode).toBe(400);
    expect(await fx.prisma.track.count()).toBe(before);
    const job = await http({
      method: 'GET',
      url: `/admin/catalog/import/${rep.jobId}`,
      headers: bearer(cat.at),
    });
    expect(job.statusCode).toBe(200);
    expect((await check({}, reader.at)).statusCode).toBe(403);
  });

  it('CSV import: oldin yuklangan reliz takrorlanmaydi (artist + nom + treklar bir xil)', async () => {
    const artist = await fx.artist('Davomchi');
    const genre = await fx.prisma.genre.findFirstOrThrow({ select: { slug: true } });
    const mk = async (
      title: string,
      status: 'in_review' | 'published' | 'rejected',
      tr: string[],
    ) => {
      const album = await fx.prisma.album.create({
        data: {
          slug: `imp-${title}-${status}-${Date.now()}`.toLowerCase().replace(/\s/g, '-'),
          title,
          type: 'single',
          status,
          rightsHolderType: 'artist',
          ownerArtistId: artist.id,
          artists: { create: { artistId: artist.id, role: 'primary' } },
        },
      });
      for (const [i, t] of tr.entries()) {
        const track = await fx.track(artist.id, {
          status: status === 'published' ? 'published' : 'draft',
          title: t,
          ...(title === 'Bor' && i === 0 ? { isrc: 'UZA012600777' } : {}),
        });
        await fx.prisma.releaseTrack.create({
          data: { albumId: album.id, trackId: track.id, position: i + 1 },
        });
      }
      return album.id;
    };
    const bor = await mk('Bor', 'published', ['Bir', 'Ikki']);
    await mk('Rad', 'rejected', ['Uch']);
    await mk('Boshqa', 'in_review', ['Singl']);
    const row = (t: string, a: string, f: string, isrc = '') =>
      `${t},Davomchi,${a},${isrc},${genre.slug},uz,false,${f}.wav`;
    const csv = [
      'title,artist,album,isrc,genre,language,explicit,audio_file',
      row('ikki', ' BOR ', 'a'), // tartib, harf va bo'shliq farqi — baribir o'sha reliz
      row('Bir', 'Bor', 'b', 'UZA012600777'),
      row('Uch', 'Rad', 'c'), // rad etilgan — qayta yuklash mumkin
      row('Singl', 'Boshqa', 'd'), // nomi bir xil, treklari ko'proq — boshqa reliz
      row('Yana', 'Boshqa', 'e'),
    ].join('\n');
    const rep = (
      await http({
        method: 'POST',
        url: '/admin/catalog/import',
        headers: bearer(cat.at),
        payload: { csv },
      })
    ).json();
    expect(rep).toMatchObject({ totalRows: 5, validRows: 3, failedRows: 0 });
    expect(rep.rows.map((r: { existingReleaseId: string | null }) => r.existingReleaseId)).toEqual([
      bor,
      bor,
      null,
      null,
      null,
    ]);
    expect(rep.rows[1]).toMatchObject({ status: 'skipped', errors: [] });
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

  it('video: nom, tur, sanʼatkor va YouTube havolasi tahrirlanadi', async () => {
    const [bir, ikki] = [await fx.artist('Klip Bir'), await fx.artist('Klip Ikki')];
    const v = (
      await http({
        method: 'POST',
        url: '/admin/catalog/videos',
        headers: bearer(cat.at),
        payload: { title: 'Eski', artistId: bir.id, youtubeUrl: 'https://youtu.be/dQw4w9WgXcQ' },
      })
    ).json();
    const patch = (payload: object) =>
      http({
        method: 'PATCH',
        url: `/admin/catalog/videos/${v.id}`,
        headers: bearer(cat.at),
        payload,
      });
    expect((await patch({ youtubeUrl: 'https://evil.example/x' })).statusCode).toBe(400);
    const ok = await patch({
      title: 'Yangi',
      type: 'live',
      artistId: ikki.id,
      youtubeUrl: 'https://youtu.be/aqz-KE-bpKQ',
    });
    expect(ok.statusCode).toBe(200);
    const list = await http({
      method: 'GET',
      url: '/admin/catalog/videos',
      headers: bearer(reader.at),
    });
    expect(list.json().find((x: { id: string }) => x.id === v.id)).toMatchObject({
      title: 'Yangi',
      type: 'live',
      artist: 'Klip Ikki',
      artistId: ikki.id,
      youtubeVideoId: 'aqz-KE-bpKQ',
      thumbnailUrl: 'https://i.ytimg.com/vi/aqz-KE-bpKQ/hqdefault.jpg',
    });
    expect(await fx.prisma.videoArtist.findMany({ where: { videoId: v.id } })).toMatchObject([
      { artistId: ikki.id, role: 'primary' },
    ]);
  });

  it('rington: boʻlak oʻzgarsa eski kesma bekor boʻladi, trekdan oshsa rad etiladi', async () => {
    const artist = await fx.artist('Rington Artist');
    const track = await fx.prisma.track.create({
      data: {
        title: 'Uzun',
        slug: `uzun-${Date.now()}`,
        durationMs: 60_000,
        rightsHolderType: 'artist',
        ownerArtistId: artist.id,
      },
    });
    const r = (
      await http({
        method: 'POST',
        url: '/admin/catalog/ringtones',
        headers: bearer(cat.at),
        payload: { title: 'R', trackId: track.id, startMs: 0, durationMs: 20_000 },
      })
    ).json();
    const file = await fx.prisma.mediaAsset.create({
      data: {
        kind: 'audio_ringtone',
        usage: 'ringtone',
        status: 'ready',
        bucket: 'm',
        storageKey: `ringtones/${r.id}/x.mp3`,
        mimeType: 'audio/mpeg',
        metadata: { ringtoneId: r.id, startMs: 0 },
      },
    });
    const patch = (payload: object) =>
      http({
        method: 'PATCH',
        url: `/admin/catalog/ringtones/${r.id}`,
        headers: bearer(cat.at),
        payload,
      });
    const alive = async () =>
      (await fx.prisma.mediaAsset.findUniqueOrThrow({ where: { id: file.id } })).deletedAt === null;
    expect((await patch({ title: 'R2', startMs: 0, durationMs: 20_000 })).statusCode).toBe(200);
    expect(await alive()).toBe(true);
    expect((await patch({ startMs: 50_000 })).json().code).toBe('RINGTONE_OUT_OF_RANGE');
    expect((await patch({ startMs: 30_000 })).statusCode).toBe(200);
    expect(await alive()).toBe(false);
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
    // Tahrirda ham band manzil — 409 (500 emas); qoralamaga qaytarish ishlaydi.
    const second = await http({
      method: 'POST',
      url: '/admin/editorial/pages',
      headers: bearer(editor.at),
      payload: { slug: 'yordam', title: { 'uz-Latn': 'Yordam' }, body: {} },
    });
    const patchPage = (id: string, payload: Record<string, unknown>) =>
      http({
        method: 'PATCH',
        url: `/admin/editorial/pages/${id}`,
        headers: bearer(editor.at),
        payload,
      });
    const clash = await patchPage(second.json().id, { slug: 'shartlar' });
    expect(clash.statusCode).toBe(409);
    expect(clash.json().code).toBe('SLUG_TAKEN');
    const back = await patchPage(ok.json().id, { slug: 'shartlar-2', status: 'draft' });
    expect(back.statusCode).toBe(200);
    expect(back.json()).toMatchObject({ slug: 'shartlar-2', status: 'draft' });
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
