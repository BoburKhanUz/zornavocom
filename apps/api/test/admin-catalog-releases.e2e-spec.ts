/** Admin "Qo'shiq qo'shish": artist yaratish, fayl yuklash, reliz → moderatsiya → chiqarish; xatoda qoralama qolmasligi. */
import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { AdminFixture, bearer, type Staff } from './admin-helpers';
import { fakeStorage, type FakeStorage } from './studio-helpers';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

describe('Admin reliz yuklash', () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let fx: AdminFixture;
  let storage: FakeStorage;
  let cat: Staff;
  let reader: Staff;
  let moderator: Staff;
  let genreId: string;

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    storage = fakeStorage(app);
    fx = new AdminFixture(app, http);
    await resetDb(fx.prisma);
    cat = await fx.staff('+998903000301', 'catalog.read', 'catalog.write');
    reader = await fx.staff('+998903000302', 'catalog.read');
    moderator = await fx.staff('+998903000303', 'moderation.review');
    genreId = (
      await fx.prisma.genre.create({ data: { slug: 'rel-pop', nameI18n: { 'uz-Latn': 'Pop' } } })
    ).id;
  });
  after(async () => {
    await app.close();
  });

  const post = (url: string, payload: object, at = cat.at) =>
    http({ method: 'POST', url: `/admin/catalog${url}`, headers: bearer(at), payload });

  async function upload(kind: 'audio' | 'cover', size = 2048): Promise<string> {
    const r = await post('/uploads', {
      kind,
      fileName: kind === 'audio' ? 'a.wav' : 'c.jpg',
      contentType: kind === 'audio' ? 'audio/wav' : 'image/jpeg',
      size,
    });
    expect(r.statusCode).toBe(201);
    const ticket = r.json();
    const asset = await fx.prisma.mediaAsset.findUniqueOrThrow({ where: { id: ticket.uploadId } });
    let body = {};
    if (ticket.mode === 'multipart') {
      storage.putParts(asset.bucket, asset.storageKey, size);
      body = {
        parts: ticket.parts.map((p: { partNumber: number }) => ({
          partNumber: p.partNumber,
          etag: `"e${p.partNumber}"`,
        })),
      };
    } else storage.put(asset.bucket, asset.storageKey, size);
    expect((await post(`/uploads/${ticket.uploadId}/complete`, body)).statusCode).toBe(200);
    return ticket.uploadId;
  }

  async function artist(name: string): Promise<string> {
    const r = await post('/artists', { name });
    expect(r.statusCode).toBe(201);
    return r.json().id;
  }
  const release = async (artistId: string, over: object = {}) => ({
    artistId,
    type: 'single',
    title: 'Bahor',
    genreId,
    language: 'uz',
    coverUploadId: await upload('cover'),
    releaseDate: null,
    rightsConfirmed: true,
    tracks: [{ title: 'Bahor', explicit: false, audioUploadId: await upload('audio') }],
    ...over,
  });

  it("faqat o'qish ruxsati bilan artist, fayl va reliz qo'shib bo'lmaydi", async () => {
    for (const [url, body] of [
      ['/artists', { name: 'X' }],
      ['/uploads', { kind: 'audio', fileName: 'a.wav', contentType: 'audio/wav', size: 10 }],
      ['/releases', {}],
    ] as const)
      expect((await post(url, body, reader.at)).statusCode).toBe(403);
    // Bu yo'l faqat audio va muqova uchun (shaxsiy hujjat yuklab bo'lmaydi)
    expect(
      (
        await post('/uploads', {
          kind: 'document',
          fileName: 'p.pdf',
          contentType: 'application/pdf',
          size: 10,
        })
      ).statusCode,
    ).toBe(400);
  });

  it("artist: yaratiladi, da'vo qilish mumkin, bir xil nom ikki marta ochilmaydi", async () => {
    const id = await artist('Nurafshon');
    expect(await fx.prisma.artist.findUniqueOrThrow({ where: { id } })).toMatchObject({
      status: 'active',
      isClaimable: true,
      verifiedAt: null,
    });
    const dup = await post('/artists', { name: 'nurafshon' });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().code).toBe('ARTIST_EXISTS');
  });

  it("reliz: audio va muqova bilan moderatsiyaga tushadi, tasdiqlansa e'lon qilinadi", async () => {
    const artistId = await artist('Samo');
    const big = await upload('audio', 20 * 1024 * 1024); // katta fayl — qismlab
    const r = await post(
      '/releases',
      await release(artistId, {
        title: 'Yoz',
        tracks: [
          { title: 'Yoz', audioUploadId: big },
          {
            title: 'Kuz',
            audioUploadId: await upload('audio'),
            credits: [{ role: 'composer', name: 'Bastakor' }],
          },
        ],
      }),
    );
    expect(r.statusCode).toBe(201);
    const { release: rel, moderationItemId } = r.json();
    expect(rel).toMatchObject({ status: 'in_review', title: 'Yoz', releaseAt: null });
    expect(rel.cover).not.toBeNull();
    expect(rel.tracks.map((t: { audio: unknown }) => Boolean(t.audio))).toEqual([true, true]);
    expect(
      rel.tracks[1].credits.map((c: { role: string; name: string }) => [c.role, c.name]),
    ).toEqual([
      ['performer', 'Samo'],
      ['composer', 'Bastakor'],
    ]);
    await fx.stepUp(moderator);
    const approve = async () => {
      const d = await http({
        method: 'POST',
        url: '/admin/moderation/decisions',
        headers: bearer(moderator.at),
        payload: { itemIds: [moderationItemId], decision: 'approve' },
      });
      expect(d.statusCode).toBe(200);
      return d.json().results[0];
    };
    // Audio qayta ishlanmaguncha chiqarib bo'lmaydi
    expect(await approve()).toMatchObject({ ok: false, code: 'AUDIO_NOT_READY' });
    // Worker natijasi
    await fx.prisma.mediaAsset.updateMany({
      where: {
        id: { in: rel.tracks.map((t: { audio: { uploadId: string } }) => t.audio.uploadId) },
      },
      data: { status: 'ready' },
    });
    await fx.prisma.track.updateMany({
      where: { id: { in: rel.tracks.map((t: { id: string }) => t.id) } },
      data: { durationMs: 180_000 },
    });
    expect(await approve()).toMatchObject({ ok: true, status: 'published' });
    const g = await http({
      method: 'GET',
      url: `/admin/catalog/releases/${rel.id}`,
      headers: bearer(cat.at),
    });
    expect(g.json().status).toBe('published');
  });

  it("AI: artist belgisi barcha treklariga o'tadi, oddiy artistning bitta trekini ham belgilasa bo'ladi", async () => {
    const mk = await post('/artists', { name: 'Neyro', ai: true });
    expect(mk.statusCode).toBe(201);
    const aiArtist = mk.json().id;
    expect(await fx.prisma.artist.findUniqueOrThrow({ where: { id: aiArtist } })).toMatchObject({
      isAi: true,
      isClaimable: false,
    });
    const human = await artist('Odam');
    const a = await post('/releases', await release(aiArtist, { title: 'Neyro qoʻshiq' }));
    const h = await post(
      '/releases',
      await release(human, {
        title: 'Aralash',
        tracks: [
          { title: 'Oddiy', audioUploadId: await upload('audio') },
          { title: 'Mashina', ai: true, audioUploadId: await upload('audio') },
        ],
      }),
    );
    expect([a.statusCode, h.statusCode]).toEqual([201, 201]);
    const albums = [a, h].map((r) => r.json().release.id as string);
    const tracks = { releaseTracks: { some: { albumId: { in: albums } } } };
    await fx.prisma.track.updateMany({
      where: tracks,
      data: { durationMs: 180_000, status: 'published', publishedAt: new Date(), releaseAt: null },
    });
    await fx.prisma.album.updateMany({
      where: { id: { in: albums } },
      data: { status: 'published', publishedAt: new Date(), releaseAt: null },
    });
    const rows = await fx.prisma.track.findMany({
      where: tracks,
      select: { id: true, title: true },
    });
    const seen = async () =>
      Object.fromEntries(
        await Promise.all(
          rows.map(async (t) => {
            const r = await http({ method: 'GET', url: `/tracks/${t.id}` });
            expect(r.statusCode).toBe(200);
            return [t.title, [r.json().ai, r.json().artists[0].ai]];
          }),
        ),
      );
    expect(await seen()).toEqual({
      Bahor: [true, true],
      Oddiy: [false, false],
      Mashina: [true, false],
    });
    // Katalogdan o'zgartirish: tinglovchi keshi ham darhol yangilanadi, tarixdan qaytarsa bo'ladi
    const patch = (url: string, payload: object, at = cat.at) =>
      http({ method: 'PATCH', url: `/admin/catalog${url}`, headers: bearer(at), payload });
    expect((await patch(`/artists/${human}`, { ai: true }, reader.at)).statusCode).toBe(403);
    expect((await patch(`/artists/${aiArtist}`, { ai: false })).json().ai).toBe(false);
    const machine = rows.find((t) => t.title === 'Mashina')!;
    expect((await patch(`/tracks/${machine.id}`, { ai: false })).json()).toMatchObject({
      ai: false,
      artistAi: false,
    });
    expect(await seen()).toEqual({
      Bahor: [false, false],
      Oddiy: [false, false],
      Mashina: [false, false],
    });
  });

  describe('tahrirlash sahifasi', () => {
    let albumId: string;
    const patch = (payload: object, at = cat.at, id = albumId) =>
      http({
        method: 'PATCH',
        url: `/admin/catalog/releases/${id}`,
        headers: bearer(at),
        payload,
      });
    const album = () => fx.prisma.album.findUniqueOrThrow({ where: { id: albumId } });
    const code = async (r: ReturnType<typeof patch>) => {
      const x = await r;
      return [x.statusCode, x.json().code];
    };
    const create = async (name: string, over: object = {}) =>
      (await post('/releases', await release(await artist(name), over))).json().release;

    before(async () => {
      const r = await create('Tahrir', {
        title: 'Ikki',
        tracks: [
          {
            title: 'Bir',
            explicit: false,
            audioUploadId: await upload('audio'),
            credits: [{ role: 'composer', name: 'Eski Bastakor' }],
          },
          { title: 'Ikkinchi', explicit: false, audioUploadId: await upload('audio') },
        ],
      });
      albumId = r.id;
      await fx.prisma.album.update({ where: { id: albumId }, data: { status: 'published' } });
    });

    it("ruxsatsiz va noma'lum maydon bilan o'zgarmaydi", async () => {
      expect((await patch({ title: 'X' }, reader.at)).statusCode).toBe(403);
      expect((await patch({ ownerArtistId: albumId })).statusCode).toBe(400);
      expect(
        (await patch({ title: 'X' }, cat.at, '00000000-0000-4000-8000-000000000000')).statusCode,
      ).toBe(404);
    });

    it('hamma maydon birga saqlanadi, treklar tartibi va mualliflar yangilanadi', async () => {
      const g2 = await fx.prisma.genre.create({
        data: { slug: 'rel-maqom', nameI18n: { 'uz-Latn': 'Maqom' } },
      });
      const was = (
        await http({
          method: 'GET',
          url: `/admin/catalog/releases/${albumId}`,
          headers: bearer(cat.at),
        })
      ).json();
      const [one, two] = was.tracks as { id: string }[];
      const r = await patch({
        title: 'Yangi nom',
        type: 'ep',
        genreId: g2.id,
        language: 'ru',
        releaseDate: '2020-02-03',
        copyrightLine: '℗ 2020',
        tracks: [
          { id: two!.id, title: 'Ikkinchi (Remix)', explicit: true, isrc: 'UZ-ABC-26-00077' },
          { id: one!.id, ai: true, composer: 'Eski Bastakor, Yangi Bastakor', lyricist: 'Shoir' },
        ],
      });
      expect(r.statusCode).toBe(200);
      const d = r.json();
      expect(d).toMatchObject({
        title: 'Yangi nom',
        type: 'ep',
        genreId: g2.id,
        language: 'ru',
        releaseDate: '2020-02-03',
        releaseAt: null,
        copyrightLine: '℗ 2020',
        explicit: true,
        status: 'published',
      });
      expect(d.tracks.map((x: { title: string }) => x.title)).toEqual(['Ikkinchi (Remix)', 'Bir']);
      expect(d.tracks[0]).toMatchObject({ isrc: 'UZABC2600077', explicit: true, language: 'ru' });
      expect(d.tracks[1]).toMatchObject({ ai: true, explicit: false });
      expect(
        d.tracks[1].credits.map((c: { role: string; name: string }) => `${c.role}:${c.name}`),
      ).toEqual([
        'performer:Tahrir',
        'composer:Eski Bastakor',
        'composer:Yangi Bastakor',
        'lyricist:Shoir',
      ]);
      expect(
        await fx.prisma.track.count({
          where: { releaseTracks: { some: { albumId } }, genreId: g2.id },
        }),
      ).toBe(2);
    });

    it("treklar ro'yxati mos kelmasa yoki janr yo'q bo'lsa hech narsa saqlanmaydi", async () => {
      const t = await fx.prisma.releaseTrack.findFirstOrThrow({ where: { albumId } });
      expect(await code(patch({ title: 'Yarim', tracks: [{ id: t.trackId }] }))).toEqual([
        400,
        'TRACK_ORDER_MISMATCH',
      ]);
      expect(
        await code(patch({ title: 'Yarim', genreId: '00000000-0000-4000-8000-000000000000' })),
      ).toEqual([400, 'GENRE_NOT_FOUND']);
      expect((await album()).title).toBe('Yangi nom');
    });

    it("muqova faqat tayyor bo'lgach almashadi va tarixdan qaytariladi", async () => {
      const old = await album();
      const coverUploadId = await upload('cover');
      expect(await code(patch({ title: 'Yarim', coverUploadId }))).toEqual([
        409,
        'COVER_NOT_READY',
      ]);
      expect(await album()).toMatchObject({ title: old.title, coverAssetId: old.coverAssetId });
      await fx.prisma.mediaAsset.update({
        where: { id: coverUploadId },
        data: { status: 'ready', storageKey: 'img/x/1/display.jpg' },
      });
      const ok = await patch({ title: 'Boshqa nom', coverUploadId });
      expect(ok.json()).toMatchObject({ title: 'Boshqa nom', cover: { uploadId: coverUploadId } });
      const other = await create('Boshqa');
      expect((await patch({ coverUploadId: other.cover.uploadId })).statusCode).toBe(409);
      const bad = await upload('cover');
      await fx.prisma.mediaAsset.update({ where: { id: bad }, data: { status: 'failed' } });
      expect((await patch({ coverUploadId: bad })).json().code).toBe('INVALID_COVER_ASSET');
      const change = await fx.prisma.entityChange.findFirstOrThrow({
        where: { entityId: albumId, source: 'admin' },
        orderBy: { createdAt: 'desc' },
      });
      expect((await post(`/history/${change.id}/revert`, {})).statusCode).toBeLessThan(300);
      expect(await album()).toMatchObject({ title: old.title, coverAssetId: old.coverAssetId });
    });

    it('sana: chiqqan reliz kelajakka surilmaydi, rejalashtirilgan reliz faqat kelajakka', async () => {
      expect(await code(patch({ releaseDate: '2099-01-01' }))).toEqual([
        400,
        'RELEASE_DATE_IN_FUTURE',
      ]);
      const s = await create('Keyingi', { releaseDate: '2099-01-01' });
      await fx.prisma.album.update({ where: { id: s.id }, data: { status: 'scheduled' } });
      expect(await code(patch({ releaseDate: '2020-01-01' }, cat.at, s.id))).toEqual([
        400,
        'RELEASE_DATE_IN_PAST',
      ]);
      const moved = await patch({ releaseDate: '2099-02-01' }, cat.at, s.id);
      expect(moved.json()).toMatchObject({
        status: 'scheduled',
        releaseDate: '2099-02-01',
        releaseAt: '2099-01-31T19:00:00.000Z',
      });
    });
  });

  it('duet: daromad foizi saqlanadi, almashadi va bekor qilinadi; eski ulush tarixda qoladi', async () => {
    const [a, b, stranger] = [await artist('Duet A'), await artist('Duet B'), await artist('Yot')];
    const money = await fx.staff(
      '+998903000304',
      'catalog.read',
      'catalog.write',
      'royalty.approve',
    );
    const half = [
      { artistId: a, shareBps: 5000 },
      { artistId: b, shareBps: 5000 },
    ];
    const audio = await upload('audio');
    const body = await release(a, {
      title: 'Duet',
      tracks: [{ title: 'Duet', audioUploadId: audio, featuredArtistIds: [b], artistShares: half }],
    });
    // Pul ulushi alohida ruxsat; begona artistga va 100% bo'lmagan ulush o'tmaydi — hech narsa yaratilmaydi
    const n = await fx.prisma.album.count();
    expect((await post('/releases', body)).statusCode).toBe(403);
    const withShares = (artistShares: object[]) => ({
      ...body,
      tracks: [{ ...body.tracks[0], featuredArtistIds: [b], artistShares }],
    });
    expect((await post('/releases', withShares([half[0]!]), money.at)).statusCode).toBe(400);
    const alien = await post(
      '/releases',
      withShares([half[0]!, { artistId: stranger, shareBps: 5000 }]),
      money.at,
    );
    expect(alien.json().code).toBe('SPLIT_HOLDER_NOT_FOUND');
    expect(await fx.prisma.album.count()).toBe(n);

    // Fayllarni yuklagan xodimning o'zi yuboradi
    const mine = async (kind: 'audio' | 'cover') => {
      const id = await upload(kind);
      await fx.prisma.mediaAsset.update({
        where: { id },
        data: { uploadedById: money.userId },
      });
      return id;
    };
    const ok = await post(
      '/releases',
      {
        ...body,
        coverUploadId: await mine('cover'),
        tracks: [
          {
            title: 'Duet',
            audioUploadId: await mine('audio'),
            featuredArtistIds: [b],
            artistShares: half,
          },
        ],
      },
      money.at,
    );
    expect(ok.statusCode).toBe(201);
    const id = ok.json().release.id;
    const trackId = ok.json().release.tracks[0].id;
    const open = async () =>
      (
        await fx.prisma.trackRightsSplit.findMany({
          where: { trackId, validTo: null },
          orderBy: { shareBps: 'desc' },
        })
      ).map((s) => [s.artistId, s.shareBps]);
    expect(await open()).toEqual(expect.arrayContaining(half.map((s) => [s.artistId, 5000])));
    const patch = (track: object, at = money.at) =>
      http({
        method: 'PATCH',
        url: `/admin/catalog/releases/${id}`,
        headers: bearer(at),
        payload: { tracks: [{ id: trackId, ...track }] },
      });
    const seventy = [
      { artistId: a, shareBps: 7000 },
      { artistId: b, shareBps: 3000 },
    ];
    expect((await patch({ artistShares: seventy }, cat.at)).statusCode).toBe(403);
    const r = await patch({ artistShares: seventy });
    expect(r.statusCode).toBe(200);
    expect(r.json().tracks[0].splits).toHaveLength(2);
    expect(await open()).toEqual([
      [a, 7000],
      [b, 3000],
    ]);
    const log = await fx.prisma.entityChange.findFirstOrThrow({
      where: { entityId: trackId },
      orderBy: { createdAt: 'desc' },
    });
    expect(log.diff).toEqual({
      artistShares: { from: 'Duet A 50%, Duet B 50%', to: 'Duet A 70%, Duet B 30%' },
    });
    // Ishtirokchi olinib, ulush unda qolsa — hech narsa saqlanmaydi
    expect((await patch({ featuredArtistIds: [], artistShares: seventy })).json().code).toBe(
      'SPLIT_HOLDER_NOT_FOUND',
    );
    expect((await patch({ featuredArtistIds: [], artistShares: [] })).statusCode).toBe(200);
    expect(await open()).toEqual([]);
    expect(await fx.prisma.trackRightsSplit.count({ where: { trackId } })).toBe(4);
  });

  it("sana: kelajak — rejalashtiriladi, o'tgan sana — faqat ko'rsatiladi", async () => {
    const artistId = await artist('Sana Artist');
    const future = await post(
      '/releases',
      await release(artistId, { title: 'Keyin', releaseDate: '2099-01-01' }),
    );
    expect(new Date(future.json().release.releaseAt).toISOString()).toBe(
      '2098-12-31T19:00:00.000Z',
    );
    const past = await post(
      '/releases',
      await release(artistId, { title: 'Eski', releaseDate: '2010-05-01' }),
    );
    expect(past.json().release).toMatchObject({ releaseDate: '2010-05-01', releaseAt: null });
  });

  it("xato bo'lsa qoralama qolmaydi va fayllar qayta ishlatiladi", async () => {
    const artistId = await artist('Xato Artist');
    const body = await release(artistId);
    const albums = () => fx.prisma.album.count({ where: { deletedAt: null } });
    const n = await albums();
    expect((await post('/releases', { ...body, rightsConfirmed: false })).statusCode).toBe(400);
    const bad = await post('/releases', {
      ...body,
      genreId: '00000000-0000-4000-8000-000000000000',
    });
    expect(bad.json().code).toBe('GENRE_NOT_FOUND');
    // Audio worker tekshiruvidan o'tmagan fayl: update'dan o'tib, submit'da to'xtashi mumkin
    expect(await albums()).toBe(n);
    const dup = await post('/releases', {
      ...body,
      tracks: [...body.tracks, { ...body.tracks[0], title: 'Ikkinchi' }],
    });
    expect(dup.json().code).toBe('DUPLICATE_UPLOAD');
    // submit bosqichidagi xato (single'da 3 tadan ko'p trek)
    const many = [];
    for (let i = 0; i < 4; i++) many.push({ title: `T${i}`, audioUploadId: await upload('audio') });
    const big = await post('/releases', { ...body, tracks: many });
    expect(big.json().code).toBe('RELEASE_INCOMPLETE');
    expect(await albums()).toBe(n);
    expect((await post('/releases', { ...body, type: 'ep', tracks: many })).statusCode).toBe(201);
  });
});
