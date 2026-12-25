/**
 * Oqim audio xususiyatlari: haqiqiy ffmpeg (dekodlash) + DSP, so'ng to'liq vazifa (PG + Redis + S3 mock):
 * process-asset → audio-features.extract navbatga → handler → track_audio_features + tracks.bpm; backfill.
 */
import type { INestApplicationContext } from '@nestjs/common';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pino from 'pino';
import { extractAudioFeatures } from '../src/media/audio-features';
import { ensureWorkerTestDb } from './support/db';
import { S3Mock } from './support/s3-mock';

const FFMPEG = '/usr/bin/ffmpeg';
const hasFfmpeg = existsSync(FFMPEG);
const withDb = hasFfmpeg && Boolean(process.env.TEST_DATABASE_URL && process.env.TEST_REDIS_URL);

let tmp: string;
const gen = (name: string, lavfi: string, sec = 30) => {
  const f = join(tmp, `${name}.wav`);
  execFileSync(FFMPEG, [
    '-v',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    `${lavfi}`,
    '-t',
    String(sec),
    '-ac',
    '2',
    '-ar',
    '44100',
    '-c:a',
    'pcm_s16le',
    f,
  ]);
  return f;
};
const click = (bpm: number) =>
  `aevalsrc='if(lt(mod(t\\,${(60 / bpm).toFixed(5)})\\,0.03)\\,0.9*sin(2*PI*1000*t)\\,0)':s=44100`;

beforeAll(async () => {
  tmp = await mkdtemp(join(tmpdir(), 'audio-features-'));
});
afterAll(async () => {
  await rm(tmp, { recursive: true, force: true });
});

(hasFfmpeg ? describe : describe.skip)('audio xususiyatlari: ffmpeg dekodlash + DSP', () => {
  it("klik treklari: tempo; sokin ton — past energiya va tempo yo'q", async () => {
    const f120 = await extractAudioFeatures(FFMPEG, gen('c120', click(120)), 30, 90, 60_000);
    expect(Math.abs(f120.tempoBpm! - 120)).toBeLessThan(3);
    const f95 = await extractAudioFeatures(FFMPEG, gen('c95', click(95)), 30, 90, 60_000);
    expect(Math.abs(f95.tempoBpm! - 95)).toBeLessThan(3);
    const quiet = await extractAudioFeatures(
      FFMPEG,
      gen('quiet', 'sine=f=220,volume=0.02'),
      30,
      90,
      60_000,
    );
    expect(quiet.tempoBpm).toBeNull();
    expect(quiet.energy).toBeLessThan(f120.energy);
    // Uzun trek: o'rtasidan bo'lak (analyzeSeconds) olinadi.
    const long = await extractAudioFeatures(FFMPEG, gen('long', click(128), 120), 120, 40, 60_000);
    expect(long.analyzedSeconds).toBe(40);
  });
});

/* eslint-disable @typescript-eslint/no-explicit-any */
(withDb ? describe : describe.skip)('audio-features vazifalari (PG + Redis + S3 mock)', () => {
  const s3 = new S3Mock();
  let app: INestApplicationContext;
  let prisma: any;
  let media: any;
  let queues: any;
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
    queues = app.get((await import('../src/common/queues')).QueueService);
    prisma = app.get((await import('../../api/src/prisma/prisma.service')).PrismaService);
    await queues
      .queue('media-processing')
      .obliterate({ force: true })
      .catch(() => undefined);
  });
  afterAll(async () => {
    await app?.close();
    await s3.stop();
  });

  it('process-asset → extract navbatda → handler: xususiyatlar + bpm; idempotent; backfill', async () => {
    const body = await readFile(gen('track', click(124), 40));
    const assetId = randomUUID();
    s3.put(B.uploads, `u/${assetId}/file`, body);
    await prisma.mediaAsset.create({
      data: {
        id: assetId,
        kind: 'audio_original',
        usage: 'track_audio',
        status: 'uploaded',
        bucket: B.uploads,
        storageKey: `u/${assetId}/file`,
        sizeBytes: BigInt(body.length),
      },
    });
    const artist = await prisma.artist.create({
      data: { slug: `af-${randomUUID().slice(0, 8)}`, name: 'AF' },
    });
    const track = await prisma.track.create({
      data: {
        slug: `af-${randomUUID().slice(0, 8)}`,
        title: 'AF',
        rightsHolderType: 'artist',
        ownerArtistId: artist.id,
        audioAssetId: assetId,
      },
    });

    expect(await media.processAsset({ assetId }, ctx())).toEqual({ status: 'ready' });
    const job = await queues
      .queue('media-processing')
      .getJob(`audio-features-${track.id}-${assetId}`);
    expect(job?.name).toBe('audio-features.extract');

    const r = await media.audioFeaturesExtract({ trackId: track.id }, ctx());
    expect(r.status).toBe('ready');
    const f = await prisma.trackAudioFeatures.findUnique({ where: { trackId: track.id } });
    expect(f.assetId).toBe(assetId);
    expect(Math.abs(f.tempoBpm - 124)).toBeLessThan(3);
    expect(f.energy).toBeGreaterThan(0);
    expect(f.loudnessLufs).toBeLessThan(0);
    expect((await prisma.track.findUnique({ where: { id: track.id } })).bpm).toBe(
      Math.round(f.tempoBpm),
    );
    expect(await media.audioFeaturesExtract({ trackId: track.id }, ctx())).toEqual({
      status: 'up_to_date',
    });

    // Backfill: xususiyati o'chirilgan trek qayta navbatga qo'yiladi.
    await prisma.trackAudioFeatures.delete({ where: { trackId: track.id } });
    await queues.queue('media-processing').obliterate({ force: true });
    const bf = await media.audioFeaturesBackfill({}, ctx());
    expect(bf.enqueued).toBeGreaterThanOrEqual(1);
    const waiting = await queues
      .queue('media-processing')
      .getJobs(['waiting', 'delayed', 'prioritized']);
    expect(
      waiting.some((j: any) => j.name === 'audio-features.extract' && j.data.trackId === track.id),
    ).toBe(true);
  });
});
