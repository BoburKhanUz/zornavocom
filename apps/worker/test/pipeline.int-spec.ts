/**
 * To'liq worker konteksti: haqiqiy PostgreSQL + Redis (TEST_DATABASE_URL / TEST_REDIS_URL, migratsiyalar qo'llangan),
 * S3 — in-process mock (support/s3-mock.ts), ffmpeg — haqiqiy. Vazifalar handler'lari to'g'ridan-to'g'ri chaqiriladi
 * (BullMQ iste'molchilari o'chiq), navbatga qo'yilganlar Redis'dan tekshiriladi.
 */
import type { INestApplicationContext } from '@nestjs/common';
import { createDecipheriv, createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import pino from 'pino';
import { ensureWorkerTestDb } from './support/db';
import { S3Mock } from './support/s3-mock';

const FFMPEG = '/usr/bin/ffmpeg';
const enabled =
  Boolean(process.env.TEST_DATABASE_URL && process.env.TEST_REDIS_URL) && existsSync(FFMPEG);
const d = enabled ? describe : describe.skip;

/* eslint-disable @typescript-eslint/no-explicit-any */
d('worker pipeline (PG + Redis + S3 mock + ffmpeg)', () => {
  const s3 = new S3Mock();
  let app: INestApplicationContext;
  let prisma: any;
  let tmp: string;
  let mods: Record<string, any>;
  const B = {
    uploads: 'zv-uploads',
    originals: 'zv-originals',
    media: 'zv-media',
    private: 'zv-private',
  };
  const ctx = (log = pino({ level: 'silent' })) => ({
    job: { id: 't', name: 't', queueName: 't', attemptsMade: 0, data: {} } as any,
    log,
    workDir: async () => mkdtemp(join(tmp, 'job-')),
  });

  beforeAll(async () => {
    await s3.start();
    tmp = await mkdtemp(join(tmpdir(), 'pipeline-'));
    process.env.DATABASE_URL = await ensureWorkerTestDb(process.env.TEST_DATABASE_URL!);
    Object.assign(process.env, {
      S3_ENDPOINT: s3.endpoint,
      S3_ACCESS_KEY_ID: 'test',
      S3_SECRET_ACCESS_KEY: 'test',
      S3_REGION: 'us-east-1',
      S3_FORCE_PATH_STYLE: 'true',
      S3_BUCKET_UPLOADS: B.uploads,
      S3_BUCKET_ORIGINALS: B.originals,
      S3_BUCKET_MEDIA: B.media,
      S3_BUCKET_PRIVATE_LOCAL: B.private,
      WORK_DIR: tmp,
      WORKER_DISABLE_CONSUMERS: 'true',
      API_PUBLIC_URL: 'https://api.zornavo.test',
      PUBLIC_WEB_URL: 'https://zornavo.test',
      SMTP_HOST: '',
      MEILI_URL: '',
    });
    const { NestFactory } = await import('@nestjs/core');
    const { WorkerModule } = await import('../src/worker.module');
    app = await NestFactory.createApplicationContext(WorkerModule, { logger: false });
    await app.init();
    mods = {
      media: app.get((await import('../src/media/media.processor')).MediaProcessor),
      privacy: app.get((await import('../src/privacy/privacy.processor')).PrivacyProcessor),
      dispatcher: app.get((await import('../src/maintenance/dispatcher')).OutboxDispatcher),
      stats: app.get((await import('../src/maintenance/stats')).StatsAggregator),
      retention: app.get((await import('../src/maintenance/retention')).RetentionService),
      partitions: app.get((await import('../src/maintenance/partitions')).PartitionMaintenance),
      notifications: app.get(
        (await import('../src/notifications/notifications.processor')).NotificationsProcessor,
      ),
      queues: app.get((await import('../src/common/queues')).QueueService),
      crypto: app.get(
        (await import('../../api/src/common/security/field-encryption.service'))
          .FieldEncryptionService,
      ),
    };
    prisma = app.get((await import('../../api/src/prisma/prisma.service')).PrismaService);
    for (const q of ['media-processing', 'privacy', 'notifications'])
      await mods.queues
        .queue(q)
        .obliterate({ force: true })
        .catch(() => undefined);
  });

  afterAll(async () => {
    await app?.close();
    await s3.stop();
    await rm(tmp, { recursive: true, force: true });
  });

  const newUser = async (over: Record<string, unknown> = {}) =>
    prisma.user.create({
      data: {
        displayName: 'Test User',
        phone: `+99890${Math.floor(1e6 + Math.random() * 8e6)}`,
        phoneVerifiedAt: new Date(),
        ...over,
      },
    });

  const uploadAsset = async (body: Buffer, over: Record<string, unknown> = {}) => {
    const id = randomUUID();
    const key = `u/${id}/file`;
    s3.put(B.uploads, key, body);
    await prisma.mediaAsset.create({
      data: {
        id,
        kind: 'audio_original',
        usage: 'track_audio',
        status: 'uploaded',
        bucket: B.uploads,
        storageKey: key,
        sizeBytes: BigInt(body.length),
        ...over,
      },
    });
    return { id, key };
  };

  const sineWav = (sec: number, freq = 440) => {
    const f = join(tmp, `sine-${sec}-${freq}.wav`);
    execFileSync(FFMPEG, [
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      `sine=frequency=${freq}:duration=${sec}:sample_rate=44100`,
      '-ac',
      '2',
      '-c:a',
      'pcm_s16le',
      f,
    ]);
    return readFile(f);
  };

  it('audio: tekshiruv → arxiv → loudness → 3 ta shifrlangan HLS + waveform; kalit API bilan bir xil shifrlangan', async () => {
    const wav = await sineWav(8);
    const { id, key } = await uploadAsset(wav);
    const res = await mods.media.processAsset({ assetId: id }, ctx());
    expect(res).toEqual({ status: 'ready' });

    const asset = await prisma.mediaAsset.findUnique({ where: { id } });
    expect(asset.status).toBe('ready');
    expect(asset.bucket).toBe(B.originals);
    expect(asset.storageKey).toBe(`originals/${id}/file`);
    expect(asset.checksumSha256).toBe(createHash('sha256').update(wav).digest('hex'));
    expect(asset.durationMs).toBeGreaterThan(7900);
    expect(Number(asset.loudnessLufs)).toBeLessThan(0);
    expect(asset.fingerprint).toBeTruthy();
    expect((asset.waveform as number[]).length).toBe(200);
    expect(asset.metadata.autoChecks).toMatchObject({
      scan: 'skipped',
      format: 'wav',
      flags: expect.arrayContaining(['short_track']),
    });
    expect(s3.get(B.uploads, key)).toBeUndefined(); // tekshirilmagan yuklama o'chirildi
    expect(s3.get(B.originals, `originals/${id}/file`)?.body.equals(wav)).toBe(true);

    const variants = await prisma.mediaAsset.findMany({
      where: { parentId: id, deletedAt: null },
      include: { encryptionKey: true },
      orderBy: { bitrateKbps: 'asc' },
    });
    const streams = variants.filter((v: any) => v.kind === 'audio_stream');
    expect(streams.map((v: any) => [v.audioQuality, v.bitrateKbps])).toEqual([
      ['low', 64],
      ['normal', 128],
      ['high', 256],
    ]);
    expect(new Set(streams.map((v: any) => v.encryptionKeyId)).size).toBe(3); // har variantga alohida kalit
    expect(variants.find((v: any) => v.kind === 'waveform')).toBeTruthy();

    for (const v of streams) {
      const pl = s3.get(B.media, v.storageKey)!;
      expect(pl.cacheControl).toBe('public, max-age=60, stale-while-revalidate=300');
      const text = pl.body.toString();
      expect(text).toContain(`URI="https://api.zornavo.test/media/keys/${v.encryptionKeyId}"`);
      // API media.service bilan bir xil: decrypt(keyEnc, keyId) → base64 → 16 bayt
      const contentKey = Buffer.from(
        mods.crypto.decrypt(v.encryptionKey.keyEnc, v.encryptionKey.id),
        'base64',
      );
      expect(contentKey.length).toBe(16);
      const folder = v.storageKey.replace(/index\.m3u8$/, '');
      const segName = text.split('\n').find((l: string) => l.endsWith('.ts'))!;
      const seg = s3.get(B.media, folder + segName)!;
      expect(seg.cacheControl).toBe('public, max-age=31536000, immutable');
      const iv = Buffer.from(/IV=0x([0-9a-f]{32})/i.exec(text)![1], 'hex');
      const decipher = createDecipheriv('aes-128-cbc', contentKey, iv);
      const dec = Buffer.concat([decipher.update(seg.body), decipher.final()]);
      expect(dec[0]).toBe(0x47);
    }
    // Kalit fayllari S3'ga yuklanmagan
    expect(s3.keys(B.media, `hls/a/${id}/`).some((k) => k.includes('.key'))).toBe(false);

    // Idempotent: tayyor asset qayta ishlanmaydi
    await expect(mods.media.processAsset({ assetId: id }, ctx())).resolves.toEqual({
      status: 'ready',
    });

    // Dublikat: xuddi shu audio ikkinchi marta → possible_duplicate + match yozuvi
    const second = await uploadAsset(wav);
    await mods.media.processAsset({ assetId: second.id }, ctx());
    const a2 = await prisma.mediaAsset.findUnique({ where: { id: second.id } });
    expect(a2.metadata.autoChecks.flags).toContain('possible_duplicate');
    const match = await prisma.audioFingerprintMatch.findFirst({
      where: { assetId: second.id, matchedAssetId: id },
    });
    expect(Number(match.score)).toBeGreaterThan(0.85);
  });

  it('rad etish: soxta fayl turi va zararli fayl (clamd test double)', async () => {
    const fake = await uploadAsset(Buffer.from('<?php system($_GET[1]); ?>'.padEnd(2000, ' ')));
    await expect(mods.media.processAsset({ assetId: fake.id }, ctx())).resolves.toEqual({
      status: 'failed',
      code: 'UNKNOWN_FILE_TYPE',
    });
    expect((await prisma.mediaAsset.findUnique({ where: { id: fake.id } })).status).toBe('failed');
    expect(s3.get(B.uploads, fake.key)).toBeUndefined();

    const scanner = mods.media.scanner;
    mods.media.scanner = {
      scanFile: async () => ({ clean: false, signature: 'Eicar-Test-Signature' }),
    };
    try {
      const bad = await uploadAsset(await sineWav(3, 1000));
      await expect(mods.media.processAsset({ assetId: bad.id }, ctx())).resolves.toEqual({
        status: 'failed',
        code: 'MALWARE_DETECTED',
      });
      const row = await prisma.mediaAsset.findUnique({ where: { id: bad.id } });
      expect(row.errorMessage).toContain('Eicar-Test-Signature');
      expect(s3.get(B.uploads, bad.key)).toBeUndefined();
      expect(s3.keys(B.originals, `originals/${bad.id}`)).toEqual([]);
    } finally {
      mods.media.scanner = scanner;
    }
  });

  it("muqova: WebP/JPEG variantlar, ommaviy ko'rinish tozalangan variantga", async () => {
    const f = join(tmp, 'cover.png');
    execFileSync(FFMPEG, [
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'testsrc=size=1400x1400:rate=1',
      '-frames:v',
      '1',
      f,
    ]);
    const { id } = await uploadAsset(await readFile(f), { kind: 'image_original', usage: 'cover' });
    await expect(mods.media.processAsset({ assetId: id }, ctx())).resolves.toEqual({
      status: 'ready',
    });
    const vars = await prisma.mediaAsset.findMany({
      where: { parentId: id, kind: 'image_variant', deletedAt: null },
    });
    expect(vars.length).toBeGreaterThanOrEqual(4);
    expect(new Set(vars.map((v: any) => v.mimeType))).toEqual(
      new Set(['image/webp', 'image/jpeg']),
    );
    for (const v of vars) expect(s3.get(B.media, v.storageKey)).toBeTruthy();
    const orig = await prisma.mediaAsset.findUnique({ where: { id } });
    expect(orig).toMatchObject({ status: 'ready', bucket: B.media, width: 1400, height: 1400 });
    expect(orig.storageKey).toMatch(/\/display\.jpg$/);
    expect(s3.get(B.media, orig.storageKey)?.contentType).toBe('image/jpeg');
    expect(orig.metadata.source).toMatchObject({ bucket: B.originals });
  });

  it('dispatcher: yuklangan asset va kutayotgan eksport navbatga (deterministik jobId)', async () => {
    const { id } = await uploadAsset(await sineWav(2), {
      updatedAt: new Date(Date.now() - 60_000),
    });
    await prisma.$executeRawUnsafe(
      `UPDATE media_assets SET updated_at = now() - interval '1 minute' WHERE id = '${id}'`,
    );
    const user = await newUser();
    const req = await prisma.dataRequest.create({ data: { userId: user.id, type: 'export' } });
    const out = await mods.dispatcher.run();
    expect(out.assets).toBeGreaterThanOrEqual(1);
    expect(await mods.queues.queue('media-processing').getJob(`asset-${id}`)).toBeTruthy();
    expect((await mods.queues.queue('privacy').getJob(`privacy-${req.id}`))?.name).toBe('export');
    await mods.dispatcher.run(); // takror — dublikat yo'q
    expect(
      (await mods.queues.queue('media-processing').getJobs(['waiting'])).filter(
        (j: any) => j.id === `asset-${id}`,
      ),
    ).toHaveLength(1);
  });

  it('dispatcher: reliz go-live — scheduled → published, kesh teglari va qidiruv indeksi', async () => {
    const owner = await prisma.artist.create({
      data: { name: 'GoLive Artist', slug: `golive-${randomUUID().slice(0, 8)}` },
    });
    const past = new Date(Date.now() - 60_000);
    const album = await prisma.album.create({
      data: {
        title: 'GoLive Album',
        slug: `golive-album-${randomUUID().slice(0, 8)}`,
        type: 'single',
        status: 'scheduled',
        releaseAt: past,
        rightsHolderType: 'artist',
        ownerArtistId: owner.id,
      },
    });
    const future = await prisma.album.create({
      data: {
        title: 'Kelajak',
        slug: `golive-future-${randomUUID().slice(0, 8)}`,
        type: 'single',
        status: 'scheduled',
        releaseAt: new Date(Date.now() + 86400_000),
        rightsHolderType: 'artist',
        ownerArtistId: owner.id,
      },
    });
    const track = await prisma.track.create({
      data: {
        title: 'GoLive Track',
        slug: `golive-track-${randomUUID().slice(0, 8)}`,
        durationMs: 1000,
        status: 'scheduled',
        rightsHolderType: 'artist',
        ownerArtistId: owner.id,
      },
    });
    await prisma.trackArtist.create({
      data: { trackId: track.id, artistId: owner.id, role: 'primary' },
    });
    await prisma.releaseTrack.create({
      data: { albumId: album.id, trackId: track.id, position: 1 },
    });
    const { REDIS } = await import('../../api/src/redis/redis.module');
    const redis = app.get(REDIS);
    await redis.del(
      `dc:tag:album:${album.id}`,
      `dc:tag:track:${track.id}`,
      `dc:tag:artist:${owner.id}`,
    );

    // Navbatga qo'yilgan qidiruv vazifalarini yozib olamiz: parallel integratsiya suite'laridagi search worker ularni
    // darhol olib ketishi mumkin (removeOnComplete) — navbat holatini tekshirish poyga holatiga sezgir edi.
    const producer = (mods.dispatcher as any).catalog.search;
    const enqueued: any[] = [];
    const origEnqueue = producer.enqueue.bind(producer);
    producer.enqueue = async (job: any) => {
      enqueued.push(job);
      await origEnqueue(job);
    };
    const out = await mods.dispatcher.run();
    producer.enqueue = origEnqueue;
    expect(out.goLive).toBeGreaterThanOrEqual(2);
    expect((await prisma.album.findUnique({ where: { id: album.id } })).status).toBe('published');
    expect((await prisma.track.findUnique({ where: { id: track.id } })).status).toBe('published');
    expect((await prisma.album.findUnique({ where: { id: future.id } })).status).toBe('scheduled');
    for (const tag of [
      `album:${album.id}`,
      `track:${track.id}`,
      `artist:${owner.id}`,
      'home',
      'search',
    ])
      expect(await redis.get(`dc:tag:${tag}`)).toBeTruthy();
    expect(
      enqueued.some((j) => j.op === 'upsert' && j.entity === 'album' && j.ids.includes(album.id)),
    ).toBe(true);
    expect(
      enqueued.some((j) => j.op === 'upsert' && j.entity === 'track' && j.ids.includes(track.id)),
    ).toBe(true);
    expect((await mods.dispatcher.run()).goLive).toBe(0); // idempotent
  });

  it("privacy: eksport zip maxfiy bucket'da, maxfiy maydonlarsiz; o'chirish — anonimlashtirish", async () => {
    const user = await newUser({
      email: `u-${randomUUID()}@example.com`,
      emailVerifiedAt: new Date(),
      displayName: 'Exporter',
    });
    await prisma.session
      .create({
        data: {
          userId: user.id,
          refreshTokenHash: 'secret-hash-value',
          expiresAt: new Date(Date.now() + 1e9),
        },
      })
      .catch(() => undefined);
    const req = await prisma.dataRequest.create({ data: { userId: user.id, type: 'export' } });
    const pj = (r: { id: string; type: string }) => ({
      version: 1,
      requestId: r.id,
      userId: user.id,
      type: r.type,
      notBefore: new Date().toISOString(),
      requestedAt: new Date().toISOString(),
    });
    const r = await mods.privacy.dataExport(pj(req), ctx());
    expect(r.status).toBe('completed');
    const done = await prisma.dataRequest.findUnique({ where: { id: req.id } });
    expect(done).toMatchObject({ status: 'completed', resultAssetId: r.assetId });
    const obj = s3.get(B.private, `exports/${user.id}/${req.id}.zip`)!;
    expect(obj.contentType).toBe('application/zip');
    const zip = obj.body;
    expect(zip.includes('secret-hash-value')).toBe(false);
    // data.json ichida profil bor (ikkinchi lokal fayl)
    const files: Record<string, string> = {};
    for (let i = 0; i + 30 < zip.length;) {
      if (zip.readUInt32LE(i) !== 0x04034b50) break;
      const comp = zip.readUInt32LE(i + 18);
      const n = zip.readUInt16LE(i + 26);
      const e = zip.readUInt16LE(i + 28);
      const name = zip.subarray(i + 30, i + 30 + n).toString();
      const data = zip.subarray(i + 30 + n + e, i + 30 + n + e + comp);
      files[name] = (zip.readUInt16LE(i + 8) === 8 ? inflateRawSync(data) : data).toString();
      i += 30 + n + e + comp;
    }
    expect(Object.keys(files)).toEqual(
      expect.arrayContaining(['README.txt', 'data.json', 'csv/profile.csv']),
    );
    const json = JSON.parse(files['data.json']);
    expect(json.sections.profile[0]).toMatchObject({
      id: user.id,
      displayName: 'Exporter',
      email: user.email,
    });
    expect(JSON.stringify(json)).not.toMatch(/refreshTokenHash|passwordHash|tokenVersion/);
    // Ilova ichidagi xabar navbatda (havolasiz — havola faqat emailda)
    // NotificationsService.notify (API bilan bir xil yo'l): inbox qatori + `deliver` (faqat push — havola emailda alohida).
    const inbox = await prisma.notification.findMany({
      where: { userId: user.id, titleKey: 'notifications.data_export_ready' },
    });
    expect(inbox).toHaveLength(1);
    const nj = await mods.queues.queue('notifications').getJob(`notif-${inbox[0].id}`);
    expect(nj?.name).toBe('deliver');
    expect(nj?.data).toMatchObject({
      version: 1,
      titleKey: 'notifications.data_export_ready',
      channels: ['push'],
    });
    expect(JSON.stringify(nj?.data)).not.toContain('X-Amz-Signature');
    // Qayta ishga tushirish — idempotent
    await expect(mods.privacy.dataExport(pj(req), ctx())).resolves.toEqual({ status: 'completed' });

    // Birinchi urinish email'da uzildi: arxiv tayyor, xabar yo'qolmasin — qayta urinish emailni yuboradi, inbox takrorlanmaydi.
    const u2 = await newUser({
      email: `exp-${randomUUID()}@example.uz`,
      emailVerifiedAt: new Date(),
    });
    const req2 = await prisma.dataRequest.create({ data: { userId: u2.id, type: 'export' } });
    const mailer = (mods.privacy as any).mailer;
    const configured = jest.spyOn(mailer, 'isConfigured').mockReturnValue(true);
    const send = jest
      .spyOn(mailer, 'send')
      .mockRejectedValueOnce(new Error('SMTP uzildi'))
      .mockResolvedValue(undefined);
    const readyCount = () =>
      prisma.notification.count({
        where: { userId: u2.id, titleKey: 'notifications.data_export_ready' },
      });
    await expect(mods.privacy.dataExport(pj(req2), ctx())).rejects.toThrow('SMTP uzildi');
    expect(await readyCount()).toBe(1);
    await mods.privacy.dataExport(pj(req2), ctx());
    await mods.privacy.dataExport(pj(req2), ctx());
    expect(send).toHaveBeenCalledTimes(2);
    expect(await readyCount()).toBe(1);
    send.mockRestore();
    configured.mockRestore();
    expect(
      await prisma.notification.count({
        where: { userId: user.id, titleKey: 'notifications.data_export_ready' },
      }),
    ).toBe(1);

    // Foydalanuvchi vazifa ishlayotgan paytda bekor qilsa (holat tekshiruvidan keyin) — anonimlashtirilmaydi.
    const raced = await prisma.dataRequest.create({ data: { userId: user.id, type: 'delete' } });
    const origFind = prisma.user.findUnique;
    prisma.user.findUnique = async (...a: unknown[]) => {
      prisma.user.findUnique = origFind;
      await prisma.dataRequest.update({ where: { id: raced.id }, data: { status: 'cancelled' } });
      return origFind.apply(prisma.user, a);
    };
    await expect(mods.privacy.accountDeletion(pj(raced), ctx())).resolves.toEqual({
      status: 'cancelled',
    });
    prisma.user.findUnique = origFind;
    expect((await prisma.dataRequest.findUnique({ where: { id: raced.id } })).status).toBe(
      'cancelled',
    );
    expect((await prisma.user.findUnique({ where: { id: user.id } })).status).not.toBe('deleted');

    const del = await prisma.dataRequest.create({ data: { userId: user.id, type: 'delete' } });
    await expect(mods.privacy.accountDeletion(pj(del), ctx())).resolves.toEqual({
      status: 'completed',
    });
    const anon = await prisma.user.findUnique({ where: { id: user.id } });
    expect(anon).toMatchObject({ status: 'deleted', email: null, phone: null });
    expect(anon.deletedAt).toBeTruthy();
  });

  it('shartnoma PDF: imzolangan matn xeshi tekshiriladi, faqat pdf_* ustunlari yoziladi', async () => {
    const user = await newUser({ displayName: 'Imzolovchi' });
    const body = '# Shartnoma\n\nOʻzbekiston Respublikasi qonunlari asosida. Ғ Қ Ҳ Ў.';
    const sha = createHash('sha256').update(body).digest('hex');
    const tpl = await prisma.contractTemplate.create({
      data: {
        code: `test_${randomUUID().slice(0, 8)}`,
        audience: 'artist',
        titleI18n: { 'uz-Latn': 'Tarqatish shartnomasi' },
      },
    });
    const ver = await prisma.contractVersion.create({
      data: {
        templateId: tpl.id,
        version: 1,
        texts: { create: [{ locale: 'uz-Latn', body, sha256: sha }] },
      },
    });
    await prisma.contractVersion
      .update({ where: { id: ver.id }, data: { status: 'published', publishedAt: new Date() } })
      .catch(() => undefined);
    const sig = await prisma.contractSignature.create({
      data: {
        versionId: ver.id,
        signerUserId: user.id,
        method: 'checkbox',
        locale: 'uz-Latn',
        textSha256: sha,
        ip: '203.0.113.9',
        userAgent: 'jest',
      },
    });
    const r = await mods.privacy.contractPdf({ type: 'contract-pdf', signatureId: sig.id }, ctx());
    expect(r.status).toBe('created');
    const row = await prisma.contractSignature.findUnique({ where: { id: sig.id } });
    const pdf = s3.get(B.private, row.pdfStorageKey)!.body;
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(row.pdfSha256).toBe(createHash('sha256').update(pdf).digest('hex'));
    expect(row.pdfAssetId).toBeTruthy();
    await expect(
      mods.privacy.contractPdf({ type: 'contract-pdf', signatureId: sig.id }, ctx()),
    ).resolves.toMatchObject({ status: 'exists' });
  });

  it('maintenance SQL: statistika, partitsiyalar, retention, yuklamalar', async () => {
    await expect(mods.stats.aggregate('2026-01-15')).resolves.toMatchObject({ day: '2026-01-15' });
    await expect(mods.stats.aggregate('2026-01-15')).resolves.toMatchObject({ day: '2026-01-15' }); // idempotent upsert
    expect(
      await prisma.dailyPlatformStats.count({ where: { date: new Date('2026-01-15T00:00:00Z') } }),
    ).toBe(1);
    const part = await mods.partitions.ensure(12, () => mkdtemp(join(tmp, 'p-')));
    expect(part.statements).toBeGreaterThanOrEqual(1);
    const ahead = new Date();
    ahead.setUTCMonth(ahead.getUTCMonth() + 12);
    const name = `play_events_${ahead.getUTCFullYear()}_${String(ahead.getUTCMonth() + 1).padStart(2, '0')}`;
    const [{ n }] = await prisma.$queryRawUnsafe(
      `SELECT count(*)::int AS n FROM pg_class WHERE relname = $1`,
      name,
    );
    expect(n).toBe(1);

    // retention: eski OTP o'chadi, yangisi qoladi
    const old = await prisma.otpCode.create({
      data: {
        target: '+998900000001',
        purpose: 'login',
        codeHash: 'h',
        expiresAt: new Date(),
        createdAt: new Date(Date.now() - 8 * 86400_000),
      },
    });
    const fresh = await prisma.otpCode.create({
      data: { target: '+998900000002', purpose: 'login', codeHash: 'h', expiresAt: new Date() },
    });
    const dry = await mods.retention.retention(true);
    expect(dry.otp_codes).toBeGreaterThanOrEqual(1);
    expect(await prisma.otpCode.findUnique({ where: { id: old.id } })).toBeTruthy();
    const res = await mods.retention.retention(false);
    expect(res.otp_codes).toBeGreaterThanOrEqual(1);
    expect(await prisma.otpCode.findUnique({ where: { id: old.id } })).toBeNull();
    expect(await prisma.otpCode.findUnique({ where: { id: fresh.id } })).toBeTruthy();

    await expect(mods.retention.expireDownloads()).resolves.toMatchObject({
      expired: expect.any(Number),
    });
    // GC: tashlab ketilgan yuklama va yetim obyekt
    s3.put(B.uploads, 'u/orphan/file', Buffer.from('x'));
    s3.objects.get(`${B.uploads}/u/orphan/file`)!.lastModified = new Date(
      Date.now() - 72 * 3600_000,
    );
    const gc = await mods.retention.staleUploadsGc(false);
    expect(gc.orphanObjects).toBeGreaterThanOrEqual(1);
    expect(s3.get(B.uploads, 'u/orphan/file')).toBeUndefined();
  });
});
