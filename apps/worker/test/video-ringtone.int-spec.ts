/**
 * Video va ringtonlar: haqiqiy PostgreSQL + Redis + ffmpeg, S3 — in-process mock (pipeline.int-spec bilan bir xil).
 * - `transcode-video`: yuklangan MP4 → HLS renditionlar (manbadan baland yaratilmaydi) + master playlist + kadr;
 *   natija moderatsiya elementiga (`auto_checks.processing`).
 * - `generate-ringtone`: trekdan / alohida yuklangan audiodan 5–30 s kesma → MP3 + M4R (iPhone) + OGG.
 */
import type { INestApplicationContext } from '@nestjs/common';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pino from 'pino';
import { ensureWorkerTestDb } from './support/db';
import { S3Mock } from './support/s3-mock';

const FFMPEG = '/usr/bin/ffmpeg';
const FFPROBE = '/usr/bin/ffprobe';
const enabled =
  Boolean(process.env.TEST_DATABASE_URL && process.env.TEST_REDIS_URL) &&
  existsSync(FFMPEG) &&
  existsSync(FFPROBE);
const d = enabled ? describe : describe.skip;

/* eslint-disable @typescript-eslint/no-explicit-any */
d('video + ringtone (PG + Redis + S3 mock + ffmpeg)', () => {
  const s3 = new S3Mock();
  let app: INestApplicationContext;
  let prisma: any;
  let media: any;
  let tmp: string;
  const B = {
    uploads: 'zv-uploads',
    originals: 'zv-originals',
    media: 'zv-media',
    private: 'zv-private',
  };
  const ctx = () => ({
    job: { id: 't', name: 't', queueName: 't', attemptsMade: 0, data: {} } as any,
    log: pino({ level: 'silent' }),
    workDir: async () => mkdtemp(join(tmp, 'job-')),
  });

  beforeAll(async () => {
    await s3.start();
    tmp = await mkdtemp(join(tmpdir(), 'video-ringtone-'));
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
    media = app.get((await import('../src/media/media.processor')).MediaProcessor);
    prisma = app.get((await import('../../api/src/prisma/prisma.service')).PrismaService);
  });

  afterAll(async () => {
    await app?.close();
    await s3.stop();
    await rm(tmp, { recursive: true, force: true });
  });

  const probe = async (buf: Buffer, name: string) => {
    const f = join(tmp, name);
    await writeFile(f, buf);
    return JSON.parse(
      execFileSync(FFPROBE, [
        '-v',
        'error',
        '-show_format',
        '-show_streams',
        '-of',
        'json',
        f,
      ]).toString(),
    ) as {
      format: { format_name: string; duration: string };
      streams: { codec_type: string; codec_name: string; width?: number; height?: number }[];
    };
  };

  const artistWithOwner = async () => {
    const user = await prisma.user.create({
      data: {
        displayName: 'Artist User',
        phone: `+99891${Math.floor(1e6 + Math.random() * 8e6)}`,
        phoneVerifiedAt: new Date(),
      },
    });
    const slug = `artist-${randomUUID().slice(0, 8)}`;
    const artist = await prisma.artist.create({ data: { name: 'Video Artist', slug } });
    return { user, artist };
  };

  const upload = async (body: Buffer, data: Record<string, unknown>) => {
    const id = randomUUID();
    const key = `studio/x/${id}/file`;
    s3.put(B.uploads, key, body);
    await prisma.mediaAsset.create({
      data: {
        id,
        status: 'uploaded',
        bucket: B.uploads,
        storageKey: key,
        sizeBytes: BigInt(body.length),
        ...data,
      },
    });
    return id;
  };

  it('transcode-video: 720p manba → p360/p480/p720 HLS, master, kadr; natija moderatsiyaga', async () => {
    const mp4 = join(tmp, 'clip.mp4');
    execFileSync(FFMPEG, [
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'testsrc=size=1280x720:rate=24:duration=4',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=330:duration=4',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-shortest',
      mp4,
    ]);
    const { user, artist } = await artistWithOwner();
    const assetId = await upload(await readFile(mp4), {
      kind: 'video_original',
      usage: 'video',
      uploadedById: user.id,
    });
    const video = await prisma.video.create({
      data: {
        slug: `clip-${randomUUID().slice(0, 8)}`,
        title: 'Clip',
        source: 'upload',
        originalAssetId: assetId,
        rightsHolderType: 'artist',
        ownerArtistId: artist.id,
        status: 'in_review',
        uploadedByUserId: user.id,
      },
    });
    const item = await prisma.moderationItem.create({
      data: {
        targetType: 'video',
        targetId: video.id,
        submittedById: user.id,
        artistId: artist.id,
      },
    });

    await expect(
      media.transcodeVideo({ videoId: video.id, moderationItemId: item.id }, ctx()),
    ).resolves.toEqual({ status: 'ready' });

    const streams = await prisma.mediaAsset.findMany({
      where: { parentId: assetId, kind: 'video_stream', deletedAt: null },
      orderBy: { height: 'asc' },
    });
    expect(streams.map((s: any) => s.videoQuality)).toEqual(['p360', 'p480', 'p720']); // 1080p yaratilmaydi (manba 720p)
    for (const s of streams) {
      const pl = s3.get(B.media, s.storageKey)!.body.toString();
      expect(pl).toContain('#EXT-X-PLAYLIST-TYPE:VOD');
      const seg = pl.split('\n').find((l: string) => l.endsWith('.ts'))!;
      const segObj = s3.get(B.media, s.storageKey.replace(/index\.m3u8$/, seg))!;
      expect(segObj.body[0]).toBe(0x47); // MPEG-TS sinxron bayti (shifrlanmagan)
      const info = await probe(segObj.body, `seg-${s.videoQuality}.ts`);
      const v = info.streams.find((x) => x.codec_type === 'video')!;
      expect([v.codec_name, v.height]).toEqual(['h264', s.height]);
      expect(info.streams.some((x) => x.codec_type === 'audio' && x.codec_name === 'aac')).toBe(
        true,
      );
    }
    const orig = await prisma.mediaAsset.findUnique({ where: { id: assetId } });
    expect(orig).toMatchObject({ status: 'ready', bucket: B.originals, width: 1280, height: 720 });
    const master = s3.get(B.media, orig.metadata.hlsMaster)!.body.toString();
    expect(master.match(/#EXT-X-STREAM-INF/g)).toHaveLength(3);
    expect(master).toContain('RESOLUTION=1280x720');
    expect(master).toContain('p360/index.m3u8');

    const v = await prisma.video.findUnique({ where: { id: video.id } });
    expect(v.durationMs).toBeGreaterThan(3500);
    const thumb = await prisma.mediaAsset.findUnique({ where: { id: v.thumbnailAssetId } });
    expect(thumb).toMatchObject({ kind: 'video_thumbnail', mimeType: 'image/jpeg' });
    expect(s3.get(B.media, thumb.storageKey)?.contentType).toBe('image/jpeg');

    const mi = await prisma.moderationItem.findUnique({ where: { id: item.id } });
    expect(mi.autoChecks.processing).toMatchObject({
      source: 'upload',
      ready: 1,
      failed: [],
      renditions: ['p360', 'p480', 'p720'],
    });
    expect(mi.autoChecks.media).toMatchObject({ format: 'mp4', durationMs: expect.any(Number) });

    // Idempotent: qayta yuborishda qayta transkod qilinmaydi
    await expect(
      media.transcodeVideo({ videoId: video.id, moderationItemId: item.id }, ctx()),
    ).resolves.toEqual({ status: 'ready' });
    expect(
      await prisma.mediaAsset.count({
        where: { parentId: assetId, kind: 'video_stream', deletedAt: null },
      }),
    ).toBe(3);
  });

  it("transcode-video: soxta fayl → failed kodi moderatsiyaga; YouTube — o'tkazib yuboriladi", async () => {
    const { user, artist } = await artistWithOwner();
    const assetId = await upload(Buffer.from('not a video'.padEnd(4096, '\0')), {
      kind: 'video_original',
      usage: 'video',
      uploadedById: user.id,
    });
    const bad = await prisma.video.create({
      data: {
        slug: `bad-${randomUUID().slice(0, 8)}`,
        title: 'Bad',
        source: 'upload',
        originalAssetId: assetId,
        rightsHolderType: 'artist',
        ownerArtistId: artist.id,
      },
    });
    const item = await prisma.moderationItem.create({
      data: { targetType: 'video', targetId: bad.id, submittedById: user.id },
    });
    await expect(
      media.transcodeVideo({ videoId: bad.id, moderationItemId: item.id }, ctx()),
    ).resolves.toEqual({ status: 'failed', code: 'UNKNOWN_FILE_TYPE' });
    expect(
      (await prisma.moderationItem.findUnique({ where: { id: item.id } })).autoChecks.processing,
    ).toMatchObject({ ready: 0, failed: [{ videoId: bad.id, code: 'UNKNOWN_FILE_TYPE' }] });

    const yt = await prisma.video.create({
      data: {
        slug: `yt-${randomUUID().slice(0, 8)}`,
        title: 'YT',
        source: 'youtube',
        youtubeVideoId: 'dQw4w9WgXcQ',
        rightsHolderType: 'artist',
        ownerArtistId: artist.id,
      },
    });
    const item2 = await prisma.moderationItem.create({
      data: { targetType: 'video', targetId: yt.id, submittedById: user.id },
    });
    await expect(
      media.transcodeVideo({ videoId: yt.id, moderationItemId: item2.id }, ctx()),
    ).resolves.toEqual({ status: 'skipped', code: 'YOUTUBE' });

    await expect(
      media.transcodeVideo({ videoId: randomUUID(), moderationItemId: item2.id }, ctx()),
    ).rejects.toMatchObject({ code: 'VIDEO_NOT_FOUND' });
  });

  it("navbatdagi klip tayyor bo'lgach e'lon qilinadi; almashtirilgan fayl atomik o'tadi, xatoda eskisi qoladi, eski fayl GC'da o'chadi", async () => {
    const { OutboxDispatcher } = await import('../src/maintenance/dispatcher');
    const { RetentionService } = await import('../src/maintenance/retention');
    const mp4 = join(tmp, 'small.mp4');
    execFileSync(FFMPEG, [
      ...['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=12:duration=2'],
      ...['-c:v', 'libx264', '-pix_fmt', 'yuv420p', mp4],
    ]);
    const body = await readFile(mp4);
    const { user, artist } = await artistWithOwner();
    const file = (b = body) =>
      upload(b, { kind: 'video_original', usage: 'video', uploadedById: user.id });
    const first = await file();
    const mk = (data: Record<string, unknown>) =>
      prisma.video.create({
        data: {
          slug: `lc-${randomUUID().slice(0, 8)}`,
          title: 'Lifecycle',
          source: 'upload',
          status: 'scheduled',
          rightsHolderType: 'artist',
          ownerArtistId: artist.id,
          ...data,
        },
      });
    const get = (id: string) => prisma.video.findUnique({ where: { id } });
    const asset = (id: string) => prisma.mediaAsset.findUnique({ where: { id } });
    const video = await mk({ originalAssetId: first });
    const dispatcher = app.get(OutboxDispatcher);

    // Tayyor bo'lmaguncha dispatcher ham ochmaydi
    await dispatcher.run();
    expect((await get(video.id)).status).toBe('scheduled');
    await expect(media.processAsset({ assetId: first }, ctx())).resolves.toEqual({
      status: 'ready',
    });
    const live = await get(video.id);
    expect(live).toMatchObject({ status: 'published', publishedAt: expect.any(Date) });

    /** API `VideoReplacementService` yozadigan kutilayotgan fayl. */
    const replaceWith = async (assetId: string) => {
      await prisma.mediaAsset.update({
        where: { id: assetId },
        data: { ownerEntityType: 'video', ownerEntityId: video.id },
      });
      await prisma.video.update({
        where: { id: video.id },
        data: {
          metadata: {
            replacement: {
              assetId,
              fileName: 'n.mp4',
              requestedAt: new Date().toISOString(),
              origin: 'admin',
              approved: true,
              moderationItemId: null,
            },
          },
        },
      });
    };

    // Yaroqsiz yangi fayl: eskisi qoladi, xato yoziladi
    const bad = await file(Buffer.from('not a video'.padEnd(4096, '\0')));
    await replaceWith(bad);
    await expect(media.processAsset({ assetId: bad }, ctx())).resolves.toMatchObject({
      status: 'failed',
    });
    expect(await get(video.id)).toMatchObject({
      originalAssetId: first,
      status: 'published',
      metadata: { replacement: { assetId: null, outcome: 'failed', error: 'UNKNOWN_FILE_TYPE' } },
    });

    // Yaroqli yangi fayl: fayl va avtomatik muqova birga almashadi
    const second = await file();
    await replaceWith(second);
    await media.processAsset({ assetId: second }, ctx());
    const switched = await get(video.id);
    expect(switched).toMatchObject({ originalAssetId: second, status: 'published' });
    expect(switched.thumbnailAssetId).not.toBe(live.thumbnailAssetId);
    expect((await asset(switched.thumbnailAssetId)).parentId).toBe(second);
    const old = await asset(first);
    expect(old.status).toBe('deleted');
    expect(
      await prisma.mediaAsset.count({ where: { parentId: first, status: { not: 'deleted' } } }),
    ).toBe(0);

    // GC: bir kun ichida tegilmaydi, keyin asl fayl va HLS (master bilan) o'chadi; yangi fayl qoladi
    const retention = app.get(RetentionService);
    await retention.staleUploadsGc(false);
    expect(s3.get(old.bucket, old.storageKey)).toBeTruthy();
    await prisma.mediaAsset.updateMany({
      where: { OR: [{ id: first }, { parentId: first }] },
      data: { deletedAt: new Date(Date.now() - 2 * 86400_000) },
    });
    const gc = await retention.staleUploadsGc(false);
    expect(gc.purgedVideoFiles).toBe(1);
    expect(s3.get(old.bucket, old.storageKey)).toBeUndefined();
    expect(s3.get(B.media, old.metadata.hlsMaster)).toBeUndefined();
    expect(await asset(first)).toBeNull();
    const cur = await asset(second);
    expect(s3.get(B.media, cur.metadata.hlsMaster)).toBeTruthy();

    // Ishlov paytida almashtirilgan (deleted) fayl tirilmaydi, natijasi tozalashga beriladi
    const stale = await file();
    const storage = (media as any).storage;
    const download = storage.downloadHashed.bind(storage);
    storage.downloadHashed = async (...a: unknown[]) => {
      const r = await download(...a);
      await prisma.mediaAsset.update({
        where: { id: stale },
        data: { status: 'deleted', deletedAt: new Date() },
      });
      return r;
    };
    await media.processAsset({ assetId: stale }, ctx());
    storage.downloadHashed = download;
    expect((await asset(stale)).status).toBe('deleted');
    expect(
      await prisma.mediaAsset.count({ where: { parentId: stale, status: { not: 'deleted' } } }),
    ).toBe(0);

    // Dispatcher: premyera vaqti kelgan klip ochiladi, kelmagani — yo'q; o'tkazib yuborilgan almashtirish yakunlanadi
    const due = await mk({ originalAssetId: second, releaseAt: new Date(Date.now() - 1000) });
    const future = await mk({ originalAssetId: second, releaseAt: new Date(Date.now() + 1e7) });
    const third = await file();
    await media.processAsset({ assetId: third }, ctx());
    await replaceWith(third);
    await dispatcher.run();
    expect((await get(due.id)).status).toBe('published');
    expect((await get(future.id)).status).toBe('scheduled');
    expect((await get(video.id)).originalAssetId).toBe(third);
  });

  it('video reklama kreativi (W34): MP4 → HLS + kreativ davomiyligi; `video_ad_max_duration_sec` dan uzuni rad etiladi', async () => {
    const { SettingsService } = await import('../../api/src/settings/settings.service');
    const settings = app.get(SettingsService);
    const mp4 = join(tmp, 'ad.mp4');
    execFileSync(FFMPEG, [
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'testsrc=size=640x360:rate=24:duration=3',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:duration=3',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-shortest',
      mp4,
    ]);
    const { user } = await artistWithOwner();
    const camp = await prisma.adCampaign.create({ data: { name: 'Video ad', status: 'draft' } });
    await settings.set('video_ad_max_duration_sec', 30);
    const assetId = await upload(await readFile(mp4), {
      kind: 'video_original',
      usage: 'ad_creative',
      uploadedById: user.id,
    });
    const creative = await prisma.adCreative.create({
      data: {
        campaignId: camp.id,
        format: 'video',
        placements: ['video_preroll'],
        name: 'Pre-roll',
        assetId,
      },
    });
    await expect(media.processAsset({ assetId }, ctx())).resolves.toEqual({ status: 'ready' });
    const orig = await prisma.mediaAsset.findUnique({ where: { id: assetId } });
    expect(orig.metadata.hlsMaster).toMatch(/master\.m3u8$/);
    expect(s3.get(B.media, orig.metadata.hlsMaster)!.body.toString()).toContain(
      '#EXT-X-STREAM-INF',
    );
    expect(
      await prisma.mediaAsset.count({
        where: { parentId: assetId, kind: 'video_stream', deletedAt: null },
      }),
    ).toBeGreaterThanOrEqual(1);
    const cr = await prisma.adCreative.findUnique({ where: { id: creative.id } });
    expect(cr.durationMs).toBeGreaterThan(2500);
    expect(cr.durationMs).toBeLessThan(3600);

    await settings.set('video_ad_max_duration_sec', 5);
    const longMp4 = join(tmp, 'ad-long.mp4');
    execFileSync(FFMPEG, [
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'testsrc=size=320x240:rate=10:duration=7',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      longMp4,
    ]);
    const longId = await upload(await readFile(longMp4), {
      kind: 'video_original',
      usage: 'ad_creative',
      uploadedById: user.id,
    });
    await expect(media.processAsset({ assetId: longId }, ctx())).resolves.toMatchObject({
      status: 'failed',
      code: 'AD_VIDEO_TOO_LONG',
    });
    // Oddiy klipga reklama chegarasi ta'sir qilmaydi
    const clipId = await upload(await readFile(longMp4), {
      kind: 'video_original',
      usage: 'video',
      uploadedById: user.id,
    });
    await expect(media.processAsset({ assetId: clipId }, ctx())).resolves.toEqual({
      status: 'ready',
    });
    await settings.set('video_ad_max_duration_sec', 60);
  });

  it("generate-ringtone: yuklangan audiodan 12 s kesma → mp3 + m4r (iPhone) + ogg; qayta kesishda eski variantlar o'chadi", async () => {
    const wav = join(tmp, 'rt.wav');
    execFileSync(FFMPEG, [
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=523:duration=20:sample_rate=44100',
      '-ac',
      '2',
      '-c:a',
      'pcm_s16le',
      wav,
    ]);
    const { user, artist } = await artistWithOwner();
    const assetId = await upload(await readFile(wav), {
      kind: 'audio_original',
      usage: 'ringtone',
      uploadedById: user.id,
    });
    await expect(media.processAsset({ assetId }, ctx())).resolves.toEqual({ status: 'ready' });
    // Rington uchun yuklangan audio HLS'ga aylantirilmaydi
    expect(
      await prisma.mediaAsset.count({ where: { parentId: assetId, kind: 'audio_stream' } }),
    ).toBe(0);

    const rt = await prisma.ringtone.create({
      data: {
        title: 'Ring',
        artistId: artist.id,
        audioAssetId: assetId,
        startMs: 2000,
        durationMs: 12_000,
        createdByUserId: user.id,
      },
    });
    await expect(media.generateRingtone({ ringtoneId: rt.id }, ctx())).resolves.toEqual({
      status: 'ready',
    });
    const outs = await prisma.mediaAsset.findMany({
      where: { kind: 'audio_ringtone', deletedAt: null, ownerEntityId: rt.id },
    });
    expect(outs.map((o: any) => o.container).sort()).toEqual(['m4r', 'mp3', 'ogg']);
    const expected: Record<string, [string, string]> = {
      mp3: ['mp3', 'mp3'],
      m4r: ['mov,mp4,m4a,3gp,3g2,mj2', 'aac'],
      ogg: ['ogg', 'vorbis'],
    };
    for (const o of outs) {
      const obj = s3.get(B.media, o.storageKey)!;
      expect(obj.contentType).toBe(o.mimeType);
      const info = await probe(obj.body, `ringtone.${o.container}`);
      expect([info.format.format_name, info.streams[0].codec_name]).toEqual(expected[o.container]);
      expect(Number(info.format.duration)).toBeGreaterThan(11.5);
      expect(Number(info.format.duration)).toBeLessThan(12.6);
      expect(info.streams.filter((s) => s.codec_type === 'video')).toHaveLength(0);
    }
    // Idempotent
    await expect(media.generateRingtone({ ringtoneId: rt.id }, ctx())).resolves.toEqual({
      status: 'ready',
    });
    expect(
      await prisma.mediaAsset.count({
        where: { kind: 'audio_ringtone', deletedAt: null, ownerEntityId: rt.id },
      }),
    ).toBe(3);

    // Studio boshlanish nuqtasini o'zgartirdi: API eski variantlarni o'chiradi → yangi kesma
    await prisma.mediaAsset.updateMany({
      where: { kind: 'audio_ringtone', ownerEntityId: rt.id },
      data: { status: 'deleted', deletedAt: new Date() },
    });
    await prisma.ringtone.update({ where: { id: rt.id }, data: { startMs: 0, durationMs: 6000 } });
    await media.generateRingtone({ ringtoneId: rt.id }, ctx());
    const fresh = await prisma.mediaAsset.findMany({
      where: { kind: 'audio_ringtone', deletedAt: null, ownerEntityId: rt.id },
    });
    expect(fresh).toHaveLength(3);
    expect(fresh.every((o: any) => o.durationMs === 6000 && o.metadata.startMs === 0)).toBe(true);
  });

  it('generate-ringtone: boshlanish fayldan tashqarida — doimiy xato', async () => {
    const wav = join(tmp, 'short.wav');
    execFileSync(FFMPEG, [
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:duration=6:sample_rate=44100',
      '-ac',
      '2',
      '-c:a',
      'pcm_s16le',
      wav,
    ]);
    const { user, artist } = await artistWithOwner();
    const assetId = await upload(await readFile(wav), {
      kind: 'audio_original',
      usage: 'ringtone',
      uploadedById: user.id,
    });
    await media.processAsset({ assetId }, ctx());
    const rt = await prisma.ringtone.create({
      data: {
        title: 'Late',
        artistId: artist.id,
        audioAssetId: assetId,
        startMs: 60_000,
        durationMs: 10_000,
      },
    });
    await expect(media.generateRingtone({ ringtoneId: rt.id }, ctx())).rejects.toMatchObject({
      code: 'RINGTONE_RANGE',
    });
  });
});
