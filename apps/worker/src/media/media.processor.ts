import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { Prisma, type AudioQuality, type MediaAsset, type VideoQuality } from '@prisma/client';
import { JOBS, RINGTONE_MAX_MS, RINGTONE_MIN_MS, type ParsedJobPayload } from '@zornavo/shared';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { FieldEncryptionService } from '../../../api/src/common/security/field-encryption.service';
import { CatalogInvalidationService } from '../../../api/src/discovery/common/catalog-invalidation.service';
import {
  afterVideoProcessed,
  lockVideosOfAsset,
} from '../../../api/src/media-extras/video-lifecycle';
import { PrismaService } from '../../../api/src/prisma/prisma.service';
import { SettingsService } from '../../../api/src/settings/settings.service';
import { WorkerConfig } from '../config/worker-config.service';
import { errorMessage, PermanentJobError } from '../common/errors';
import { run } from '../common/exec';
import type { Logger } from 'pino';
import { LOGGER } from '../common/logger';
import { configureLowPriority } from '../common/process-priority';
import type { JobContext, JobHandlers, QueueProcessor } from '../common/job-runner';
import { WorkerMetrics } from '../common/metrics';
import { CACHE_IMMUTABLE, CACHE_PLAYLIST, StorageService } from '../common/storage.service';
import { MALWARE_SCANNER, type MalwareScanner, type ScanResult } from './clamav';
import {
  compareFingerprints,
  computeFingerprint,
  decodeFingerprint,
  DUPLICATE_THRESHOLD,
  type Fingerprint,
} from './fingerprint';
import {
  AUDIO_RENDITIONS,
  newContentKey,
  transcodeAudioHls,
  transcodeVideoHls,
  VIDEO_RENDITIONS,
  videoMasterPlaylist,
  type HlsOutput,
} from './hls';
import { plannedSizes, renderImageVariants, videoThumbnail } from './image';
import { analyzeLoudness, type LoudnessResult } from './loudness';
import { audioStream, ffprobe, sniffFile, videoStream, type ProbeResult } from './probe';
import { validateMedia } from './validation';
import { computeWaveform } from './waveform';
import { extractAudioFeatures } from './audio-features';
import { QueueService } from '../common/queues';
import { safeInput } from './ffmpeg-safety';

/** Qayta ishlanadigan asl fayl turlari. */
const PROCESSABLE = new Set(['audio_original', 'image_original', 'video_original']);
/** Moderatsiya navbatidagi ochiq holatlar (avtomatik tekshiruv natijasi shu elementlarga qo'shiladi). */
const OPEN_MODERATION = ['pending', 'in_review', 'escalated', 'changes_requested'] as const;
const MAX_DOWNLOAD_BYTES = 9 * 1024 * 1024 * 1024;
/** Studio yuklash turi → asl asset turi (validate-upload tekshiruvi). */
const STUDIO_KIND_ASSET: Partial<Record<string, string>> = {
  audio: 'audio_original',
  cover: 'image_original',
  avatar: 'image_original',
  banner: 'image_original',
  video: 'video_original',
  thumbnail: 'image_original',
  ringtone: 'audio_original',
};
/** Rington natija formatlari: MP3 (umumiy/Android), M4R (iPhone, AAC), OGG (Android, Vorbis). */
export const RINGTONE_OUTPUTS = [
  {
    ext: 'mp3',
    mime: 'audio/mpeg',
    args: ['-c:a', 'libmp3lame', '-b:a', '192k', '-f', 'mp3'],
    codec: 'mp3',
    kbps: 192,
  },
  {
    ext: 'm4r',
    mime: 'audio/mp4',
    args: ['-c:a', 'aac', '-b:a', '256k', '-f', 'ipod'],
    codec: 'aac',
    kbps: 256,
  },
  {
    ext: 'ogg',
    mime: 'audio/ogg',
    args: ['-c:a', 'libvorbis', '-q:a', '6', '-f', 'ogg'],
    codec: 'vorbis',
    kbps: 192,
  },
] as const;

export interface AutoChecks {
  version: 1;
  checkedAt: string;
  scan: 'clean' | 'skipped';
  format: string;
  flags: string[];
  durationMs?: number;
  loudness?: Pick<LoudnessResult, 'integratedLufs' | 'truePeakDb' | 'gainDb'>;
  duplicates?: { assetId: string; trackId: string | null; score: number }[];
}

/** Qayta transkodlashda CDN keshidagi eski fayllar bilan to'qnashmaslik uchun har safar yangi papka. */
const newVersion = () => Date.now().toString(36);

/**
 * media-processing navbati. `process-asset`: yuklangan asl faylni tekshiradi (magic bytes + ffprobe, chegaralar,
 * ClamAV), arxivlaydi (originals bucket) va turiga qarab qayta ishlaydi:
 * - audio: EBU R128 loudness, shifrlangan HLS (AAC 64/128/256), waveform, Chromaprint (dublikatlar);
 * - rasm: WebP/JPEG o'lchamlar, EXIF tozalanadi;
 * - video: HLS H.264 renditionlar + muqova kadr.
 * Natija va avtomatik tekshiruv bayroqlari DB'ga (media_assets, moderation_items.auto_checks) yoziladi.
 * Idempotent: `ready` bo'lsa qayta ishlanmaydi (force bo'lmasa); har bosqich qayta bajarilishi xavfsiz.
 */
