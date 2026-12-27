import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { MEDIA_PROCESSING_QUEUE } from '@zornavo/shared';
import { Queue } from 'bullmq';
import { PartnerApplicationCrypto } from '../src/partners/partner-application.crypto';
import { PrismaService } from '../src/prisma/prisma.service';
import { bearer, fakeStorage, phoneLogin, upload, type FakeStorage } from './studio-helpers';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

/** Studio: arizalar, yuklash, kontekst, profil, relizlar (qoralama → yuborish → revision → takedown). */
describe('Studio API: onboarding va relizlar', () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let prisma: PrismaService;
  let storage: FakeStorage;
  const u: Record<string, { userId: string; at: string }> = {};
  const ids: Record<string, string> = {};

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    prisma = app.get(PrismaService);
    storage = fakeStorage(app);
    await resetDb(prisma);

    u.applicant = await phoneLogin(app, http, '+998903000001');
    u.artist = await phoneLogin(app, http, '+998903000002');
    u.stranger = await phoneLogin(app, http, '+998903000003');
    u.labelOwner = await phoneLogin(app, http, '+998903000004');
    u.labelViewer = await phoneLogin(app, http, '+998903000005');

    const artist = await prisma.artist.create({
      data: { slug: 'test-artist', name: 'Test Artist' },
    });
    const other = await prisma.artist.create({ data: { slug: 'other-artist', name: 'Other' } });
    const claimable = await prisma.artist.create({
      data: { slug: 'old-page', name: 'Old Page', isClaimable: true },
    });
    Object.assign(ids, { artist: artist.id, other: other.id, claimable: claimable.id });
    await prisma.artistMember.create({
      data: { artistId: artist.id, userId: u.artist.userId, role: 'owner' },
    });
    const label = await prisma.label.create({
      data: { slug: 'lbl', name: 'Label One', status: 'active' },
    });
    const label2 = await prisma.label.create({
      data: { slug: 'lbl2', name: 'Label Two', status: 'active' },
    });
    ids.label = label.id;
    ids.label2 = label2.id;
    await prisma.labelMember.createMany({
      data: [
        { labelId: label.id, userId: u.labelOwner.userId, role: 'owner' },
        { labelId: label.id, userId: u.labelViewer.userId, role: 'viewer' },
      ],
    });
    // Artist Label One bilan faol (yuklash mumkin), Label Two bilan faol (yuklash yo'q).
    await prisma.labelArtist.create({
      data: { labelId: label.id, artistId: artist.id, canUpload: true },
    });
    await prisma.labelArtist.create({
      data: { labelId: label2.id, artistId: artist.id, canUpload: false },
    });
    const genre = await prisma.genre.create({
      data: { slug: 'pop', nameI18n: { 'uz-Latn': 'Estrada', ru: 'Эстрада', en: 'Pop' } },
    });
    ids.genre = genre.id;
  });

  after(async () => {
    await app.close();
  });

  it("kontekst: artist va leybl a'zoliklari, ruxsatlar", async () => {
    const r = await http({ method: 'GET', url: '/studio/context', headers: bearer(u.artist.at) });
    expect(r.statusCode).toBe(200);
    const ctx = r.json();
    expect(ctx.artist).toMatchObject({ id: ids.artist, name: 'Test Artist', verified: false });
    expect(ctx.artist.labels).toHaveLength(2);
    expect(
      ctx.artist.labels.find((l: { labelId: string }) => l.labelId === ids.label2).permissions
        .canUpload,
    ).toBe(false);
    expect(ctx.label).toBeNull();
    const lr = (
      await http({ method: 'GET', url: '/studio/context', headers: bearer(u.labelOwner.at) })
    ).json();
    expect(lr.label).toMatchObject({ id: ids.label, role: 'owner' });
    expect((await http({ method: 'GET', url: '/studio/context' })).statusCode).toBe(401);
  });

  it('yuklash: tur/hajm cheklovi, maxfiy bucket, multipart, boshqaning fayli', async () => {
    // Ariza hujjati — har qanday kirgan foydalanuvchi; audio — faqat hamkor.
    const bad = await http({
      method: 'POST',
      url: '/studio/uploads',
      headers: bearer(u.applicant.at),
      payload: { kind: 'audio', fileName: 'a.wav', contentType: 'audio/wav', size: 10 },
    });
    expect(bad.json().code).toBe('PARTNER_REQUIRED');
    const exe = await http({
      method: 'POST',
      url: '/studio/uploads',
      headers: bearer(u.applicant.at),
      payload: {
        kind: 'document',
        fileName: 'x.exe',
        contentType: 'application/octet-stream',
        size: 10,
      },
    });
    expect(exe.json().code).toBe('UNSUPPORTED_CONTENT_TYPE');
    const big = await http({
      method: 'POST',
      url: '/studio/uploads',
      headers: bearer(u.applicant.at),
      payload: {
        kind: 'document',
        fileName: 'x.pdf',
        contentType: 'application/pdf',
        size: 999 * 1024 * 1024,
      },
    });
    expect(big.json().code).toBe('FILE_TOO_LARGE');

    const docId = await upload(app, http, storage, u.applicant.at, 'document');
    const doc = await prisma.mediaAsset.findUniqueOrThrow({ where: { id: docId } });
    expect(doc.bucket).toBe('zornavo-private');
    expect(doc.status).toBe('uploaded');
    ids.doc = docId;

    // Katta audio — multipart; asl nusxa "originals" bucket'da; validate-upload vazifasi navbatda.
    const audioId = await upload(app, http, storage, u.artist.at, 'audio', {
      size: 20 * 1024 * 1024,
    });
    const audio = await prisma.mediaAsset.findUniqueOrThrow({ where: { id: audioId } });
    expect(audio.bucket).toBe('zornavo-originals');
    expect((audio.metadata as { partCount: number }).partCount).toBe(3);
    const q = new Queue(MEDIA_PROCESSING_QUEUE, {
      connection: { url: process.env.REDIS_URL } as never,
    });
    const job = await q.getJob(`validate-${audioId}`);
    expect(job?.data).toMatchObject({ type: 'validate-upload', assetId: audioId, kind: 'audio' });
    await q.close();

    // Multipart qismlari to'liq bo'lmasa — rad.
    const t = (
      await http({
        method: 'POST',
        url: '/studio/uploads',
        headers: bearer(u.artist.at),
        payload: {
          kind: 'audio',
          fileName: 'b.flac',
          contentType: 'audio/flac',
          size: 17 * 1024 * 1024,
        },
      })
    ).json();
    const incomplete = await http({
      method: 'POST',
      url: `/studio/uploads/${t.uploadId}/complete`,
      headers: bearer(u.artist.at),
      payload: { parts: [{ partNumber: 1, etag: 'x' }] },
    });
    expect(incomplete.json().code).toBe('UPLOAD_PARTS_INVALID');

    // IDOR: boshqaning faylini yakunlash/ko'rish/o'chirish — 404.
    expect(
      (
        await http({
          method: 'POST',
          url: `/studio/uploads/${t.uploadId}/complete`,
          headers: bearer(u.stranger.at),
          payload: {},
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await http({
          method: 'GET',
          url: `/studio/uploads/${t.uploadId}`,
          headers: bearer(u.stranger.at),
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await http({
          method: 'DELETE',
          url: `/studio/uploads/${t.uploadId}`,
          headers: bearer(u.stranger.at),
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await http({
          method: 'DELETE',
          url: `/studio/uploads/${t.uploadId}`,
          headers: bearer(u.artist.at),
        })
      ).statusCode,
    ).toBe(204);
  });

  it("artist arizasi: shifrlangan payload, hujjatlar, da'vo, takroriy ariza", async () => {
    const body = {
      stageName: 'Yangi Yulduz',
      realName: 'Ali Valiyev',
      birthDate: '1999-05-01',
      country: 'UZ',
      city: 'Toshkent',
      documentUploadIds: [ids.doc],
      socials: { instagram: 'https://instagram.com/yulduz' },
      bank: { holderName: 'Ali Valiyev', bankName: 'Kapitalbank', account: '20208000900100200300' },
      pinfl: '12345678901234',
      claimExistingArtistId: ids.claimable,
    };
    // Boshqaning hujjati bilan — rad.
    const otherDoc = await upload(app, http, storage, u.stranger.at, 'document');
    const stolen = await http({
      method: 'POST',
      url: '/studio/applications/artist',
      headers: bearer(u.applicant.at),
      payload: { ...body, documentUploadIds: [otherDoc] },
    });
    expect(stolen.json().code).toBe('UPLOAD_NOT_FOUND');
    const invalid = await http({
      method: 'POST',
      url: '/studio/applications/artist',
      headers: bearer(u.applicant.at),
      payload: { ...body, birthDate: 'yesterday' },
    });
    expect(invalid.statusCode).toBe(400);

    const r = await http({
      method: 'POST',
      url: '/studio/applications/artist',
      headers: bearer(u.applicant.at),
      payload: body,
    });
    expect(r.statusCode).toBe(201);
    const app1 = r.json();
    expect(app1).toMatchObject({
      kind: 'artist',
      status: 'submitted',
      documentCount: 1,
      summary: { stageName: 'Yangi Yulduz' },
    });
    const row = await prisma.partnerApplication.findUniqueOrThrow({ where: { id: app1.id } });
    expect(row.payloadEnc).not.toContain('Valiyev');
    expect(row.payloadEnc).not.toContain('12345678901234');
    const opened = app.get(PartnerApplicationCrypto).open(row.id, row.payloadEnc);
    expect(opened).toMatchObject({
      kind: 'artist',
      fullName: 'Ali Valiyev',
      phone: '+998903000001',
      bank: { account: '20208000900100200300' },
    });
    expect(
      await prisma.artistProfileClaim.count({
        where: { artistId: ids.claimable, userId: u.applicant.userId },
      }),
    ).toBe(1);
    expect(
      (await prisma.mediaAsset.findUniqueOrThrow({ where: { id: ids.doc } })).ownerEntityId,
    ).toBe(app1.id);

    const dup = await http({
      method: 'POST',
      url: '/studio/applications/artist',
      headers: bearer(u.applicant.at),
      payload: body,
    });
    expect(dup.json().code).toBe('APPLICATION_EXISTS');
    // Kontekstda ariza holati
    expect(
      (
        await http({ method: 'GET', url: '/studio/context', headers: bearer(u.applicant.at) })
      ).json().application,
    ).toMatchObject({ kind: 'artist', status: 'submitted' });

    // needs_changes → qayta yuborish; boshqa foydalanuvchi — 404
    await prisma.partnerApplication.update({
      where: { id: app1.id },
      data: { status: 'needs_changes', decisionNote: 'Pasport aniq emas' },
    });
    const list = (
      await http({ method: 'GET', url: '/studio/applications', headers: bearer(u.applicant.at) })
    ).json();
    expect(list[0]).toMatchObject({
      status: 'needs_changes',
      rejectionReason: 'Pasport aniq emas',
    });
    expect(
      (
        await http({
          method: 'PUT',
          url: `/studio/applications/${app1.id}`,
          headers: bearer(u.stranger.at),
          payload: body,
        })
      ).statusCode,
    ).toBe(404);
    const re = await http({
      method: 'PUT',
      url: `/studio/applications/${app1.id}`,
      headers: bearer(u.applicant.at),
      payload: { ...body, claimExistingArtistId: undefined },
    });
    expect(re.statusCode).toBe(200);
    expect(re.json().status).toBe('submitted');
  });

  it('leybl arizasi va claimable artistlar', async () => {
    const doc = await upload(app, http, storage, u.stranger.at, 'document');
    const r = await http({
      method: 'POST',
      url: '/studio/applications/label',
      headers: bearer(u.stranger.at),
      payload: {
        companyName: 'Sado Records',
        inn: '123456789',
        legalAddress: 'Toshkent, Amir Temur 1',
        contactName: 'Vali Aliyev',
        contactPhone: '+998903000003',
        contactEmail: 'info@sado.uz',
        documentUploadIds: [doc],
      },
    });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ kind: 'label', status: 'submitted' });
    const c = (
      await http({
        method: 'GET',
        url: '/studio/claimable-artists?q=old',
        headers: bearer(u.stranger.at),
      })
    ).json();
    expect(c.map((x: { id: string }) => x.id)).toEqual([ids.claimable]);
    // Artist sahifasi egasi bor — da'vo qilib bo'lmaydi
    const doc2 = await upload(app, http, storage, u.stranger.at, 'document');
    const claim = await http({
      method: 'POST',
      url: '/studio/claims',
      headers: bearer(u.stranger.at),
      payload: { artistId: ids.artist, documentUploadIds: [doc2] },
    });
    expect(claim.json().code).toBe('ARTIST_NOT_CLAIMABLE');
  });

  it("profil: tahrirlash, moderatsiya (e'lon qilingan), canEditProfile cheklovi, IDOR", async () => {
    const g = await http({
      method: 'GET',
      url: '/studio/artist/profile',
      headers: bearer(u.artist.at),
    });
    expect(g.statusCode).toBe(200);
    expect(g.json()).toMatchObject({
      id: ids.artist,
      stageName: 'Test Artist',
      editable: true,
      pendingChanges: null,
    });
    const avatar = await upload(app, http, storage, u.artist.at, 'avatar');
    const p = await http({
      method: 'PATCH',
      url: '/studio/artist/profile',
      headers: bearer(u.artist.at),
      payload: {
        bio: 'Salom',
        socials: { telegram: 'https://t.me/x' },
        stageName: 'Test Artist 2',
        avatarUploadId: avatar,
      },
    });
    expect(p.statusCode).toBe(200);
    expect(p.json()).toMatchObject({
      bio: 'Salom',
      stageName: 'Test Artist 2',
      pendingChanges: null,
    });
    expect(p.json().avatarUrl).toContain('s3.test');

    // Tasdiqlangan artist: ism o'zgarishi moderatsiyaga.
    await prisma.artist.update({ where: { id: ids.artist }, data: { verifiedAt: new Date() } });
    const p2 = (
      await http({
        method: 'PATCH',
        url: '/studio/artist/profile',
        headers: bearer(u.artist.at),
        payload: { stageName: 'Renamed', bio: 'Yangi bio' },
      })
    ).json();
    expect(p2.stageName).toBe('Test Artist 2');
    expect(p2.bio).toBe('Yangi bio');
    expect(p2.pendingChanges).toMatchObject({ stageName: 'Renamed' });

    // Begona — artist profili yo'q; aniq artistId bilan — 404
    expect(
      (
        await http({ method: 'GET', url: '/studio/artist/profile', headers: bearer(u.stranger.at) })
      ).json().code,
    ).toBe('NO_ARTIST_PROFILE');
    expect(
      (
        await http({
          method: 'PATCH',
          url: `/studio/artist/profile?artistId=${ids.artist}`,
          headers: bearer(u.stranger.at),
          payload: { bio: 'hack' },
        })
      ).statusCode,
    ).toBe(404);
    // Leybl viewer — ko'radi, tahrirlay olmaydi
    expect(
      (
        await http({
          method: 'GET',
          url: `/studio/artist/profile?artistId=${ids.artist}`,
          headers: bearer(u.labelViewer.at),
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await http({
          method: 'PATCH',
          url: `/studio/artist/profile?artistId=${ids.artist}`,
          headers: bearer(u.labelViewer.at),
          payload: { bio: 'x' },
        })
      ).statusCode,
    ).toBe(404);
    // Leybl canEditProfile=false → artist o'zi ham tahrirlay olmaydi
    await prisma.labelArtist.updateMany({
      where: { labelId: ids.label2, artistId: ids.artist },
      data: { canEditProfile: false },
    });
    expect(
      (
        await http({
          method: 'PATCH',
          url: '/studio/artist/profile',
          headers: bearer(u.artist.at),
          payload: { bio: 'x' },
        })
      ).statusCode,
    ).toBe(404);
    await prisma.labelArtist.updateMany({
      where: { labelId: ids.label2, artistId: ids.artist },
      data: { canEditProfile: true },
    });
    // Validatsiya
    expect(
      (
        await http({
          method: 'PATCH',
          url: '/studio/artist/profile',
          headers: bearer(u.artist.at),
          payload: {},
        })
      ).statusCode,
    ).toBe(400);
  });

  it("reliz: qoralama, treklar, tartib, mualliflar, matn, bo'linish, hudud, yuborish", async () => {
    // Publisher tanlovi: Label Two (canUpload=false) — rad; begona leybl — rad.
    const deny = await http({
      method: 'POST',
      url: '/studio/releases',
      headers: bearer(u.artist.at),
      payload: {
        type: 'single',
        title: 'X',
        primaryArtistId: ids.artist,
        publisherLabelId: ids.label2,
      },
    });
    expect(deny.json().code).toBe('PUBLISHER_NOT_ALLOWED');
    const strangerCreate = await http({
      method: 'POST',
      url: '/studio/releases',
      headers: bearer(u.stranger.at),
      payload: { type: 'single', title: 'X', primaryArtistId: ids.artist, publisherLabelId: null },
    });
    expect(strangerCreate.json().code).toBe('PUBLISHER_NOT_ALLOWED');

    const c = await http({
      method: 'POST',
      url: '/studio/releases',
      headers: bearer(u.artist.at),
      payload: { type: 'ep', title: 'Bahor', primaryArtistId: ids.artist, publisherLabelId: null },
    });
    expect(c.statusCode).toBe(201);
    const rel = c.json();
    expect(rel).toMatchObject({
      status: 'draft',
      publisherLabel: null,
      editable: true,
      tracks: [],
    });
    ids.release = rel.id;

    const cover = await upload(app, http, storage, u.artist.at, 'cover');
    const a1 = await upload(app, http, storage, u.artist.at, 'audio');
    const a2 = await upload(app, http, storage, u.artist.at, 'audio', {
      fileName: 'two.flac',
      contentType: 'audio/flac',
    });
    const releaseAt = new Date(Date.now() + 7 * 86400_000).toISOString();
    // Oqim teglari: kayfiyatlar ro'yxati studiyada, trekka ixtiyoriy kayfiyat/faoliyat.
    const mood = await prisma.mood.upsert({
      where: { slug: 'studio-e2e-calm' },
      create: { slug: 'studio-e2e-calm', nameI18n: { 'uz-Latn': 'Sokin' } },
      update: {},
    });
    const moodsRes = await http({
      method: 'GET',
      url: '/studio/moods',
      headers: bearer(u.artist.at),
    });
    expect(moodsRes.statusCode).toBe(200);
    expect(moodsRes.json()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: mood.id,
          names: expect.objectContaining({ 'uz-Latn': 'Sokin' }),
        }),
      ]),
    );
    const up = await http({
      method: 'PATCH',
      url: `/studio/releases/${rel.id}`,
      headers: bearer(u.artist.at),
      payload: {
        genreId: ids.genre,
        language: 'uz',
        coverUploadId: cover,
        upc: '123456789012',
        releaseAt,
        earlyAccessAt: new Date(Date.now() + 5 * 86400_000).toISOString(),
        tracks: [
          {
            title: 'Birinchi',
            audioUploadId: a1,
            explicit: true,
            isrc: 'UZ-ABC-26-00001',
            language: 'uz',
            credits: [{ role: 'composer', name: 'Ali' }],
            lyricsPlain: 'Salom dunyo',
          },
          {
            title: 'Ikkinchi',
            audioUploadId: a2,
            explicit: false,
            language: 'uz',
            credits: [{ role: 'performer', name: 'Test Artist' }],
            durationSec: 180,
            moodIds: [mood.id],
            activities: ['relax', 'sleep'],
          },
        ],
      },
    });
    expect(up.statusCode).toBe(200);
    const d = up.json();
    expect(d.tracks.map((t: { title: string }) => t.title)).toEqual(['Birinchi', 'Ikkinchi']);
    expect(d.tracks[0]).toMatchObject({
      isrc: 'UZABC2600001',
      explicit: true,
      credits: [{ role: 'composer', name: 'Ali' }],
    });
    expect(d.tracks[0].lyrics[0]).toMatchObject({ language: 'uz-Latn', plainText: 'Salom dunyo' });
    expect(d).toMatchObject({
      explicit: true,
      upc: '123456789012',
      releaseAt,
      releaseDate: releaseAt.slice(0, 10),
    });
    expect(d.tracks[1]).toMatchObject({
      moodIds: [mood.id],
      activities: expect.arrayContaining(['relax', 'sleep']),
    });
    expect(d.tracks[0]).toMatchObject({ moodIds: [], activities: [] });
    const [t1, t2] = d.tracks.map((t: { id: string }) => t.id);
    ids.t1 = t1;

    // O'tmishdagi reliz vaqti, erta kirish relizdan keyin — rad.
    expect(
      (
        await http({
          method: 'PATCH',
          url: `/studio/releases/${rel.id}`,
          headers: bearer(u.artist.at),
          payload: { releaseAt: '2020-01-01T00:00:00Z' },
        })
      ).json().code,
    ).toBe('RELEASE_DATE_IN_PAST');
    expect(
      (
        await http({
          method: 'PATCH',
          url: `/studio/releases/${rel.id}`,
          headers: bearer(u.artist.at),
          payload: { earlyAccessAt: new Date(Date.now() + 9 * 86400_000).toISOString() },
        })
      ).json().code,
    ).toBe('EARLY_ACCESS_AFTER_RELEASE');
    // Boshqaning audiosi — rad
    const foreignAudio = await upload(app, http, storage, u.labelOwner.at, 'audio');
    expect(
      (
        await http({
          method: 'POST',
          url: `/studio/releases/${rel.id}/tracks`,
          headers: bearer(u.artist.at),
          payload: { title: 'Z', audioUploadId: foreignAudio },
        })
      ).json().code,
    ).toBe('UPLOAD_NOT_FOUND');

    // Tartib
    const ord = await http({
      method: 'PUT',
      url: `/studio/releases/${rel.id}/tracks/order`,
      headers: bearer(u.artist.at),
      payload: { items: [{ trackId: t2 }, { trackId: t1 }] },
    });
    expect(ord.json().tracks.map((t: { id: string }) => t.id)).toEqual([t2, t1]);
    expect(
      (
        await http({
          method: 'PUT',
          url: `/studio/releases/${rel.id}/tracks/order`,
          headers: bearer(u.artist.at),
          payload: { items: [{ trackId: t2 }] },
        })
      ).json().code,
    ).toBe('TRACK_ORDER_MISMATCH');

    // Sinxron matn
    const lrc = '[ar:Test]\n[00:01.00]Birinchi qator\n[00:05.50]Ikkinchi qator';
    const ly = await http({
      method: 'PUT',
      url: `/studio/releases/${rel.id}/tracks/${t1}/lyrics`,
      headers: bearer(u.artist.at),
      payload: { language: 'uz-Latn', syncedLrc: lrc },
    });
    expect(ly.statusCode).toBe(200);
    const l1 = ly.json().tracks.find((t: { id: string }) => t.id === t1).lyrics[0];
    expect(l1).toMatchObject({ plainText: 'Salom dunyo', syncedLrc: lrc, lineCount: 2 });
    expect(
      (
        await http({
          method: 'PUT',
          url: `/studio/releases/${rel.id}/tracks/${t1}/lyrics`,
          headers: bearer(u.artist.at),
          payload: { language: 'ru', syncedLrc: 'no timestamps here' },
        })
      ).json().code,
    ).toBe('LRC_INVALID');

    // Bo'linish: yig'indi 10000 bo'lmasa — 400; to'g'ri — append-only (eski yopiladi)
    const badSplit = await http({
      method: 'PUT',
      url: `/studio/releases/${rel.id}/tracks/${t1}/splits`,
      headers: bearer(u.artist.at),
      payload: { splits: [{ holderType: 'artist', artistId: ids.artist, shareBps: 5000 }] },
    });
    expect(badSplit.statusCode).toBe(400);
    const s1 = await http({
      method: 'PUT',
      url: `/studio/releases/${rel.id}/tracks/${t1}/splits`,
      headers: bearer(u.artist.at),
      payload: { splits: [{ holderType: 'artist', artistId: ids.artist, shareBps: 10000 }] },
    });
    expect(s1.statusCode).toBe(200);
    const s2 = await http({
      method: 'PUT',
      url: `/studio/releases/${rel.id}/tracks/${t1}/splits`,
      headers: bearer(u.artist.at),
      payload: {
        splits: [
          { holderType: 'artist', artistId: ids.artist, shareBps: 7000 },
          { holderType: 'artist', artistId: ids.other, shareBps: 3000 },
        ],
      },
    });
    expect(
      s2
        .json()
        .tracks.find((t: { id: string }) => t.id === t1)
        .splits.map((s: { shareBps: number }) => s.shareBps)
        .sort(),
    ).toEqual([3000, 7000]);
    expect(await prisma.trackRightsSplit.count({ where: { trackId: t1 } })).toBe(3);
    expect(await prisma.trackRightsSplit.count({ where: { trackId: t1, validTo: null } })).toBe(2);

    // Hududlar
    const av = await http({
      method: 'PUT',
      url: `/studio/releases/${rel.id}/availability`,
      headers: bearer(u.artist.at),
      payload: { mode: 'include', territories: ['UZ', 'KZ', 'UZ'] },
    });
    expect(av.json().availability).toMatchObject({ mode: 'include', territories: ['UZ', 'KZ'] });
    expect(
      (
        await http({
          method: 'PUT',
          url: `/studio/releases/${rel.id}/availability`,
          headers: bearer(u.artist.at),
          payload: { mode: 'include', territories: ['uzb'] },
        })
      ).statusCode,
    ).toBe(400);

    // IDOR: begona va leybl viewer — tahrir yo'q
    expect(
      (
        await http({
          method: 'GET',
          url: `/studio/releases/${rel.id}`,
          headers: bearer(u.stranger.at),
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await http({
          method: 'PATCH',
          url: `/studio/releases/${rel.id}`,
          headers: bearer(u.stranger.at),
          payload: { title: 'hack' },
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await http({
          method: 'POST',
          url: `/studio/releases/${rel.id}/submit`,
          headers: bearer(u.stranger.at),
        })
      ).statusCode,
    ).toBe(404);
    // Mustaqil reliz — leybl a'zosiga ko'rinmaydi
    expect(
      (
        await http({
          method: 'GET',
          url: `/studio/releases/${rel.id}`,
          headers: bearer(u.labelOwner.at),
        })
      ).statusCode,
    ).toBe(404);

    // Yuborish: to'liq emas (credits yo'q) → 400; tuzatib → in_review + navbat
    const t3 = (
      await http({
        method: 'POST',
        url: `/studio/releases/${rel.id}/tracks`,
        headers: bearer(u.artist.at),
        payload: {
          title: 'Uchinchi',
          audioUploadId: await upload(app, http, storage, u.artist.at, 'audio'),
        },
      })
    ).json();
    const inc = await http({
      method: 'POST',
      url: `/studio/releases/${rel.id}/submit`,
      headers: bearer(u.artist.at),
    });
    expect(inc.json().code).toBe('RELEASE_INCOMPLETE');
    expect(inc.json().details.missing).toContain('tracks[2].credits');
    const t3id = t3.tracks[2].id;
    await http({
      method: 'PATCH',
      url: `/studio/releases/${rel.id}/tracks/${t3id}`,
      headers: bearer(u.artist.at),
      payload: { credits: [{ role: 'lyricist', name: 'Vali' }] },
    });

    const sub = await http({
      method: 'POST',
      url: `/studio/releases/${rel.id}/submit`,
      headers: bearer(u.artist.at),
    });
    expect(sub.statusCode).toBe(200);
    const sr = sub.json();
    expect(sr.release.status).toBe('in_review');
    expect(sr.release.editable).toBe(false);
    expect(sr.jobId).toMatch(/^transcode-release-/);
    const q = new Queue(MEDIA_PROCESSING_QUEUE, {
      connection: { url: process.env.REDIS_URL } as never,
    });
    const job = await q.getJob(sr.jobId);
    expect(job?.data).toMatchObject({
      type: 'transcode-release',
      albumId: rel.id,
      moderationItemId: sr.moderationItemId,
    });
    expect(job?.data.trackIds).toHaveLength(3);
    await q.close();
    // Ko'rib chiqilayotgan reliz tahrirlanmaydi
    expect(
      (
        await http({
          method: 'PATCH',
          url: `/studio/releases/${rel.id}`,
          headers: bearer(u.artist.at),
          payload: { title: 'X' },
        })
      ).json().code,
    ).toBe('RELEASE_NOT_EDITABLE');
    const list = (
      await http({ method: 'GET', url: '/studio/artist/releases', headers: bearer(u.artist.at) })
    ).json();
    expect(list.find((r: { id: string }) => r.id === rel.id)).toMatchObject({
      status: 'in_review',
      trackCount: 3,
      labelId: null,
    });
  });

  it("leybl nomidan reliz: leybl faqat o'z relizlarini ko'radi; viewer yarata olmaydi", async () => {
    const viaLabel = await http({
      method: 'POST',
      url: '/studio/releases',
      headers: bearer(u.artist.at),
      payload: {
        type: 'single',
        title: 'Label Single',
        primaryArtistId: ids.artist,
        publisherLabelId: ids.label,
      },
    });
    expect(viaLabel.statusCode).toBe(201);
    expect(viaLabel.json().publisherLabel).toMatchObject({ id: ids.label });
    const byOwner = await http({
      method: 'POST',
      url: '/studio/releases',
      headers: bearer(u.labelOwner.at),
      payload: {
        type: 'single',
        title: 'Owner Single',
        primaryArtistId: ids.artist,
        publisherLabelId: ids.label,
      },
    });
    expect(byOwner.statusCode).toBe(201);
    const byViewer = await http({
      method: 'POST',
      url: '/studio/releases',
      headers: bearer(u.labelViewer.at),
      payload: {
        type: 'single',
        title: 'V',
        primaryArtistId: ids.artist,
        publisherLabelId: ids.label,
      },
    });
    expect(byViewer.json().code).toBe('PUBLISHER_NOT_ALLOWED');
    // Leybl relizi daromadi: canUpload olgan artist trekni tahrirlay oladi, lekin bo'linishni o'ziga bura olmaydi.
    const lt = (
      await http({
        method: 'POST',
        url: `/studio/releases/${viaLabel.json().id}/tracks`,
        headers: bearer(u.artist.at),
        payload: {
          title: 'LT',
          audioUploadId: await upload(app, http, storage, u.artist.at, 'audio'),
        },
      })
    ).json();
    const ltId = lt.tracks[0].id;
    const splitUrl = `/studio/releases/${viaLabel.json().id}/tracks/${ltId}/splits`;
    const grab = await http({
      method: 'PUT',
      url: splitUrl,
      headers: bearer(u.artist.at),
      payload: { splits: [{ holderType: 'artist', artistId: ids.artist, shareBps: 10000 }] },
    });
    expect(grab.statusCode).toBe(403);
    expect(grab.json().code).toBe('SPLIT_OWNER_REQUIRED');
    expect(await prisma.trackRightsSplit.count({ where: { trackId: ltId } })).toBe(0);
    const ownerSplit = await http({
      method: 'PUT',
      url: splitUrl,
      headers: bearer(u.labelOwner.at),
      payload: {
        splits: [
          { holderType: 'label', labelId: ids.label, shareBps: 8000 },
          { holderType: 'artist', artistId: ids.artist, shareBps: 2000 },
        ],
      },
    });
    expect(ownerSplit.statusCode).toBe(200);
    const labelList = (
      await http({
        method: 'GET',
        url: '/studio/label/releases',
        headers: bearer(u.labelViewer.at),
      })
    ).json();
    expect(labelList.map((r: { title: string }) => r.title).sort()).toEqual([
      'Label Single',
      'Owner Single',
    ]);
    expect(labelList.every((r: { labelId: string }) => r.labelId === ids.label)).toBe(true);
    // Begona leybl ro'yxati — 404
    expect(
      (
        await http({
          method: 'GET',
          url: `/studio/label/releases?labelId=${ids.label2}`,
          headers: bearer(u.labelOwner.at),
        })
      ).statusCode,
    ).toBe(404);
    // Qoralamani o'chirish (viewer — yo'q, owner — ha)
    expect(
      (
        await http({
          method: 'DELETE',
          url: `/studio/releases/${byOwner.json().id}`,
          headers: bearer(u.labelViewer.at),
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await http({
          method: 'DELETE',
          url: `/studio/releases/${byOwner.json().id}`,
          headers: bearer(u.labelOwner.at),
        })
      ).statusCode,
    ).toBe(204);
  });

  it("e'lon qilingan reliz: revision, trek revision, takedown so'rovi", async () => {
    // Moderator tasdiqlagan deb belgilaymiz
    await prisma.album.update({
      where: { id: ids.release },
      data: { status: 'published', publishedAt: new Date() },
    });
    await prisma.moderationItem.updateMany({
      where: { targetType: 'album', targetId: ids.release },
      data: { status: 'approved', resolvedAt: new Date() },
    });
    await prisma.track.updateMany({
      where: { releaseTracks: { some: { albumId: ids.release } } },
      data: { status: 'published', durationMs: 180_000 },
    });
    expect(
      (
        await http({
          method: 'PATCH',
          url: `/studio/releases/${ids.release}`,
          headers: bearer(u.artist.at),
          payload: { title: 'X' },
        })
      ).json().code,
    ).toBe('RELEASE_NOT_EDITABLE');

    const r1 = await http({
      method: 'POST',
      url: `/studio/releases/${ids.release}/revisions`,
      headers: bearer(u.artist.at),
      payload: { title: 'Bahor (Deluxe)' },
    });
    expect(r1.statusCode).toBe(201);
    expect(r1.json()).toMatchObject({ entityType: 'album', revision: 1, status: 'pending_review' });
    const r2 = (
      await http({
        method: 'POST',
        url: `/studio/releases/${ids.release}/revisions`,
        headers: bearer(u.artist.at),
        payload: { description: 'Yangi' },
      })
    ).json();
    expect(r2.revision).toBe(2);
    expect(
      (await prisma.albumRevision.findUniqueOrThrow({ where: { id: r1.json().id } })).status,
    ).toBe('superseded');
    expect(
      (await prisma.moderationItem.findUniqueOrThrow({ where: { id: r1.json().moderationItemId } }))
        .status,
    ).toBe('cancelled');
    expect(
      (
        await http({
          method: 'GET',
          url: `/studio/releases/${ids.release}`,
          headers: bearer(u.artist.at),
        })
      ).json().pendingRevision,
    ).toMatchObject({ id: r2.id });

    const newAudio = await upload(app, http, storage, u.artist.at, 'audio');
    const tr = await http({
      method: 'POST',
      url: `/studio/tracks/${ids.t1}/revisions`,
      headers: bearer(u.artist.at),
      payload: { explicit: false, audioUploadId: newAudio, isrc: 'UZ-ABC-26-00002' },
    });
    expect(tr.statusCode).toBe(201);
    const trRow = await prisma.trackRevision.findUniqueOrThrow({ where: { id: tr.json().id } });
    expect(trRow.payload).toMatchObject({ explicit: false, isrc: 'UZABC2600002' });
    expect(trRow.audioAssetId).toBe(newAudio);
    expect(
      (
        await http({
          method: 'POST',
          url: `/studio/tracks/${ids.t1}/revisions`,
          headers: bearer(u.stranger.at),
          payload: { explicit: false },
        })
      ).statusCode,
    ).toBe(404);

    // E'lon qilingan trek matni — alohida moderatsiyaga
    const ly = await http({
      method: 'PUT',
      url: `/studio/releases/${ids.release}/tracks/${ids.t1}/lyrics`,
      headers: bearer(u.artist.at),
      payload: { language: 'ru', plainText: 'Привет' },
    });
    expect(ly.statusCode).toBe(200);
    expect(await prisma.moderationItem.count({ where: { targetType: 'lyrics' } })).toBe(1);

    const td = await http({
      method: 'POST',
      url: `/studio/releases/${ids.release}/takedown`,
      headers: bearer(u.artist.at),
      payload: { reason: 'rights_holder_request', note: 'Shartnoma tugadi' },
    });
    expect(td.statusCode).toBe(201);
    expect(
      (
        await http({
          method: 'POST',
          url: `/studio/releases/${ids.release}/takedown`,
          headers: bearer(u.artist.at),
          payload: { reason: 'other', note: 'yana' },
        })
      ).json().code,
    ).toBe('TAKEDOWN_ALREADY_REQUESTED');
    expect(
      (
        await http({
          method: 'GET',
          url: `/studio/releases/${ids.release}`,
          headers: bearer(u.artist.at),
        })
      ).json().takedownRequested,
    ).toBe(true);
    const revs = (
      await http({
        method: 'GET',
        url: `/studio/releases/${ids.release}/revisions`,
        headers: bearer(u.artist.at),
      })
    ).json();
    expect(revs).toHaveLength(3);
  });
});
