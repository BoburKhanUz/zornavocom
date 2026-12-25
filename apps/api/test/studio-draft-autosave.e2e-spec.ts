/**
 * I-5 (ACCEPTANCE-REPORT): studio wizard'ining avtomatik saqlash ketma-ketligi (apps/studio/src/lib/draft-sync.ts):
 * asosiy maydonlar PATCH → treklar PATCH (javobdan trek id'lari) → keyingi saqlashlar id bilan. "Davom ettirish"
 * (GET) til, muqova, audio va mualliflarni qaytaradi; treklar takrorlanmaydi.
 */
import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { PrismaService } from '../src/prisma/prisma.service';
import { bearer, fakeStorage, phoneLogin, upload, type FakeStorage } from './studio-helpers';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

describe("I-5: studio qoralamasi serverda to'liq saqlanadi", () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let prisma: PrismaService;
  let storage: FakeStorage;
  let at = '';
  const ids = { artist: '', genre: '' };

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    prisma = app.get(PrismaService);
    storage = fakeStorage(app);
    await resetDb(prisma);
    const owner = await phoneLogin(app, http, '+998907394001');
    at = owner.at;
    const artist = await prisma.artist.create({
      data: { slug: 'draft-artist', name: 'Draft Artist' },
    });
    await prisma.artistMember.create({
      data: { artistId: artist.id, userId: owner.userId, role: 'owner' },
    });
    const genre = await prisma.genre.create({
      data: { slug: 'pop-d', nameI18n: { 'uz-Latn': 'Estrada' } },
    });
    Object.assign(ids, { artist: artist.id, genre: genre.id });
  });

  after(async () => {
    await app.close();
  });

  it('avtomatik saqlash → davom ettirish: til, muqova, treklar saqlanadi; qayta saqlash takrorlamaydi', async () => {
    const c = await http({
      method: 'POST',
      url: '/studio/releases',
      headers: bearer(at),
      payload: {
        type: 'single',
        title: 'Bahor',
        primaryArtistId: ids.artist,
        publisherLabelId: null,
      },
    });
    expect(c.statusCode).toBe(201);
    const id = c.json().id as string;
    const cover = await upload(app, http, storage, at, 'cover');
    const audio = await upload(app, http, storage, at, 'audio');

    // 1) Asosiy maydonlar (draftPatchBody: chala UPC/ISRC tashlangan)
    const base = await http({
      method: 'PATCH',
      url: `/studio/releases/${id}`,
      headers: bearer(at),
      payload: {
        title: 'Bahor',
        genreId: ids.genre,
        language: 'ru',
        coverUploadId: cover,
        copyrightLine: '℗ 2026 Bahor',
      },
    });
    expect(base.statusCode).toBe(200);
    // 2) Treklar: biri audiosi bilan, ikkinchisi hali yuklanmagan (audio yo'q, mualliflar bo'sh)
    const t1 = await http({
      method: 'PATCH',
      url: `/studio/releases/${id}`,
      headers: bearer(at),
      payload: {
        tracks: [
          {
            title: 'Bahor',
            audioUploadId: audio,
            durationSec: 201,
            explicit: true,
            language: 'ru',
            credits: [{ role: 'composer', name: 'Ali' }],
            moodIds: [],
            activities: [],
          },
          {
            title: 'Kuz',
            explicit: false,
            language: 'uz',
            credits: [],
            moodIds: [],
            activities: [],
          },
        ],
      },
    });
    expect(t1.statusCode).toBe(200);
    const [a, b] = t1.json().tracks.map((t: { id: string }) => t.id);
    // 3) Keyingi saqlash — id bilan (shu audio qayta yuboriladi), ikkinchi trek nomi o'zgargan
    const t2 = await http({
      method: 'PATCH',
      url: `/studio/releases/${id}`,
      headers: bearer(at),
      payload: {
        tracks: [
          {
            id: a,
            title: 'Bahor',
            audioUploadId: audio,
            explicit: true,
            language: 'ru',
            credits: [{ role: 'composer', name: 'Ali' }],
            moodIds: [],
            activities: [],
          },
          {
            id: b,
            title: 'Kuz (demo)',
            explicit: false,
            language: 'uz',
            credits: [{ role: 'performer', name: 'Draft Artist' }],
            moodIds: [],
            activities: [],
          },
        ],
      },
    });
    expect(t2.statusCode).toBe(200);
    expect(t2.json().tracks.map((t: { id: string }) => t.id)).toEqual([a, b]);
    expect(
      await prisma.track.count({ where: { ownerArtistId: ids.artist, deletedAt: null } }),
    ).toBe(2);

    // "Davom ettirish"
    const r = (
      await http({ method: 'GET', url: `/studio/releases/${id}`, headers: bearer(at) })
    ).json();
    expect(r).toMatchObject({
      id,
      title: 'Bahor',
      genreId: ids.genre,
      language: 'ru',
      copyrightLine: '℗ 2026 Bahor',
      editable: true,
      cover: { uploadId: cover },
    });
    expect(r.tracks[0]).toMatchObject({
      id: a,
      title: 'Bahor',
      explicit: true,
      language: 'ru',
      audio: { uploadId: audio },
      credits: [{ role: 'composer', name: 'Ali' }],
    });
    expect(r.tracks[1]).toMatchObject({
      id: b,
      title: 'Kuz (demo)',
      language: 'uz',
      audio: null,
      credits: [{ role: 'performer', name: 'Draft Artist' }],
    });
  });
});