@Injectable()
export class MediaProcessor implements QueueProcessor, OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly settings: SettingsService,
    private readonly crypto: FieldEncryptionService,
    private readonly config: WorkerConfig,
    private readonly metrics: WorkerMetrics,
    @Inject(MALWARE_SCANNER) private readonly scanner: MalwareScanner,
    private readonly queues: QueueService,
    private readonly catalog: CatalogInvalidationService,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  /** ffmpeg/ffprobe past ustuvorlikda (FFMPEG_NICE, FFMPEG_IONICE_IDLE); `nice`/`ionice` bir marta tekshiriladi. */
  onModuleInit(): void {
    const p = configureLowPriority({
      commands: [this.config.get('FFMPEG_PATH'), this.config.get('FFPROBE_PATH')],
      nice: this.config.get('FFMPEG_NICE'),
      ioniceIdle: this.config.get('FFMPEG_IONICE_IDLE'),
    });
    const missing = [
      p.nice > 0 && !p.nicePath ? 'nice' : '',
      p.ioniceIdle && !p.ionicePath ? 'ionice' : '',
    ].filter(Boolean);
    this.logger.info(
      { nice: p.nicePath ? p.nice : 0, ioniceIdle: Boolean(p.ionicePath), missing },
      'ffmpeg ustuvorligi',
    );
  }

  handlers(): JobHandlers {
    return {
      [JOBS.processAsset]: (d, ctx) => this.processAsset(d, ctx),
      [JOBS.generateRingtone]: (d, ctx) => this.generateRingtone(d, ctx),
      [JOBS.validateUpload]: (d, ctx) => this.validateUpload(d, ctx),
      [JOBS.transcodeRelease]: (d, ctx) => this.transcodeRelease(d, ctx),
      [JOBS.transcodeTrackRevision]: (d, ctx) => this.transcodeTrackRevision(d, ctx),
      [JOBS.transcodeVideo]: (d, ctx) => this.transcodeVideo(d, ctx),
      [JOBS.audioFeaturesExtract]: (d, ctx) => this.audioFeaturesExtract(d, ctx),
      [JOBS.audioFeaturesBackfill]: (d, ctx) => this.audioFeaturesBackfill(d, ctx),
    };
  }

  // ------------------------------------------------------------------ studio vazifalari (bitta mantiq — processAsset)

  /**
   * Studio `validate-upload` (`/studio/uploads/:id/complete` dan keyin). Tekshiruv + qayta ishlash — `processAsset`
   * bilan bir xil (alohida tekshiruv kodi yo'q); outbox dispatcheri ham shu faylni `process-asset` bilan topsa,
   * atomik "claim" ikkinchi ishga tushishni `skipped` qiladi.
   */
  async validateUpload(
    d: ParsedJobPayload<typeof JOBS.validateUpload>,
    ctx: JobContext,
  ): Promise<{ status: string; code?: string }> {
    const expected = STUDIO_KIND_ASSET[d.kind];
    const asset = await this.prisma.mediaAsset.findUnique({
      where: { id: d.assetId },
      select: { kind: true },
    });
    if (!asset) throw new PermanentJobError('ASSET_NOT_FOUND', d.assetId);
    if (expected && asset.kind !== expected)
      throw new PermanentJobError('KIND_MISMATCH', `${d.kind} ≠ ${asset.kind}`);
    if (!PROCESSABLE.has(asset.kind)) return { status: 'skipped', code: 'NOT_PROCESSABLE' };
    return this.processAsset({ assetId: d.assetId }, ctx);
  }

  /** Bitta audio/video asset: tayyor bo'lmasa shu yerda qayta ishlanadi (`processAsset`). */
  private async ensureAudio(
    assetId: string | null,
    ctx: JobContext,
    missingCode = 'NO_AUDIO',
  ): Promise<{ status: string; code?: string }> {
    if (!assetId) return { status: 'failed', code: missingCode };
    const a = await this.prisma.mediaAsset.findUnique({
      where: { id: assetId },
      select: { status: true, errorMessage: true },
    });
    if (!a) return { status: 'failed', code: 'ASSET_NOT_FOUND' };
    if (a.status === 'ready') return { status: 'ready' };
    if (a.status === 'failed')
      return { status: 'failed', code: (a.errorMessage ?? 'FAILED').split(':')[0].slice(0, 64) };
    if (a.status === 'pending_upload') return { status: 'failed', code: 'NOT_UPLOADED' };
    const r = await this.processAsset({ assetId }, ctx);
    if (r.status === 'skipped')
      throw new Error(`asset ${assetId} boshqa vazifada qayta ishlanmoqda`); // qayta urinish
    return r;
  }

  /** Natija moderatsiya elementiga: `auto_checks.processing` (moderator ko'radi). */
  private async recordProcessing(
    moderationItemId: string,
    processing: Record<string, unknown>,
  ): Promise<void> {
    await this.prisma.$executeRaw(Prisma.sql`
      UPDATE moderation_items SET auto_checks = COALESCE(auto_checks, '{}'::jsonb) || jsonb_build_object('processing', ${JSON.stringify(processing)}::jsonb), updated_at = now()
      WHERE id = ${moderationItemId}::uuid`);
  }

  /**
   * Studio `transcode-release` (reliz moderatsiyaga yuborilganda): har trek audiosi tayyor bo'lishi (HLS, waveform,
   * loudness, fingerprint, `tracks.duration_ms`) — `processAsset` orqali; xatolar moderatsiya elementiga yoziladi.
   */
  async transcodeRelease(
    d: ParsedJobPayload<typeof JOBS.transcodeRelease>,
    ctx: JobContext,
  ): Promise<{ ready: number; failed: number }> {
    const tracks = await this.prisma.track.findMany({
      where: { id: { in: d.trackIds }, deletedAt: null },
      select: { id: true, audioAssetId: true },
    });
    const failed: { trackId: string; code: string }[] = [];
    let ready = 0;
    for (const id of d.trackIds) {
      const t = tracks.find((x) => x.id === id);
      const r = await this.ensureAudio(t?.audioAssetId ?? null, ctx);
      if (r.status === 'ready') {
        ready++;
        if (t?.audioAssetId) await this.enqueueFeatures([id], t.audioAssetId, ctx);
      } else failed.push({ trackId: id, code: r.code ?? r.status });
    }
    await this.recordProcessing(d.moderationItemId, {
      checkedAt: new Date().toISOString(),
      ready,
      failed,
    });
    return { ready, failed: failed.length };
  }

  /** Studio `transcode-track-revision`: reviziya audiosi qayta ishlanadi, natija reviziya moderatsiyasiga yoziladi. */
  async transcodeTrackRevision(
    d: ParsedJobPayload<typeof JOBS.transcodeTrackRevision>,
    ctx: JobContext,
  ): Promise<{ status: string; code?: string }> {
    const r = await this.ensureAudio(d.assetId, ctx);
    const rev = await this.prisma.trackRevision.findUnique({
      where: { id: d.revisionId },
      select: { moderationItemId: true },
    });
    if (rev?.moderationItemId) {
      await this.recordProcessing(rev.moderationItemId, {
        checkedAt: new Date().toISOString(),
        ready: r.status === 'ready' ? 1 : 0,
        failed: r.status === 'ready' ? [] : [{ trackId: d.trackId, code: r.code ?? r.status }],
      });
    }
    return r;
  }

  /**
   * Studio `transcode-video` (video moderatsiyaga yuborilganda): YouTube videosi uchun hech narsa qilinmaydi;
   * yuklangan videoning asl fayli tayyor bo'lmasa shu yerda HLS'ga aylantiriladi (`processAsset` — 360/480/720/1080p,
   * kadr). Natija (tayyor/xato kodi, renditionlar) moderatsiya elementiga yoziladi — moderator ko'radi.
   */
  async transcodeVideo(
    d: ParsedJobPayload<typeof JOBS.transcodeVideo>,
    ctx: JobContext,
  ): Promise<{ status: string; code?: string }> {
    const video = await this.prisma.video.findUnique({
      where: { id: d.videoId },
      select: { id: true, source: true, originalAssetId: true, deletedAt: true },
    });
    if (!video || video.deletedAt) throw new PermanentJobError('VIDEO_NOT_FOUND', d.videoId);
    if (video.source === 'youtube') {
      await this.recordProcessing(d.moderationItemId, {
        checkedAt: new Date().toISOString(),
        source: 'youtube',
        ready: 1,
        failed: [],
      });
      return { status: 'skipped', code: 'YOUTUBE' };
    }
    const r = await this.ensureAudio(video.originalAssetId, ctx, 'NO_VIDEO');
    const renditions =
      r.status === 'ready' && video.originalAssetId
        ? await this.prisma.mediaAsset.findMany({
            where: {
              parentId: video.originalAssetId,
              kind: 'video_stream',
              status: 'ready',
              deletedAt: null,
            },
            select: { videoQuality: true },
            orderBy: { height: 'asc' },
          })
        : [];
    await this.recordProcessing(d.moderationItemId, {
      checkedAt: new Date().toISOString(),
      source: 'upload',
      ready: r.status === 'ready' ? 1 : 0,
      failed: r.status === 'ready' ? [] : [{ videoId: video.id, code: r.code ?? r.status }],
      renditions: renditions.map((x) => x.videoQuality),
    });
    return r;
  }

  // ------------------------------------------------------------------ audio xususiyatlari (oqim)

  /** Yangi audio: trek(lar) uchun xususiyatlar vazifasi (jobId asset bo'yicha — qayta yuklashda yangi hisob). */
  private async enqueueFeatures(
    trackIds: string[],
    assetId: string,
    ctx: JobContext,
  ): Promise<void> {
    for (const trackId of trackIds) {
      await this.queues
        .add(
          JOBS.audioFeaturesExtract,
          { trackId },
          { jobId: `audio-features-${trackId}-${assetId}` },
        )
        .catch((err) => {
          ctx.log.warn(
            { err: errorMessage(err, 200), trackId },
            "audio xususiyatlari navbatga qo'yilmadi",
          );
        });
    }
  }

  /**
   * Trek audio xususiyatlari: asl fayl o'rtasidan bo'lak → ffmpeg PCM → DSP (tempo, energiya, dinamika, nutq/
   * instrumental belgisi) → `track_audio_features`. Loudness — EBU R128 (asset). BPM `tracks.bpm` bo'sh bo'lsa
   * va ishonch `audio_features_config.bpmConfidenceMin` dan yuqori bo'lsa yoziladi. Idempotent.
   */
  async audioFeaturesExtract(
    d: ParsedJobPayload<typeof JOBS.audioFeaturesExtract>,
    ctx: JobContext,
  ): Promise<{ status: string; tempoBpm?: number | null; energy?: number }> {
    const track = await this.prisma.track.findFirst({
      where: { id: d.trackId, deletedAt: null },
      select: {
        id: true,
        audioAssetId: true,
        bpm: true,
        durationMs: true,
        audioFeatures: { select: { assetId: true } },
      },
    });
    if (!track) return { status: 'track_missing' };
    if (!track.audioAssetId) return { status: 'no_audio' };
    if (!d.force && track.audioFeatures?.assetId === track.audioAssetId)
      return { status: 'up_to_date' };
    const asset = await this.prisma.mediaAsset.findUnique({ where: { id: track.audioAssetId } });
    if (!asset || asset.deletedAt || asset.kind !== 'audio_original') return { status: 'no_audio' };
    // Hali qayta ishlanmagan: process-asset tugagach o'zi navbatga qo'yadi.
    if (asset.status !== 'ready') return { status: 'pending' };
    const cfg = await this.settings.get('audio_features_config');
    const input = join(await ctx.workDir(), 'features-input');
    await this.storage.download(asset.bucket, asset.storageKey, input, MAX_DOWNLOAD_BYTES);
    const durationSec = (asset.durationMs ?? track.durationMs) / 1000;
    const f = await extractAudioFeatures(
      this.ffmpeg,
      input,
      durationSec,
      cfg.analyzeSeconds,
      this.timeoutMs,
    );
    const data = {
      assetId: asset.id,
      tempoBpm: f.tempoBpm,
      tempoConfidence: f.tempoConfidence,
      energy: f.energy,
      loudnessLufs: asset.loudnessLufs !== null ? Number(asset.loudnessLufs) : f.rmsDb,
      dynamicRangeDb: f.dynamicRangeDb,
      speechHint: f.speechHint,
      instrumentalHint: f.instrumentalHint,
      onsetRate: f.onsetRate,
      analyzedSeconds: f.analyzedSeconds,
      method: 'dsp-v1',
      computedAt: new Date(),
    };
    await this.prisma.$transaction(async (tx) => {
      await tx.trackAudioFeatures.upsert({
        where: { trackId: track.id },
        create: { trackId: track.id, ...data },
        update: data,
      });
      if (track.bpm === null && f.tempoBpm !== null && f.tempoConfidence >= cfg.bpmConfidenceMin) {
        await tx.track.update({ where: { id: track.id }, data: { bpm: Math.round(f.tempoBpm) } });
      }
    });
    ctx.log.info(
      { trackId: track.id, tempo: f.tempoBpm, energy: f.energy },
      'audio xususiyatlari hisoblandi',
    );
    return { status: 'ready', tempoBpm: f.tempoBpm, energy: f.energy };
  }

  /** Xususiyati yo'q (yoki eskirgan) treklarni bo'laklab navbatga qo'yadi; davomi — keyset bilan o'zini qayta qo'yadi. */
  async audioFeaturesBackfill(
    d: ParsedJobPayload<typeof JOBS.audioFeaturesBackfill>,
    ctx: JobContext,
  ): Promise<{ enqueued: number; done: boolean }> {
    const cfg = await this.settings.get('audio_features_config');
    const take = Math.min(cfg.backfillBatch, d.remaining ?? cfg.backfillBatch);
    const rows = await this.prisma.$queryRaw<{ id: string; asset_id: string }[]>`
      SELECT t.id::text AS id, t.audio_asset_id::text AS asset_id
      FROM tracks t JOIN media_assets a ON a.id = t.audio_asset_id
      LEFT JOIN track_audio_features f ON f.track_id = t.id
      WHERE t.deleted_at IS NULL AND a.status = 'ready' AND a.deleted_at IS NULL
        AND (${Boolean(d.force)} OR f.track_id IS NULL OR f.asset_id IS DISTINCT FROM t.audio_asset_id)
        AND (${d.afterTrackId ?? null}::uuid IS NULL OR t.id > ${d.afterTrackId ?? null}::uuid)
      ORDER BY t.id LIMIT ${take}`;
    await this.queues.addBulk(
      JOBS.audioFeaturesExtract,
      rows.map((r) => ({
        data: { trackId: r.id, ...(d.force ? { force: true } : {}) },
        opts: {
          jobId: `audio-features-${r.id}-${r.asset_id}${d.force ? `-f${Date.now().toString(36)}` : ''}`,
        },
      })),
    );
    const remaining = d.remaining !== undefined ? d.remaining - rows.length : undefined;
    const done = rows.length < take || (remaining !== undefined && remaining <= 0);
    if (!done)
      await this.queues.add(JOBS.audioFeaturesBackfill, {
        afterTrackId: rows[rows.length - 1].id,
        force: d.force,
        ...(remaining !== undefined ? { remaining } : {}),
      });
    ctx.log.info({ enqueued: rows.length, done }, 'audio xususiyatlari backfill');
    return { enqueued: rows.length, done };
  }

  private get timeoutMs(): number {
    return this.config.get('MEDIA_PROCESS_TIMEOUT_SEC') * 1000;
  }

  private get ffmpeg(): string {
    return this.config.get('FFMPEG_PATH');
  }

  // ------------------------------------------------------------------ process-asset

  async processAsset(
    data: ParsedJobPayload<typeof JOBS.processAsset>,
    ctx: JobContext,
  ): Promise<{ status: string; code?: string }> {
    const asset = await this.prisma.mediaAsset.findUnique({ where: { id: data.assetId } });
    if (!asset || asset.deletedAt) throw new PermanentJobError('ASSET_NOT_FOUND', data.assetId);
    if (!PROCESSABLE.has(asset.kind)) throw new PermanentJobError('UNSUPPORTED_KIND', asset.kind);
    if (asset.status === 'ready' && !data.force) return { status: 'ready' };
    if (asset.status === 'pending_upload')
      throw new PermanentJobError('NOT_UPLOADED', 'fayl hali yuklanmagan');
    if (asset.status === 'failed' && !data.force) return { status: 'failed' };

    // Egallash (claim): uploaded/processing (qayta urinish) → processing.
    const claimed = await this.prisma.mediaAsset.updateMany({
      where: {
        id: asset.id,
        status: {
          in: data.force
            ? ['uploaded', 'processing', 'ready', 'failed']
            : ['uploaded', 'processing'],
        },
      },
      data: { status: 'processing', errorMessage: null },
    });
    if (!claimed.count) return { status: 'skipped' };

    const dir = await ctx.workDir();
    const input = join(dir, 'input');
    let sha256: string;
    try {
      // SHA-256 yuklab olish oqimida hisoblanadi (fayl qayta o'qilmaydi): arxiv checksum'i va skan natijasi keshi.
      ({ sha256 } = await this.storage.downloadHashed(
        asset.bucket,
        asset.storageKey,
        input,
        MAX_DOWNLOAD_BYTES,
      ));
    } catch (err) {
      const status = (err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
      if (status === 404)
        return this.reject(asset, 'SOURCE_MISSING', 'manba fayl topilmadi', ctx, false);
      throw err;
    }
    const { size } = await stat(input);
    if (
      asset.sizeBytes !== null &&
      asset.bucket === this.storage.buckets.uploads &&
      BigInt(size) !== asset.sizeBytes
    ) {
      return this.reject(asset, 'SIZE_MISMATCH', `hajm ${size} ≠ ${asset.sizeBytes}`, ctx);
    }

    const limits = await this.settings.get('media_processing_limits');
    const sniffed = await sniffFile(input);
    let probe: ProbeResult | null = null;
    try {
      probe = sniffed
        ? await ffprobe(this.config.get('FFPROBE_PATH'), input, Math.min(this.timeoutMs, 120_000))
        : null;
    } catch (err) {
      ctx.log.info({ err: errorMessage(err, 300) }, "ffprobe faylni o'qiy olmadi");
    }
    const adOpts =
      asset.usage === 'ad_creative' && asset.kind === 'video_original'
        ? { maxAdVideoDurationSec: await this.settings.get('video_ad_max_duration_sec') }
        : {};
    const verdict = validateMedia(asset.kind, asset.usage, sniffed, probe, limits, adOpts);
    if (!verdict.ok) return this.reject(asset, verdict.code, verdict.message, ctx);

    // Antivirus — arzon tekshiruvlardan (hajm, magic bytes, ffprobe, chegaralar) KEYIN: baribir rad etiladigan fayl
    // uchun clamd (ondemand rejimida ~1 GB RAM, ~20 s yuklash) uyg'otilmaydi. Bir xil fayl (xesh) shu imzo bazasi
    // bilan avval tekshirilgan bo'lsa — keshdan (scan-cache.ts).
    const scan = await this.scan(input, sha256);
    if (!scan.clean) {
      this.metrics.malwareDetected.inc();
      ctx.log.warn({ assetId: asset.id, signature: scan.signature }, 'zararli fayl aniqlandi');
      return this.reject(asset, 'MALWARE_DETECTED', scan.signature ?? 'unknown', ctx);
    }

    const archived = await this.archiveOriginal(asset, input, verdict.mime, sha256);
    const checks: AutoChecks = {
      version: 1,
      checkedAt: new Date().toISOString(),
      scan: scan.skipped ? 'skipped' : 'clean',
      format: verdict.type,
      flags: [...verdict.flags],
    };

    if (asset.kind === 'audio_original')
      await this.processAudio(archived, input, probe!, checks, dir, ctx);
    else if (asset.kind === 'image_original')
      await this.processImage(archived, input, probe!, checks, dir, ctx);
    else await this.processVideo(archived, input, probe!, checks, dir, ctx);

    this.metrics.mediaProcessed.inc({ kind: asset.kind, result: 'ready' });
    return { status: 'ready' };
  }

  private async scan(path: string, sha256: string): Promise<ScanResult> {
    return this.scanner.scanFile(path, { sha256 });
  }

  /** Rad etish: holat `failed`, sabab kodi; yuklangan (tekshirilmagan) fayl o'chiriladi. Vazifa muvaffaqiyatli tugaydi. */
  private async reject(
    asset: MediaAsset,
    code: string,
    message: string,
    ctx: JobContext,
    deleteSource = true,
  ): Promise<{ status: string; code: string }> {
    await this.prisma.$transaction(async (tx) => {
      if (asset.kind === 'video_original') await lockVideosOfAsset(tx, asset.id);
      await tx.mediaAsset.updateMany({
        // Ishlov paytida boshqa fayl bilan almashtirilgan (`deleted`) asset tirilmaydi.
        where: { id: asset.id, status: { not: 'deleted' } },
        data: {
          status: 'failed',
          errorMessage: `${code}: ${message}`.slice(0, 1000),
          metadata: mergeJson(asset.metadata, {
            rejection: { code, at: new Date().toISOString() },
          }),
        },
      });
      // Almashtirilayotgan klipda eski fayl qoladi, xato kabinetda ko'rinadi.
      if (asset.kind === 'video_original') await afterVideoProcessed(tx, asset.id);
    });
    if (deleteSource && asset.bucket === this.storage.buckets.uploads) {
      await this.storage
        .delete(asset.bucket, asset.storageKey)
        .catch((err) =>
          ctx.log.warn({ err: errorMessage(err) }, "rad etilgan faylni o'chirib bo'lmadi"),
        );
    }
    this.metrics.mediaRejected.inc({ reason: code });
    this.metrics.mediaProcessed.inc({ kind: asset.kind, result: 'rejected' });
    ctx.log.info({ assetId: asset.id, code }, 'fayl rad etildi');
    return { status: 'failed', code };
  }

  /**
   * Asl faylni originals bucket'ga ko'chirish (rasm uchun ham — ommaviy ko'rinish tozalangan variant bo'ladi).
   * Tartib idempotent: nusxa → DB ko'rsatkichi → yuklamani o'chirish; qayta urinish yangi joydan o'qiydi.
   */
  private async archiveOriginal(
    asset: MediaAsset,
    input: string,
    mime: string,
    sha256: string,
  ): Promise<MediaAsset> {
    const target = this.storage.buckets.originals;
    if (asset.bucket === target) {
      return this.prisma.mediaAsset.update({
        where: { id: asset.id },
        data: { mimeType: mime, checksumSha256: sha256, validatedAt: new Date() },
      });
    }
    const filename = (asset.storageKey.split('/').pop() || 'original').slice(-120);
    const key = `originals/${asset.id}/${filename}`;
    await this.storage.uploadFile(target, key, input, {
      contentType: mime,
      metadata: { 'asset-id': asset.id, sha256 },
    });
    const oldBucket = asset.bucket;
    const oldKey = asset.storageKey;
    const updated = await this.prisma.mediaAsset.update({
      where: { id: asset.id },
      data: {
        bucket: target,
        storageKey: key,
        mimeType: mime,
        checksumSha256: sha256,
        validatedAt: new Date(),
        sizeBytes: BigInt((await stat(input)).size),
      },
    });
    await this.storage.delete(oldBucket, oldKey).catch(() => undefined);
    return updated;
  }

  // ------------------------------------------------------------------ audio

  private async processAudio(
    asset: MediaAsset,
    input: string,
    probe: ProbeResult,
    checks: AutoChecks,
    dir: string,
    ctx: JobContext,
  ): Promise<void> {
    const a = audioStream(probe)!;
    const durationMs = Math.round(probe.durationSec * 1000);
    const target = await this.settings.get('loudness_target_lufs');
    const loud = await analyzeLoudness(this.ffmpeg, input, target, this.timeoutMs);
    checks.durationMs = durationMs;
    checks.loudness = {
      integratedLufs: loud.integratedLufs,
      truePeakDb: loud.truePeakDb,
      gainDb: loud.gainDb,
    };
    if (loud.truePeakDb > 0) checks.flags.push('clipping');
    if (loud.integratedLufs < -40) checks.flags.push('mostly_silent');

    const waveform = await computeWaveform(this.ffmpeg, input, this.timeoutMs);
    const fp = await computeFingerprint(
      { ffmpeg: this.ffmpeg, fpcalc: this.config.get('FPCALC_PATH') || undefined },
      input,
      this.timeoutMs,
    ).catch((err) => {
      ctx.log.warn({ err: errorMessage(err, 300) }, 'barmoq izi olinmadi');
      return null;
    });
    if (!fp) checks.flags.push('no_fingerprint');

    const ver = newVersion();
    const base = `hls/a/${asset.id}/${ver}`;
    const keyUriBase =
      this.config.get('HLS_KEY_URI_BASE') ||
      `${this.config.get('API_PUBLIC_URL').replace(/\/$/, '')}/media/keys/`;

    // Ringtone uchun yuklangan audio HLS'ga aylantirilmaydi — rington vazifasi undan kesma yaratadi.
    const variants: Prisma.MediaAssetCreateManyInput[] = [];
    const keys: { id: string; keyEnc: string }[] = [];
    if (asset.usage === 'track_audio') {
      for (const r of AUDIO_RENDITIONS) {
        const outDir = join(dir, r.quality);
        await mkdir(outDir, { recursive: true });
        const keyId = randomUUID();
        const key = newContentKey();
        const hls = await transcodeAudioHls(
          this.ffmpeg,
          input,
          outDir,
          r,
          { key, keyUri: `${keyUriBase}${keyId}` },
          this.timeoutMs,
        );
        const prefix = `${base}/${r.quality}`;
        const bytes = await this.uploadHls(hls, prefix);
        keys.push({ id: keyId, keyEnc: this.crypto.encrypt(key.toString('base64'), keyId) });
        variants.push({
          parentId: asset.id,
          kind: 'audio_stream',
          usage: asset.usage,
          status: 'ready',
          bucket: this.storage.buckets.media,
          storageKey: `${prefix}/index.m3u8`,
          mimeType: 'application/vnd.apple.mpegurl',
          sizeBytes: BigInt(bytes),
          durationMs,
          codec: 'aac',
          container: 'hls',
          bitrateKbps: r.kbps,
          sampleRate: 44100,
          channels: 2,
          audioQuality: r.quality as AudioQuality,
          loudnessLufs: loud.integratedLufs,
          truePeakDb: loud.truePeakDb,
          encryptionKeyId: keyId,
          validatedAt: new Date(),
          ownerEntityType: asset.ownerEntityType,
          ownerEntityId: asset.ownerEntityId,
          metadata: {
            segments: hls.segments.length,
            segmentSec: 6,
            gainDb: loud.gainDb,
            encryption: 'AES-128',
          },
        });
      }
    }

    // Waveform JSON fayli (CDN orqali keshlanadi) + DB'dagi nusxa.
    const waveformKey = `${base}/waveform.json`;
    const waveformJson = JSON.stringify({
      version: 1,
      points: waveform.length,
      durationMs,
      peaks: waveform,
    });
    await this.storage.putBuffer(this.storage.buckets.media, waveformKey, waveformJson, {
      contentType: 'application/json',
      cacheControl: CACHE_IMMUTABLE,
    });
    variants.push({
      parentId: asset.id,
      kind: 'waveform',
      usage: asset.usage,
      status: 'ready',
      bucket: this.storage.buckets.media,
      storageKey: waveformKey,
      mimeType: 'application/json',
      sizeBytes: BigInt(Buffer.byteLength(waveformJson)),
      durationMs,
      validatedAt: new Date(),
    });

    const duplicates = fp ? await this.findDuplicates(asset, fp, durationMs) : [];
    if (duplicates.length) {
      checks.flags.push('possible_duplicate');
      checks.duplicates = duplicates;
    }

    await this.prisma.$transaction(async (tx) => {
      await this.retireVariants(tx, asset.id, ['audio_stream', 'waveform']);
      if (keys.length) await tx.mediaEncryptionKey.createMany({ data: keys });
      await tx.mediaAsset.createMany({ data: variants });
      for (const d of duplicates) {
        await tx.audioFingerprintMatch.upsert({
          where: { assetId_matchedAssetId: { assetId: asset.id, matchedAssetId: d.assetId } },
          create: { assetId: asset.id, matchedAssetId: d.assetId, score: d.score },
          update: { score: d.score },
        });
      }
      await tx.mediaAsset.update({
        where: { id: asset.id },
        data: {
          status: 'ready',
          durationMs,
          codec: a.codecName?.slice(0, 32),
          container: probe.formatName.slice(0, 16),
          bitrateKbps: probe.bitRate ? Math.round(probe.bitRate / 1000) : null,
          sampleRate: a.sampleRate ?? null,
          bitDepth: a.bitsPerSample ?? null,
          channels: a.channels ?? null,
          loudnessLufs: loud.integratedLufs,
          truePeakDb: loud.truePeakDb,
          waveform,
          fingerprint: fp?.encoded ?? null,
          fingerprintHash: fp?.hash ?? null,
          metadata: mergeJson(asset.metadata, {
            autoChecks: checks,
            loudness: loud,
            hlsBase: asset.usage === 'track_audio' ? base : undefined,
          }) as Prisma.InputJsonValue,
        },
      });
      // Trek davomiyligi (e'lon qilish uchun CHECK duration_ms > 0).
      await tx.track.updateMany({
        where: { audioAssetId: asset.id, deletedAt: null },
        data: { durationMs },
      });
      await this.attachAutoChecks(tx, asset.id, checks);
    });
    ctx.log.info(
      { assetId: asset.id, variants: variants.length, duplicates: duplicates.length },
      'audio tayyor',
    );
    if (asset.usage === 'track_audio') {
      const linked = await this.prisma.track.findMany({
        where: { audioAssetId: asset.id, deletedAt: null },
        select: { id: true },
      });
      await this.enqueueFeatures(
        linked.map((t) => t.id),
        asset.id,
        ctx,
      );
    }
  }

  private async uploadHls(hls: HlsOutput, prefix: string): Promise<number> {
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
    return bytes;
  }

  /** Eski variantlar `deleted` (fayllarini `stale-uploads-gc` keyinroq o'chiradi — ijro etilayotgan seanslar uzilmaydi). */
  private async retireVariants(
    tx: Prisma.TransactionClient,
    parentId: string,
    kinds: MediaAsset['kind'][],
  ): Promise<void> {
    await tx.mediaAsset.updateMany({
      where: { parentId, kind: { in: kinds }, deletedAt: null },
      data: { status: 'deleted', deletedAt: new Date() },
    });
  }

  /** Dublikat nomzodlari: aniq xesh + davomiyligi yaqin (±5%) treklar orasida Chromaprint solishtirish. */
  async findDuplicates(
    asset: Pick<MediaAsset, 'id'>,
    fp: Fingerprint,
    durationMs: number,
  ): Promise<{ assetId: string; trackId: string | null; score: number }[]> {
    const tol = Math.max(2000, Math.round(durationMs * 0.05));
    const candidates = await this.prisma.mediaAsset.findMany({
      where: {
        id: { not: asset.id },
        kind: 'audio_original',
        deletedAt: null,
        fingerprint: { not: null },
        OR: [
          { fingerprintHash: fp.hash },
          { durationMs: { gte: durationMs - tol, lte: durationMs + tol } },
        ],
      },
      select: {
        id: true,
        fingerprint: true,
        fingerprintHash: true,
        trackAudios: { select: { id: true }, take: 1 },
      },
      take: 500,
      orderBy: { createdAt: 'desc' },
    });
    const out: { assetId: string; trackId: string | null; score: number }[] = [];
    for (const c of candidates) {
      const score =
        c.fingerprintHash === fp.hash
          ? 1
          : compareFingerprints(fp.raw, decodeFingerprint(c.fingerprint!)).score;
      if (score >= DUPLICATE_THRESHOLD)
        out.push({
          assetId: c.id,
          trackId: c.trackAudios[0]?.id ?? null,
          score: Math.round(score * 10000) / 10000,
        });
    }
    return out.sort((x, y) => y.score - x.score).slice(0, 20);
  }

  /** Shu faylni ishlatadigan trek/video uchun ochiq moderatsiya elementiga avtomatik tekshiruv natijasi. */
  private async attachAutoChecks(
    tx: Prisma.TransactionClient,
    assetId: string,
    checks: AutoChecks,
  ): Promise<void> {
    const [tracks, videos] = await Promise.all([
      tx.track.findMany({ where: { audioAssetId: assetId }, select: { id: true } }),
      tx.video.findMany({
        where: {
          OR: [
            { originalAssetId: assetId },
            { metadata: { path: ['replacement', 'assetId'], equals: assetId } },
          ],
        },
        select: { id: true },
      }),
    ]);
    const targets = [
      ...tracks.map((t) => ({ targetType: 'track' as const, targetId: t.id })),
      ...videos.map((v) => ({ targetType: 'video' as const, targetId: v.id })),
    ];
    for (const t of targets) {
      const items = await tx.moderationItem.findMany({
        where: { ...t, status: { in: [...OPEN_MODERATION] } },
        select: { id: true, autoChecks: true },
      });
      for (const it of items) {
        await tx.moderationItem.update({
          where: { id: it.id },
          data: {
            autoChecks: mergeJson(it.autoChecks, { media: checks }) as Prisma.InputJsonValue,
          },
        });
      }
    }
  }

  // ------------------------------------------------------------------ image

  private async processImage(
    asset: MediaAsset,
    input: string,
    probe: ProbeResult,
    checks: AutoChecks,
    dir: string,
    ctx: JobContext,
  ): Promise<void> {
    const v = probe.streams.find((s) => s.codecType === 'video')!;
    const { sizes, square } = plannedSizes(asset.usage, v.width!, v.height!);
    const ver = newVersion();
    const base = `img/${asset.id}/${ver}`;
    const rows: Prisma.MediaAssetCreateManyInput[] = [];
    let display: { path: string; width: number; height: number; size: number } | null = null;
    for (const size of sizes) {
      const variants = await renderImageVariants(
        this.ffmpeg,
        input,
        dir,
        size,
        square,
        { width: v.width!, height: v.height! },
        Math.min(this.timeoutMs, 300_000),
      );
      for (const it of variants) {
        const ext = it.format === 'jpeg' ? 'jpg' : 'webp';
        const key = `${base}/${size}.${ext}`;
        await this.storage.uploadFile(this.storage.buckets.media, key, it.path, {
          contentType: it.format === 'jpeg' ? 'image/jpeg' : 'image/webp',
          cacheControl: CACHE_IMMUTABLE,
        });
        rows.push({
          parentId: asset.id,
          kind: 'image_variant',
          usage: asset.usage,
          status: 'ready',
          bucket: this.storage.buckets.media,
          storageKey: key,
          mimeType: it.format === 'jpeg' ? 'image/jpeg' : 'image/webp',
          sizeBytes: BigInt((await stat(it.path)).size),
          width: it.width,
          height: it.height,
          sizeVariant: size,
          validatedAt: new Date(),
          ownerEntityType: asset.ownerEntityType,
          ownerEntityId: asset.ownerEntityId,
        });
        // Asosiy (asset.storageKey) ko'rinish: ≤ 640 px JPEG — har qanday klient o'qiydi, EXIF yo'q.
        if (it.format === 'jpeg' && (!display || (size <= 640 && size > display.size)))
          display = { path: it.path, width: it.width, height: it.height, size };
      }
    }
    // Alohida kalit: variant qatorlari bilan (bucket, storage_key) unikal cheklovi to'qnashmasin.
    const displayKey = `${base}/display.jpg`;
    await this.storage.uploadFile(this.storage.buckets.media, displayKey, display!.path, {
      contentType: 'image/jpeg',
      cacheControl: CACHE_IMMUTABLE,
    });
    await this.prisma.$transaction(async (tx) => {
      await this.retireVariants(tx, asset.id, ['image_variant']);
      await tx.mediaAsset.createMany({ data: rows });
      // Ommaviy havola (API `publicMediaUrl(storageKey)`) CDN'dagi tozalangan rasmga ko'rsatadi; asl fayl originals'da qoladi.
      await tx.mediaAsset.update({
        where: { id: asset.id },
        data: {
          status: 'ready',
          bucket: this.storage.buckets.media,
          storageKey: displayKey,
          width: v.width,
          height: v.height,
          metadata: mergeJson(asset.metadata, {
            autoChecks: checks,
            source: { bucket: asset.bucket, key: asset.storageKey, mimeType: asset.mimeType },
            variants: base,
          }) as Prisma.InputJsonValue,
        },
      });
    });
    ctx.log.info({ assetId: asset.id, variants: rows.length }, 'rasm tayyor');
  }

  // ------------------------------------------------------------------ video

  private async processVideo(
    asset: MediaAsset,
    input: string,
    probe: ProbeResult,
    checks: AutoChecks,
    dir: string,
    ctx: JobContext,
  ): Promise<void> {
    const v = videoStream(probe)!;
    const hasAudio = Boolean(audioStream(probe));
    const srcShort = Math.min(v.width!, v.height!);
    const renditions = VIDEO_RENDITIONS.filter(
      (r) => r.height <= Math.max(srcShort, VIDEO_RENDITIONS[0].height),
    );
    const ver = newVersion();
    const base = `hls/v/${asset.id}/${ver}`;
    const durationMs = Math.round(probe.durationSec * 1000);
    const rows: Prisma.MediaAssetCreateManyInput[] = [];
    const master: { quality: string; height: number; width: number; bandwidth: number }[] = [];
    for (const r of renditions) {
      const outDir = join(dir, r.quality);
      await mkdir(outDir, { recursive: true });
      const hls = await transcodeVideoHls(this.ffmpeg, input, outDir, r, hasAudio, this.timeoutMs);
      const prefix = `${base}/${r.quality}`;
      const bytes = await this.uploadHls(hls, prefix);
      const width = Math.round((v.width! * r.height) / v.height! / 2) * 2;
      master.push({
        quality: r.quality,
        height: r.height,
        width,
        bandwidth: (r.videoKbps + (hasAudio ? r.audioKbps : 0)) * 1000,
      });
      rows.push({
        parentId: asset.id,
        kind: 'video_stream',
        usage: asset.usage,
        status: 'ready',
        bucket: this.storage.buckets.media,
        storageKey: `${prefix}/index.m3u8`,
        mimeType: 'application/vnd.apple.mpegurl',
        sizeBytes: BigInt(bytes),
        durationMs,
        codec: 'h264',
        container: 'hls',
        bitrateKbps: r.videoKbps,
        width,
        height: r.height,
        videoQuality: r.quality as VideoQuality,
        validatedAt: new Date(),
        ownerEntityType: asset.ownerEntityType,
        ownerEntityId: asset.ownerEntityId,
      });
    }
    const masterKey = `${base}/master.m3u8`;
    await this.storage.putBuffer(
      this.storage.buckets.media,
      masterKey,
      videoMasterPlaylist(master),
      { contentType: 'application/vnd.apple.mpegurl', cacheControl: CACHE_PLAYLIST },
    );

    const thumbPath = join(dir, 'thumb.jpg');
    await videoThumbnail(
      this.ffmpeg,
      input,
      thumbPath,
      Math.min(probe.durationSec * 0.1, 30),
      120_000,
    );
    const thumbKey = `${base}/thumb.jpg`;
    await this.storage.uploadFile(this.storage.buckets.media, thumbKey, thumbPath, {
      contentType: 'image/jpeg',
      cacheControl: CACHE_IMMUTABLE,
    });
    const thumbId = randomUUID();
    rows.push({
      id: thumbId,
      parentId: asset.id,
      kind: 'video_thumbnail',
      usage: asset.usage,
      status: 'ready',
      bucket: this.storage.buckets.media,
      storageKey: thumbKey,
      mimeType: 'image/jpeg',
      sizeBytes: BigInt((await stat(thumbPath)).size),
      validatedAt: new Date(),
    });
    checks.durationMs = durationMs;

    const changed = await this.prisma.$transaction(async (tx) => {
      await lockVideosOfAsset(tx, asset.id);
      await this.retireVariants(tx, asset.id, ['video_stream', 'video_thumbnail']);
      const current = await tx.mediaAsset.findUniqueOrThrow({
        where: { id: asset.id },
        select: { status: true },
      });
      if (current.status === 'deleted') {
        // Ishlov paytida boshqa fayl bilan almashtirilgan: natija darhol tozalashga beriladi (stale-uploads-gc).
        const deletedAt = new Date();
        await tx.mediaAsset.createMany({
          data: rows.map((r) => ({ ...r, status: 'deleted' as const, deletedAt })),
        });
        return null;
      }
      await tx.mediaAsset.createMany({ data: rows });
      await tx.mediaAsset.update({
        where: { id: asset.id },
        data: {
          status: 'ready',
          durationMs,
          codec: v.codecName?.slice(0, 32),
          container: 'mp4',
          width: v.width,
          height: v.height,
          bitrateKbps: probe.bitRate ? Math.round(probe.bitRate / 1000) : null,
          metadata: mergeJson(asset.metadata, {
            autoChecks: checks,
            hlsMaster: masterKey,
          }) as Prisma.InputJsonValue,
        },
      });
      await tx.video.updateMany({
        where: { originalAssetId: asset.id, deletedAt: null },
        data: { durationMs },
      });
      await tx.video.updateMany({
        where: { originalAssetId: asset.id, thumbnailAssetId: null, deletedAt: null },
        data: { thumbnailAssetId: thumbId },
      });
      // Video reklama kreativi (W34): haqiqiy davomiylik (pre-roll taymeri va statistika uchun).
      if (asset.usage === 'ad_creative')
        await tx.adCreative.updateMany({
          where: { assetId: asset.id, deletedAt: null },
          data: { durationMs },
        });
      await this.attachAutoChecks(tx, asset.id, checks);
      return afterVideoProcessed(tx, asset.id);
    });
    if (!changed) {
      ctx.log.info({ assetId: asset.id }, 'video ishlov paytida almashtirilgan — natija tashlandi');
      return;
    }
    if (changed.length) await this.catalog.changed({ videos: changed }, { visibility: true });
    ctx.log.info({ assetId: asset.id, renditions: renditions.length }, 'video tayyor');
  }

  // ------------------------------------------------------------------ ringtone

  /**
   * 30 soniyalik (Ringtone.durationMs) kesma: MP3 (Android) + M4R (iPhone, AAC) + OGG (Android, Vorbis). Manba — rington uchun yuklangan
   * audio (`audioAssetId`, usage=ringtone) yoki trekning asl audiosi. Natija fayllari manba asset'ning
   * variantlari (`kind=audio_ringtone`, metadata.ringtoneId).
   */
  async generateRingtone(
    data: ParsedJobPayload<typeof JOBS.generateRingtone>,
    ctx: JobContext,
  ): Promise<{ status: string }> {
    const ringtone = await this.prisma.ringtone.findUnique({
      where: { id: data.ringtoneId },
      include: { audio: true, track: { select: { audio: true, previewStartMs: true } } },
    });
    if (!ringtone || ringtone.deletedAt)
      throw new PermanentJobError('RINGTONE_NOT_FOUND', data.ringtoneId);
    const source =
      ringtone.audio?.kind === 'audio_original' ? ringtone.audio : ringtone.track?.audio;
    if (!source || source.deletedAt)
      throw new PermanentJobError('RINGTONE_SOURCE_MISSING', "manba audio yo'q");
    if (source.status !== 'ready')
      throw new Error(`manba audio hali tayyor emas (${source.status})`); // qayta uriniladi

    const existing = await this.prisma.mediaAsset.count({
      where: {
        parentId: source.id,
        kind: 'audio_ringtone',
        deletedAt: null,
        metadata: { path: ['ringtoneId'], equals: ringtone.id },
      },
    });
    if (existing >= RINGTONE_OUTPUTS.length) return { status: 'ready' };

    const dir = await ctx.workDir();
    const input = join(dir, 'source');
    await this.storage.download(source.bucket, source.storageKey, input, MAX_DOWNLOAD_BYTES);
    const startMs = Math.max(0, ringtone.startMs ?? ringtone.track?.previewStartMs ?? 0);
    const durMs = Math.min(
      Math.max(ringtone.durationMs || RINGTONE_MAX_MS, RINGTONE_MIN_MS),
      40_000,
    ); // iOS: ≤ 40 s (studio: ≤ 30 s)
    if (source.durationMs && startMs + 1000 > source.durationMs)
      throw new PermanentJobError('RINGTONE_RANGE', 'boshlanish nuqtasi fayldan tashqarida');
    const ss = (startMs / 1000).toFixed(3);
    const t = (durMs / 1000).toFixed(3);
    const fade = `afade=t=in:d=0.5,afade=t=out:st=${Math.max(0, durMs / 1000 - 1.5).toFixed(3)}:d=1.5`;
    const ver = newVersion();
    const outputs = RINGTONE_OUTPUTS;
    const rows: Prisma.MediaAssetCreateManyInput[] = [];
    for (const o of outputs) {
      const out = join(dir, `ringtone.${o.ext}`);
      await run(
        this.ffmpeg,
        [
          '-hide_banner',
          '-nostdin',
          '-v',
          'error',
          '-y',
          '-ss',
          ss,
          '-t',
          t,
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
          ...o.args,
          out,
        ],
        {
          timeoutMs: 300_000,
          maxStdoutBytes: 1024 * 1024,
        },
      );
      const key = `ringtones/${ringtone.id}/${ver}/ringtone.${o.ext}`;
      await this.storage.uploadFile(this.storage.buckets.media, key, out, {
        contentType: o.mime,
        cacheControl: CACHE_IMMUTABLE,
        contentDisposition: `attachment; filename="ringtone.${o.ext}"`,
      });
      rows.push({
        parentId: source.id,
        kind: 'audio_ringtone',
        usage: 'ringtone',
        status: 'ready',
        bucket: this.storage.buckets.media,
        storageKey: key,
        mimeType: o.mime,
        sizeBytes: BigInt((await stat(out)).size),
        durationMs: durMs,
        codec: o.codec,
        container: o.ext,
        bitrateKbps: o.kbps,
        sampleRate: 44100,
        channels: 2,
        validatedAt: new Date(),
        ownerEntityType: 'ringtone',
        ownerEntityId: ringtone.id,
        metadata: { ringtoneId: ringtone.id, startMs },
      });
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.mediaAsset.updateMany({
        where: {
          parentId: source.id,
          kind: 'audio_ringtone',
          deletedAt: null,
          metadata: { path: ['ringtoneId'], equals: ringtone.id },
        },
        data: { status: 'deleted', deletedAt: new Date() },
      });
      await tx.mediaAsset.createMany({ data: rows });
      await tx.ringtone.update({
        where: { id: ringtone.id },
        data: {
          startMs,
          durationMs: durMs,
          ...(ringtone.audioAssetId ? {} : { audioAssetId: source.id }),
        },
      });
    });
    this.metrics.mediaProcessed.inc({ kind: 'audio_ringtone', result: 'ready' });
    return { status: 'ready' };
  }
}

export function mergeJson(base: unknown, patch: Record<string, unknown>): Prisma.InputJsonValue {
  const obj =
    base && typeof base === 'object' && !Array.isArray(base)
      ? (base as Record<string, unknown>)
      : {};
  const out: Record<string, unknown> = { ...obj };
  for (const [k, v] of Object.entries(patch)) if (v !== undefined) out[k] = v;
  return JSON.parse(JSON.stringify(out)) as Prisma.InputJsonValue;
}

export async function sha256File(path: string): Promise<string> {
  const h = createHash('sha256');
  for await (const chunk of createReadStream(path)) h.update(chunk as Buffer);
  return h.digest('hex');
}
