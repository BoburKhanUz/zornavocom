import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AUDIO_QUALITY_KBPS, JOBS, type ParsedJobPayload } from '@zornavo/shared';
import { randomUUID } from 'node:crypto';
import { mkdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { FieldEncryptionService } from '../../../api/src/common/security/field-encryption.service';
import { PresaleJobsService } from '../../../api/src/presale/presale-jobs.service';
import { PresaleStoreRefundsService } from '../../../api/src/presale/presale-store-refunds.service';
import { PrismaService } from '../../../api/src/prisma/prisma.service';
import { SettingsService } from '../../../api/src/settings/settings.service';
import { PermanentJobError } from '../common/errors';
import { run } from '../common/exec';
import type { JobContext, JobHandlers, QueueProcessor } from '../common/job-runner';
import { WorkerMetrics } from '../common/metrics';
import { CACHE_IMMUTABLE, CACHE_PLAYLIST, StorageService } from '../common/storage.service';
import { WorkerConfig } from '../config/worker-config.service';
import { safeInput } from '../media/ffmpeg-safety';
import { newContentKey, transcodeAudioHls } from '../media/hls';

const MAX_DOWNLOAD_BYTES = 9 * 1024 * 1024 * 1024;
/** Preview — `normal` sifat (bepul tinglovchi ham shu bitreytni oladi). */
const PREVIEW_RENDITION = { quality: 'normal', kbps: AUDIO_QUALITY_KBPS.normal! } as const;

/**
 * `presale` navbati (API `PresaleJobsService`): sweep (holatlar, eslatmalar, avtomatik qaytarish), kunlik dayjest,
 * bitta xaridni qaytarish, Google Play `voidedpurchases` zaxira so'rovi (`PresaleStoreRefundsService`). `media-processing` navbatida — `presale.preview`: server tomonda **alohida**
 * 30 soniyalik (`presale_preview_seconds`) shifrlangan HLS preview (to'liq oqim klientga berilmaydi).
 */
@Injectable()
export class PresaleProcessor implements QueueProcessor {
  constructor(
    private readonly jobs: PresaleJobsService,
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly storage: StorageService,
    private readonly crypto: FieldEncryptionService,
    private readonly config: WorkerConfig,
    private readonly metrics: WorkerMetrics,
    private readonly storeRefunds: PresaleStoreRefundsService,
  ) {}

  handlers(): JobHandlers {
    return {
      [JOBS.presaleSweep]: (d: ParsedJobPayload<typeof JOBS.presaleSweep>) =>
        this.jobs.sweep(d.now ? new Date(d.now) : new Date(), d.limit),
      [JOBS.presaleDigest]: async (d: ParsedJobPayload<typeof JOBS.presaleDigest>) => ({
        sent: await this.jobs.digest(d.now ? new Date(d.now) : new Date()),
      }),
      [JOBS.presaleRefund]: async (d: ParsedJobPayload<typeof JOBS.presaleRefund>) => ({
        outcome: await this.jobs.refundOne(d.purchaseId, d.reason),
      }),
      [JOBS.presaleStoreVoidedPoll]: (d: ParsedJobPayload<typeof JOBS.presaleStoreVoidedPoll>) =>
        this.storeRefunds.pollGoogleVoided(d.now ? new Date(d.now) : new Date()),
      [JOBS.presalePreview]: (d: ParsedJobPayload<typeof JOBS.presalePreview>, ctx: JobContext) =>
        this.generatePreview(d, ctx),
    };
  }

  async generatePreview(
    data: ParsedJobPayload<typeof JOBS.presalePreview>,
    ctx: JobContext,
  ): Promise<{ status: string; assetId?: string }> {
    const presale = await this.prisma.presale.findUnique({
      where: { id: data.presaleId },
      select: {
        id: true,
        status: true,
        previewTrackId: true,
        previewAssetId: true,
        album: {
          select: {
            releaseTracks: {
              orderBy: [{ discNumber: 'asc' }, { position: 'asc' }],
              select: { track: { select: { id: true, previewStartMs: true, audio: true } } },
            },
          },
        },
      },
    });
    if (!presale) throw new PermanentJobError('PRESALE_NOT_FOUND', data.presaleId);
    if (presale.status === 'cancelled') return { status: 'skipped' };
    const tracks = presale.album.releaseTracks.map((r) => r.track);
    const track =
      (presale.previewTrackId ? tracks.find((t) => t.id === presale.previewTrackId) : null) ??
      tracks.find((t) => t.audio);
    const source = track?.audio;
    if (!track || !source || source.deletedAt)
      throw new PermanentJobError('PRESALE_PREVIEW_SOURCE_MISSING', "preview uchun audio yo'q");
    if (source.status !== 'ready')
      throw new Error(`manba audio hali tayyor emas (${source.status})`); // qayta uriniladi

    const seconds = await this.settings.get('presale_preview_seconds');
    const sourceMs = source.durationMs ?? 0;
    let startMs = Math.max(0, track.previewStartMs ?? 0);
    if (sourceMs && startMs + seconds * 1000 > sourceMs)
      startMs = Math.max(0, sourceMs - seconds * 1000);
    const durMs = sourceMs ? Math.min(seconds * 1000, sourceMs) : seconds * 1000;

    const dir = await ctx.workDir();
    const input = join(dir, 'source');
    await this.storage.download(source.bucket, source.storageKey, input, MAX_DOWNLOAD_BYTES);
    // 1) Serverda kesma (fade bilan) — klient hech qachon to'liq faylni olmaydi.
    const clip = join(dir, 'clip.wav');
    const fade = `afade=t=in:d=0.5,afade=t=out:st=${Math.max(0, durMs / 1000 - 1.5).toFixed(3)}:d=1.5`;
    await run(
      this.config.get('FFMPEG_PATH'),
      [
        '-hide_banner',
        '-nostdin',
        '-v',
        'error',
        '-y',
        '-ss',
        (startMs / 1000).toFixed(3),
        '-t',
        (durMs / 1000).toFixed(3),
        ...safeInput(input),
        '-vn',
        '-map_metadata',
        '-1',
        '-af',
        fade,
        '-ar',
        '44100',
        '-ac',
        '2',
        clip,
      ],
      { timeoutMs: 300_000, maxStdoutBytes: 1024 * 1024 },
    );
    // 2) Kesmadan shifrlangan HLS (o'z AES-128 kaliti).
    const keyUriBase =
      this.config.get('HLS_KEY_URI_BASE') ||
      `${this.config.get('API_PUBLIC_URL').replace(/\/$/, '')}/media/keys/`;
    const outDir = join(dir, 'hls');
    await mkdir(outDir, { recursive: true });
    const keyId = randomUUID();
    const key = newContentKey();
    const hls = await transcodeAudioHls(
      this.config.get('FFMPEG_PATH'),
      clip,
      outDir,
      PREVIEW_RENDITION,
      { key, keyUri: `${keyUriBase}${keyId}` },
      300_000,
    );
    const prefix = `hls/p/${presale.id}/${Date.now().toString(36)}`;
    let bytes = 0;
    for (const seg of hls.segments) {
      const p = join(hls.dir, seg);
      bytes += (await stat(p)).size;
      await this.storage.uploadFile(this.storage.buckets.media, `${prefix}/${seg}`, p, {
        contentType: 'video/mp2t',
        cacheControl: CACHE_IMMUTABLE,
      });
    }
    const pl = join(hls.dir, hls.playlist);
    bytes += (await stat(pl)).size;
    await this.storage.uploadFile(this.storage.buckets.media, `${prefix}/${hls.playlist}`, pl, {
      contentType: 'application/vnd.apple.mpegurl',
      cacheControl: CACHE_PLAYLIST,
    });

    const assetId = randomUUID();
    await this.prisma.$transaction(async (tx) => {
      await tx.mediaEncryptionKey.create({
        data: { id: keyId, keyEnc: this.crypto.encrypt(key.toString('base64'), keyId) },
      });
      if (presale.previewAssetId)
        await tx.mediaAsset.updateMany({
          where: { id: presale.previewAssetId, deletedAt: null },
          data: { status: 'deleted', deletedAt: new Date() },
        });
      await tx.mediaAsset.create({
        data: {
          id: assetId,
          // Manba — trekning asl audiosi (kalit marshruti trekni shu orqali topadi).
          parentId: source.id,
          kind: 'audio_preview',
          usage: source.usage,
          status: 'ready',
          bucket: this.storage.buckets.media,
          storageKey: `${prefix}/${hls.playlist}`,
          mimeType: 'application/vnd.apple.mpegurl',
          sizeBytes: BigInt(bytes),
          durationMs: durMs,
          codec: 'aac',
          container: 'hls',
          bitrateKbps: PREVIEW_RENDITION.kbps,
          sampleRate: 44100,
          channels: 2,
          encryptionKeyId: keyId,
          validatedAt: new Date(),
          ownerEntityType: 'presale',
          ownerEntityId: presale.id,
          metadata: {
            presaleId: presale.id,
            trackId: track.id,
            startMs,
            segments: hls.segments.length,
            encryption: 'AES-128',
          } as Prisma.InputJsonValue,
        },
      });
      await tx.presale.update({
        where: { id: presale.id },
        data: {
          previewAssetId: assetId,
          ...(presale.previewTrackId ? {} : { previewTrackId: track.id }),
        },
      });
    });
    this.metrics.mediaProcessed.inc({ kind: 'audio_preview', result: 'ready' });
    ctx.log.info({ presaleId: presale.id, assetId, durMs }, 'presale preview tayyor');
    return { status: 'ready', assetId };
  }
}
