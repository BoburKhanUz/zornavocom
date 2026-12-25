import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pino from 'pino';
import { PermanentJobError } from '../common/errors';
import { PresaleProcessor } from './presale.processor';

const hasFfmpeg = (() => {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

const PRESALE = '0190f0b2-2222-7000-8000-000000000001';

function setup(over: { sourceStatus?: string; durationMs?: number; noAudio?: boolean } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'zn-presale-prev-'));
  const src = join(root, 'src.wav');
  if (hasFfmpeg)
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:duration=75',
      '-ar',
      '44100',
      '-ac',
      '2',
      src,
    ]);
  const uploads: Record<string, string> = {};
  const created: Record<string, unknown>[] = [];
  const presaleUpdates: unknown[] = [];
  const audio = over.noAudio
    ? null
    : {
        id: 'orig-1',
        status: over.sourceStatus ?? 'ready',
        deletedAt: null,
        bucket: 'orig',
        storageKey: 'orig/x.wav',
        durationMs: over.durationMs ?? 75_000,
        usage: 'track_audio',
      };
  const tx = {
    mediaEncryptionKey: { create: jest.fn(async () => ({})) },
    mediaAsset: {
      updateMany: jest.fn(async () => ({ count: 1 })),
      create: jest.fn(async (a: { data: Record<string, unknown> }) => created.push(a.data)),
    },
    presale: { update: jest.fn(async (a: unknown) => presaleUpdates.push(a)) },
  };
  const prisma = {
    presale: {
      findUnique: jest.fn(async () => ({
        id: PRESALE,
        status: 'pending_review',
        previewTrackId: null,
        previewAssetId: 'old-asset',
        album: { releaseTracks: [{ track: { id: 'track-1', previewStartMs: 60_000, audio } }] },
      })),
    },
    $transaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
  };
  const storage = {
    buckets: { media: 'media' },
    download: jest.fn(async (_b: string, _k: string, path: string) => copyFileSync(src, path)),
    uploadFile: jest.fn(async (_b: string, key: string, path: string) => {
      uploads[key] = readFileSync(path).toString('latin1');
    }),
  };
  const settings = { get: jest.fn(async () => 30) };
  const crypto = { encrypt: jest.fn(() => 'enc') };
  const config = {
    get: (k: string) =>
      ({
        FFMPEG_PATH: 'ffmpeg',
        HLS_KEY_URI_BASE: 'https://api.test/media/keys/',
        API_PUBLIC_URL: 'https://api.test',
      })[k],
  };
  const metrics = { mediaProcessed: { inc: jest.fn() } };
  const p = new PresaleProcessor(
    {} as never,
    prisma as never,
    settings as never,
    storage as never,
    crypto as never,
    config as never,
    metrics as never,
    {} as never,
  );
  const ctx = {
    job: {} as never,
    log: pino({ level: 'silent' }),
    workDir: async () => mkdtempSync(join(root, 'w-')),
  };
  return {
    p,
    ctx,
    uploads,
    created,
    presaleUpdates,
    tx,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

describe('presale preview (worker)', () => {
  (hasFfmpeg ? it : it.skip)(
    "server tomonda alohida 30 s shifrlangan HLS preview tayyorlaydi (to'liq fayl emas)",
    async () => {
      const s = setup();
      try {
        const r = await s.p.generatePreview({ presaleId: PRESALE }, s.ctx);
        expect(r.status).toBe('ready');
        const playlistKey = Object.keys(s.uploads).find((k) => k.endsWith('index.m3u8'))!;
        expect(playlistKey).toMatch(new RegExp(`^hls/p/${PRESALE}/`));
        const pl = s.uploads[playlistKey];
        expect(pl).toContain('#EXT-X-KEY:METHOD=AES-128,URI="https://api.test/media/keys/');
        const total = [...pl.matchAll(/#EXTINF:([\d.]+)/g)].reduce((a, m) => a + Number(m[1]), 0);
        expect(total).toBeGreaterThan(28);
        expect(total).toBeLessThan(31.5);
        // Yuklangan fayllar orasida mp3/wav yo'q — faqat shifrlangan TS segmentlar va playlist.
        expect(Object.keys(s.uploads).every((k) => /\.(ts|m3u8)$/.test(k))).toBe(true);
        expect(s.created[0]).toMatchObject({
          kind: 'audio_preview',
          parentId: 'orig-1',
          durationMs: 30_000,
          container: 'hls',
          ownerEntityType: 'presale',
        });
        // Eski preview o'chirildi, presale yangi asset va trekka bog'landi.
        expect(s.tx.mediaAsset.updateMany).toHaveBeenCalledWith({
          where: { id: 'old-asset', deletedAt: null },
          data: expect.objectContaining({ status: 'deleted' }),
        });
        expect(s.presaleUpdates[0]).toMatchObject({ data: { previewTrackId: 'track-1' } });
        // previewStartMs (60 s) + 30 s > 75 s — oxirgi 30 soniya olinadi.
        expect((s.created[0].metadata as { startMs: number }).startMs).toBe(45_000);
      } finally {
        s.cleanup();
      }
    },
  );

  it("manba audio tayyor bo'lmasa — qayta urinish; audio yo'q bo'lsa — doimiy xato", async () => {
    const a = setup({ sourceStatus: 'processing' });
    await expect(a.p.generatePreview({ presaleId: PRESALE }, a.ctx)).rejects.not.toBeInstanceOf(
      PermanentJobError,
    );
    a.cleanup();
    const b = setup({ noAudio: true });
    await expect(b.p.generatePreview({ presaleId: PRESALE }, b.ctx)).rejects.toBeInstanceOf(
      PermanentJobError,
    );
    b.cleanup();
  });

  it('sweep/digest/refund API PresaleJobsService ga uzatiladi', async () => {
    const jobs = {
      sweep: jest.fn(async () => ({ wentLive: 1 })),
      digest: jest.fn(async () => 3),
      refundOne: jest.fn(async () => 'refunded'),
    };
    const p = new PresaleProcessor(
      jobs as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const h = p.handlers();
    const ctx = { job: {} as never, log: pino({ level: 'silent' }), workDir: async () => '/tmp' };
    await expect(h['presale.sweep']!({} as never, ctx)).resolves.toEqual({ wentLive: 1 });
    await expect(h['presale.digest']!({} as never, ctx)).resolves.toEqual({ sent: 3 });
    await expect(
      h['presale.refund']!({ purchaseId: PRESALE, reason: 'x' } as never, ctx),
    ).resolves.toEqual({ outcome: 'refunded' });
    expect(jobs.refundOne).toHaveBeenCalledWith(PRESALE, 'x');
  });

  it("do'kon zaxirasi: voidedpurchases so'rovi PresaleStoreRefundsService ga uzatiladi (now bilan)", async () => {
    const storeRefunds = { pollGoogleVoided: jest.fn(async () => ({ checked: 2, refunded: 1 })) };
    const p = new PresaleProcessor(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      storeRefunds as never,
    );
    const ctx = { job: {} as never, log: pino({ level: 'silent' }), workDir: async () => '/tmp' };
    await expect(
      p.handlers()['presale.store-voided-poll']!({ now: '2026-12-24T10:00:00.000Z' } as never, ctx),
    ).resolves.toEqual({ checked: 2, refunded: 1 });
    expect(storeRefunds.pollGoogleVoided).toHaveBeenCalledWith(
      new Date('2026-12-24T10:00:00.000Z'),
    );
  });
});
