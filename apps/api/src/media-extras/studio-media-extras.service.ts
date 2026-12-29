import { Injectable } from '@nestjs/common';
import type { ContentStatus, Prisma } from '@prisma/client';
import {
  JOBS,
  parseYoutubeId,
  RINGTONE_FORMATS,
  type RingtoneFormat,
  type StudioMediaScopeQuery,
  type StudioRingtone,
  type StudioRingtoneCreate,
  type StudioRingtoneSourceTrack,
  type StudioRingtoneSubmitResult,
  type StudioRingtoneUpdate,
  type StudioVideo,
  type MediaProcessingState,
  type StudioVideoCreate,
  type StudioVideoReplaceFile,
  type StudioVideoSubmitResult,
  type StudioVideoUpdate,
} from '@zornavo/shared';
import type { FastifyRequest } from 'fastify';
import { slugify } from '../admin/common/admin-view.util';
import { Errors } from '../common/errors/app-exception';
import { requestMeta } from '../common/http/request-meta';
import { publicMediaUrl } from '../common/http/media-url';
import type { AuthUser } from '../common/security/auth-user';
import { AppConfig } from '../config/app-config.service';
import { AuditService } from '../audit/audit.service';
import { MediaService } from '../media/media.service';
import { PolicyService } from '../policy/policy.service';
import { PrismaService } from '../prisma/prisma.service';
import { QueueProducer } from '../queues/queue-producer.service';
import { StudioScopeService } from '../studio/common/studio-scope.service';
import { StudioUploadsService } from '../studio/uploads/studio-uploads.service';
import { lockVideo, pendingReplacement, processingOf, videoFileView } from './video-lifecycle';
import { VideoReplacementService } from './video-replacement.service';

/** Studio tahrirlay oladigan holatlar (moderatsiyada / e'lon qilingan — yo'q). */
const EDITABLE: ContentStatus[] = ['draft', 'rejected'];
const OPEN_ITEM = ['pending', 'in_review', 'escalated', 'changes_requested'] as const;

const VIDEO_INCLUDE = {
  track: { select: { title: true } },
  album: { select: { title: true } },
  original: { select: { status: true, errorMessage: true } },
  thumbnail: { select: { storageKey: true, bucket: true, status: true } },
  artists: { where: { role: 'primary' }, select: { artistId: true }, take: 1 },
} satisfies Prisma.VideoInclude;
type VideoRow = Prisma.VideoGetPayload<{ include: typeof VIDEO_INCLUDE }>;

const RINGTONE_INCLUDE = {
  track: { select: { title: true, ownerLabelId: true, ownerArtistId: true } },
  audio: { select: { status: true, errorMessage: true, kind: true } },
} satisfies Prisma.RingtoneInclude;
type RingtoneRow = Prisma.RingtoneGetPayload<{ include: typeof RINGTONE_INCLUDE }>;

/**
 * Studio: klip/videolar va ringtonlar (artist yoki leybl nomidan). Ruxsat — PolicyService (IDOR → 404):
 * video — `canContent('video')`, trek ringtoni — trekni tahrirlash huquqi, yuklangan rington — artist `upload`.
 * Yaratish → qoralama; `submit` → moderatsiya (`moderation_items`, targetType video/ringtone) + worker vazifasi.
 */
@Injectable()
export class StudioMediaExtrasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: PolicyService,
    private readonly scope: StudioScopeService,
    private readonly uploads: StudioUploadsService,
    private readonly producer: QueueProducer,
    private readonly media: MediaService,
    private readonly audit: AuditService,
    private readonly config: AppConfig,
    private readonly replacements: VideoReplacementService,
  ) {}

  private async log(
    user: AuthUser,
    req: FastifyRequest,
    action: string,
    entityType: 'video' | 'ringtone',
    entityId: string,
    meta?: unknown,
  ) {
    const m = requestMeta(req);
    await this.audit.log({
      actorUserId: user.id,
      action,
      entityType,
      entityId,
      meta,
      ip: m.ip,
      userAgent: m.userAgent,
      requestId: m.requestId,
    });
  }

  /** So'rov doirasi → egasi (bittasi). */
  private async owner(
    user: AuthUser,
    q: StudioMediaScopeQuery,
    write: boolean,
  ): Promise<{ artistId: string | null; labelId: string | null }> {
    if (q.mode === 'label')
      return {
        artistId: null,
        labelId: await this.scope.labelId(user, q.labelId, write ? 'manager' : 'viewer'),
      };
    return {
      artistId: await this.scope.artistId(user, q.artistId, write ? 'upload' : 'view'),
      labelId: null,
    };
  }

  private async moderationNotes(
    targetType: 'video' | 'ringtone',
    ids: string[],
  ): Promise<Map<string, string>> {
    if (!ids.length) return new Map();
    const items = await this.prisma.moderationItem.findMany({
      where: {
        targetType,
        targetId: { in: ids },
        status: { in: ['rejected', 'changes_requested'] },
      },
      orderBy: { updatedAt: 'desc' },
      select: {
        targetId: true,
        decisions: {
          where: { note: { not: null } },
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { note: true },
        },
      },
    });
    const out = new Map<string, string>();
    for (const it of items)
      if (!out.has(it.targetId) && it.decisions[0]?.note)
        out.set(it.targetId, it.decisions[0].note);
    return out;
  }

  // ================================================================== videolar

  private toVideo(v: VideoRow, note?: string): StudioVideo {
    const t = v.thumbnail;
    const thumbnailUrl =
      t && t.status === 'ready' && t.bucket === this.config.get('S3_BUCKET_MEDIA')
        ? publicMediaUrl(this.config.get('CDN_PUBLIC_URL'), t.storageKey)
        : v.youtubeVideoId
          ? `https://i.ytimg.com/vi/${v.youtubeVideoId}/hqdefault.jpg`
          : null;
    return {
      id: v.id,
      title: v.title,
      description: v.description,
      type: v.type,
      source: v.source,
      status: v.status,
      ...videoFileView(v),
      youtubeVideoId: v.youtubeVideoId,
      thumbnailUrl,
      durationSec: v.durationMs ? Math.round(v.durationMs / 1000) : null,
      explicit: v.explicit,
      trackId: v.trackId,
      trackTitle: v.track?.title ?? null,
      albumId: v.albumId,
      albumTitle: v.album?.title ?? null,
      artistId: v.ownerArtistId ?? v.artists[0]?.artistId ?? null,
      labelId: v.ownerLabelId,
      viewCount: Number(v.viewCount),
      releaseAt: v.releaseAt?.toISOString() ?? null,
      publishedAt: v.publishedAt?.toISOString() ?? null,
      moderationNote: note ?? null,
      createdAt: v.createdAt.toISOString(),
    };
  }

  async listVideos(user: AuthUser, q: StudioMediaScopeQuery): Promise<StudioVideo[]> {
    const o = await this.owner(user, q, false);
    const rows = await this.prisma.video.findMany({
      where: {
        deletedAt: null,
        ...(o.labelId ? { ownerLabelId: o.labelId } : { ownerArtistId: o.artistId }),
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: VIDEO_INCLUDE,
    });
    const notes = await this.moderationNotes(
      'video',
      rows.map((r) => r.id),
    );
    return rows.map((r) => this.toVideo(r, notes.get(r.id)));
  }

  async videoDetail(user: AuthUser, id: string): Promise<StudioVideo> {
    await this.policy.assertContent(user, 'video', id, 'view');
    const v = await this.prisma.video.findFirst({
      where: { id, deletedAt: null },
      include: VIDEO_INCLUDE,
    });
    if (!v) throw Errors.notFound('Video topilmadi');
    return this.toVideo(v, (await this.moderationNotes('video', [id])).get(id));
  }

  /** Bog'lanadigan trek/reliz video egasiga tegishli bo'lishi shart (boshqa artist kontentiga ulab bo'lmaydi). */
  private async assertLinks(
    user: AuthUser,
    o: { artistId: string | null; labelId: string | null },
    trackId?: string | null,
    albumId?: string | null,
  ) {
    const ownerWhere = o.labelId
      ? { ownerLabelId: o.labelId }
      : {
          OR: [
            { ownerArtistId: o.artistId! },
            { artists: { some: { artistId: o.artistId!, role: 'primary' as const } } },
          ],
        };
    if (trackId) {
      const t = await this.prisma.track.findFirst({
        where: { id: trackId, deletedAt: null, ...ownerWhere },
        select: { id: true },
      });
      if (!t || !(await this.policy.canContent(user, 'track', trackId, 'view')))
        throw Errors.badRequest('LINK_NOT_ALLOWED', 'Trek sizning katalogingizda emas', {
          trackId,
        });
    }
    if (albumId) {
      const a = await this.prisma.album.findFirst({
        where: { id: albumId, deletedAt: null, ...ownerWhere },
        select: { id: true },
      });
      if (!a || !(await this.policy.canContent(user, 'album', albumId, 'view')))
        throw Errors.badRequest('LINK_NOT_ALLOWED', 'Reliz sizning katalogingizda emas', {
          albumId,
        });
    }
  }

  async createVideo(
    user: AuthUser,
    body: StudioVideoCreate,
    req: FastifyRequest,
  ): Promise<StudioVideo> {
    const o = await this.owner(
      user,
      { mode: body.labelId ? 'label' : 'artist', artistId: body.artistId, labelId: body.labelId },
      true,
    );
    await this.assertLinks(user, o, body.trackId, body.albumId);
    // Leybl videosi: ko'rsatilgan artist leyblga faol bog'langan bo'lishi kerak.
    let primaryArtistId = o.artistId;
    if (o.labelId && body.artistId) {
      const link = await this.prisma.labelArtist.findFirst({
        where: { labelId: o.labelId, artistId: body.artistId, status: 'active' },
        select: { artistId: true },
      });
      if (!link)
        throw Errors.badRequest('LINK_NOT_ALLOWED', "San'atkor leyblga bog'lanmagan", {
          artistId: body.artistId,
        });
      primaryArtistId = body.artistId;
    }
    const youtubeVideoId = body.youtubeUrl ? parseYoutubeId(body.youtubeUrl) : null;
    const id = await this.prisma.$transaction(async (tx) => {
      const original = body.uploadId
        ? await this.uploads.requireUploaded(tx, user.id, body.uploadId, 'video')
        : null;
      const thumb = body.thumbnailUploadId
        ? await this.uploads.requireUploaded(tx, user.id, body.thumbnailUploadId, 'thumbnail')
        : null;
      const v = await tx.video.create({
        data: {
          title: body.title,
          slug: `${slugify(body.title)}-${Date.now().toString(36)}`.toLowerCase().slice(0, 160),
          description: body.description || null,
          type: body.type,
          source: youtubeVideoId ? 'youtube' : 'upload',
          youtubeVideoId,
          originalAssetId: original?.id ?? null,
          thumbnailAssetId: thumb?.id ?? null,
          trackId: body.trackId ?? null,
          albumId: body.albumId ?? null,
          explicit: body.explicit,
          status: 'draft',
          rightsHolderType: o.labelId ? 'label' : 'artist',
          ownerArtistId: o.labelId ? null : o.artistId,
          ownerLabelId: o.labelId,
          uploadedByUserId: user.id,
          releaseAt: body.releaseAt ? new Date(body.releaseAt) : null,
        },
      });
      if (primaryArtistId)
        await tx.videoArtist.create({
          data: { videoId: v.id, artistId: primaryArtistId, role: 'primary' },
        });
      await this.uploads.attach(
        tx,
        [original?.id, thumb?.id].filter((x): x is string => Boolean(x)),
        { type: 'video', id: v.id },
      );
      return v.id;
    });
    await this.log(user, req, 'studio.video.create', 'video', id, {
      source: youtubeVideoId ? 'youtube' : 'upload',
    });
    return this.videoDetail(user, id);
  }

  private async editableVideo(user: AuthUser, id: string) {
    await this.policy.assertContent(user, 'video', id, 'edit');
    const v = await this.prisma.video.findFirst({ where: { id, deletedAt: null } });
    if (!v) throw Errors.notFound('Video topilmadi');
    if (!EDITABLE.includes(v.status))
      throw Errors.conflict(
        'VIDEO_NOT_EDITABLE',
        "Moderatsiyadagi yoki e'lon qilingan videoni tahrirlab bo'lmaydi",
      );
    return v;
  }

  async updateVideo(
    user: AuthUser,
    id: string,
    body: StudioVideoUpdate,
    req: FastifyRequest,
  ): Promise<StudioVideo> {
    const v = await this.editableVideo(user, id);
    await this.assertLinks(
      user,
      { artistId: v.ownerArtistId, labelId: v.ownerLabelId },
      body.trackId,
      body.albumId,
    );
    await this.prisma.$transaction(async (tx) => {
      const data: Prisma.VideoUncheckedUpdateInput = {};
      if (body.title !== undefined) data.title = body.title;
      if (body.description !== undefined) data.description = body.description || null;
      if (body.type !== undefined) data.type = body.type;
      if (body.trackId !== undefined) data.trackId = body.trackId;
      if (body.albumId !== undefined) data.albumId = body.albumId;
      if (body.explicit !== undefined) data.explicit = body.explicit;
      if (body.releaseAt !== undefined)
        data.releaseAt = body.releaseAt ? new Date(body.releaseAt) : null;
      if (body.thumbnailUploadId !== undefined) {
        if (body.thumbnailUploadId) {
          const thumb = await this.uploads.requireUploaded(
            tx,
            user.id,
            body.thumbnailUploadId,
            'thumbnail',
            { type: 'video', id },
          );
          await this.uploads.attach(tx, [thumb.id], { type: 'video', id });
          data.thumbnailAssetId = thumb.id;
        } else data.thumbnailAssetId = null;
      }
      await tx.video.update({ where: { id }, data });
    });
    await this.log(user, req, 'studio.video.update', 'video', id, { fields: Object.keys(body) });
    return this.videoDetail(user, id);
  }

  /** Klip faylini almashtirish — ruxsat yuklash/tahrirlash bilan bir xil; jonli klipda yangi fayl moderatsiyaga tushadi. */
  async replaceVideoFile(
    user: AuthUser,
    id: string,
    body: StudioVideoReplaceFile,
    req: FastifyRequest,
  ): Promise<StudioVideo> {
    await this.policy.assertContent(user, 'video', id, 'edit');
    const r = await this.replacements.replace(user, id, body.uploadId, 'studio');
    await this.log(user, req, 'studio.video.replace_file', 'video', id, {
      ...r,
      assetId: body.uploadId,
    });
    return this.videoDetail(user, id);
  }

  async submitVideo(
    user: AuthUser,
    id: string,
    req: FastifyRequest,
  ): Promise<StudioVideoSubmitResult> {
    const v = await this.editableVideo(user, id);
    if (v.source === 'upload') {
      const a = v.originalAssetId
        ? await this.prisma.mediaAsset.findUnique({
            where: { id: v.originalAssetId },
            select: { status: true },
          })
        : null;
      if (!a || a.status === 'pending_upload')
        throw Errors.badRequest('UPLOAD_NOT_COMPLETE', 'Video fayli yuklanmagan');
      if (a.status === 'failed' || a.status === 'deleted')
        throw Errors.badRequest(
          'VIDEO_PROCESSING_FAILED',
          "Video faylini qayta ishlab bo'lmadi. Boshqa fayl yuklang",
        );
    }
    const item = await this.prisma.$transaction(async (tx) => {
      // Moderator aynan e'lon qilinadigan faylni ko'rishi kerak: yangi fayl tayyor bo'lguncha yuborilmaydi.
      await lockVideo(tx, id);
      const now = await tx.video.findUniqueOrThrow({
        where: { id },
        select: { status: true, metadata: true },
      });
      if (!EDITABLE.includes(now.status))
        throw Errors.conflict('VIDEO_NOT_EDITABLE', "Videoni hozir o'zgartirib bo'lmaydi");
      if (pendingReplacement(now.metadata))
        throw Errors.conflict('VIDEO_REPLACEMENT_PENDING', 'Yangi fayl hali tayyorlanmoqda');
      await tx.video.update({ where: { id }, data: { status: 'in_review' } });
      const snapshot = {
        title: v.title,
        type: v.type,
        source: v.source,
        youtubeVideoId: v.youtubeVideoId,
        trackId: v.trackId,
        albumId: v.albumId,
        explicit: v.explicit,
      };
      const open = await tx.moderationItem.findFirst({
        where: { targetType: 'video', targetId: id, status: { in: [...OPEN_ITEM] } },
      });
      if (open)
        return tx.moderationItem.update({
          where: { id: open.id },
          data: {
            status: 'pending',
            revision: open.revision + 1,
            submittedById: user.id,
            snapshot,
          },
        });
      return tx.moderationItem.create({
        data: {
          targetType: 'video',
          targetId: id,
          submittedById: user.id,
          artistId: v.ownerArtistId,
          labelId: v.ownerLabelId,
          snapshot,
        },
      });
    });
    const jobId = await this.producer.add(
      JOBS.transcodeVideo,
      { videoId: id, moderationItemId: item.id, requestedByUserId: user.id },
      { jobId: `transcode-video-${id}-${item.id}-r${item.revision}` },
    );
    await this.log(user, req, 'studio.video.submit', 'video', id, { moderationItemId: item.id });
    return {
      video: await this.videoDetail(user, id),
      moderationItemId: item.id,
      jobId: jobId ?? null,
    };
  }

  async removeVideo(user: AuthUser, id: string, req: FastifyRequest): Promise<void> {
    await this.policy.assertContent(user, 'video', id, 'delete');
    const v = await this.prisma.video.findFirst({
      where: { id, deletedAt: null },
      select: { status: true },
    });
    if (!v) throw Errors.notFound('Video topilmadi');
    if (!EDITABLE.includes(v.status))
      throw Errors.conflict('VIDEO_NOT_EDITABLE', "Faqat qoralamani o'chirish mumkin");
    await this.prisma.video.update({ where: { id }, data: { deletedAt: new Date() } });
    await this.log(user, req, 'studio.video.delete', 'video', id);
  }

  // ================================================================== ringtonlar

  private async ringtoneFiles(ids: string[]): Promise<Map<string, Map<RingtoneFormat, string>>> {
    const out = new Map<string, Map<RingtoneFormat, string>>();
    if (!ids.length) return out;
    const rows = await this.prisma.mediaAsset.findMany({
      where: {
        kind: 'audio_ringtone',
        status: 'ready',
        deletedAt: null,
        ownerEntityType: 'ringtone',
        ownerEntityId: { in: ids },
      },
      select: { ownerEntityId: true, container: true, storageKey: true },
    });
    for (const r of rows) {
      if (!r.ownerEntityId || !(RINGTONE_FORMATS as readonly string[]).includes(r.container ?? ''))
        continue;
      const m = out.get(r.ownerEntityId) ?? new Map<RingtoneFormat, string>();
      m.set(r.container as RingtoneFormat, r.storageKey);
      out.set(r.ownerEntityId, m);
    }
    return out;
  }

  private toRingtone(
    r: RingtoneRow,
    files: Map<RingtoneFormat, string> | undefined,
    note?: string,
  ): StudioRingtone {
    const formats = RINGTONE_FORMATS.filter((f) => files?.has(f));
    const sourceState = processingOf(r.audio?.status ?? (r.trackId ? 'ready' : null));
    const processing: MediaProcessingState = formats.length
      ? 'ready'
      : sourceState === 'failed'
        ? 'failed'
        : sourceState === 'none'
          ? 'none'
          : 'processing';
    const mp3 = files?.get('mp3');
    return {
      id: r.id,
      title: r.title,
      status: r.status,
      source: r.trackId ? 'track' : 'upload',
      trackId: r.trackId,
      trackTitle: r.track?.title ?? null,
      artistId: r.artistId,
      startMs: r.startMs,
      durationMs: r.durationMs,
      processing,
      formats,
      previewUrl: mp3 ? this.media.signCdnUrl(mp3, this.config.get('MEDIA_URL_TTL_SEC')) : null,
      downloadCount: r.downloadCount,
      moderationNote: note ?? null,
      createdAt: r.createdAt.toISOString(),
    };
  }

  async listRingtones(user: AuthUser, q: StudioMediaScopeQuery): Promise<StudioRingtone[]> {
    const o = await this.owner(user, q, false);
    const where: Prisma.RingtoneWhereInput = o.labelId
      ? { track: { ownerLabelId: o.labelId } }
      : { OR: [{ artistId: o.artistId, trackId: null }, { track: { ownerArtistId: o.artistId } }] };
    const rows = await this.prisma.ringtone.findMany({
      where: { deletedAt: null, ...where },
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: RINGTONE_INCLUDE,
    });
    const [files, notes] = await Promise.all([
      this.ringtoneFiles(rows.map((r) => r.id)),
      this.moderationNotes(
        'ringtone',
        rows.map((r) => r.id),
      ),
    ]);
    return rows.map((r) => this.toRingtone(r, files.get(r.id), notes.get(r.id)));
  }

  /** Rington uchun o'z treklari: audiosi bor, o'chirilmagan (qoralama ham — e'lon qilinganda ringtoni ham chiqadi). */
  async sourceTracks(
    user: AuthUser,
    q: StudioMediaScopeQuery,
  ): Promise<StudioRingtoneSourceTrack[]> {
    const o = await this.owner(user, q, true);
    const rows = await this.prisma.track.findMany({
      where: {
        deletedAt: null,
        audioAssetId: { not: null },
        durationMs: { gt: 0 },
        ...(o.labelId ? { ownerLabelId: o.labelId } : { ownerArtistId: o.artistId }),
      },
      orderBy: { createdAt: 'desc' },
      take: 500,
      select: {
        id: true,
        title: true,
        durationMs: true,
        previewStartMs: true,
        cover: { select: { storageKey: true, bucket: true } },
        releaseTracks: {
          take: 1,
          select: {
            album: {
              select: {
                id: true,
                title: true,
                cover: { select: { storageKey: true, bucket: true } },
              },
            },
          },
        },
      },
    });
    const media = this.config.get('S3_BUCKET_MEDIA');
    const cdn = this.config.get('CDN_PUBLIC_URL');
    return rows.map((t) => {
      const cover = t.cover ?? t.releaseTracks[0]?.album.cover ?? null;
      return {
        id: t.id,
        title: t.title,
        durationMs: t.durationMs,
        previewStartMs: t.previewStartMs,
        coverUrl: cover && cover.bucket === media ? publicMediaUrl(cdn, cover.storageKey) : null,
        albumId: t.releaseTracks[0]?.album.id ?? null,
        albumTitle: t.releaseTracks[0]?.album.title ?? null,
      };
    });
  }

  /** Mavjud ringtonga ruxsat: trek ringtoni — trekni tahrirlash, yuklangan — artist `upload`. */
  private async assertRingtone(user: AuthUser, id: string, write: boolean): Promise<RingtoneRow> {
    const r = await this.prisma.ringtone.findFirst({
      where: { id, deletedAt: null },
      include: RINGTONE_INCLUDE,
    });
    if (!r) throw Errors.notFound('Rington topilmadi');
    const ok = r.trackId
      ? await this.policy.canContent(user, 'track', r.trackId, write ? 'edit' : 'view')
      : r.artistId
        ? await this.policy.canArtist(user, r.artistId, write ? 'upload' : 'view')
        : false;
    if (!ok) throw Errors.notFound('Rington topilmadi');
    return r;
  }

  async ringtoneDetail(user: AuthUser, id: string): Promise<StudioRingtone> {
    const r = await this.assertRingtone(user, id, false);
    const [files, notes] = await Promise.all([
      this.ringtoneFiles([id]),
      this.moderationNotes('ringtone', [id]),
    ]);
    return this.toRingtone(r, files.get(id), notes.get(id));
  }

  /** Kesma vazifasi: yangi jobId (qayta kesishda eski dedup yozuvi to'sib qo'ymasin). */
  private async enqueueRingtone(id: string): Promise<void> {
    await this.producer.add(
      JOBS.generateRingtone,
      { ringtoneId: id },
      { jobId: `ringtone-${id}-${Date.now().toString(36)}` },
    );
  }

  async createRingtone(
    user: AuthUser,
    body: StudioRingtoneCreate,
    req: FastifyRequest,
  ): Promise<StudioRingtone> {
    let artistId: string | null;
    let trackId: string | null = null;
    if (body.trackId) {
      await this.policy.assertContent(user, 'track', body.trackId, 'edit');
      const t = await this.prisma.track.findFirst({
        where: { id: body.trackId, deletedAt: null },
        select: {
          id: true,
          durationMs: true,
          audioAssetId: true,
          ownerArtistId: true,
          artists: {
            where: { role: 'primary' },
            orderBy: { position: 'asc' },
            take: 1,
            select: { artistId: true },
          },
        },
      });
      if (!t) throw Errors.notFound('Trek topilmadi');
      if (!t.audioAssetId || !t.durationMs)
        throw Errors.badRequest('RINGTONE_NO_AUDIO', 'Trekning audiosi hali yuklanmagan');
      if (body.startMs + body.durationMs > t.durationMs)
        throw Errors.badRequest('RINGTONE_OUT_OF_RANGE', "Bo'lak trek davomiyligidan oshadi");
      trackId = t.id;
      artistId = t.ownerArtistId ?? t.artists[0]?.artistId ?? null;
    } else {
      artistId = await this.scope.artistId(user, body.artistId, 'upload');
    }
    const id = await this.prisma.$transaction(async (tx) => {
      const audio = body.uploadId
        ? await this.uploads.requireUploaded(tx, user.id, body.uploadId, 'ringtone')
        : null;
      const r = await tx.ringtone.create({
        data: {
          title: body.title,
          trackId,
          artistId,
          audioAssetId: audio?.id ?? null,
          startMs: body.startMs,
          durationMs: body.durationMs,
          status: 'draft',
          createdByUserId: user.id,
        },
      });
      if (audio) await this.uploads.attach(tx, [audio.id], { type: 'ringtone', id: r.id });
      return r.id;
    });
    await this.enqueueRingtone(id);
    await this.log(user, req, 'studio.ringtone.create', 'ringtone', id, {
      source: trackId ? 'track' : 'upload',
    });
    return this.ringtoneDetail(user, id);
  }

  async updateRingtone(
    user: AuthUser,
    id: string,
    body: StudioRingtoneUpdate,
    req: FastifyRequest,
  ): Promise<StudioRingtone> {
    const r = await this.assertRingtone(user, id, true);
    if (!EDITABLE.includes(r.status))
      throw Errors.conflict(
        'RINGTONE_NOT_EDITABLE',
        "Moderatsiyadagi yoki e'lon qilingan ringtonni tahrirlab bo'lmaydi",
      );
    const startMs = body.startMs ?? r.startMs ?? 0;
    const durationMs = body.durationMs ?? r.durationMs;
    if (r.trackId && (body.startMs !== undefined || body.durationMs !== undefined)) {
      const t = await this.prisma.track.findUnique({
        where: { id: r.trackId },
        select: { durationMs: true },
      });
      if (t && startMs + durationMs > t.durationMs)
        throw Errors.badRequest('RINGTONE_OUT_OF_RANGE', "Bo'lak trek davomiyligidan oshadi");
    }
    const recut = startMs !== r.startMs || durationMs !== r.durationMs;
    await this.prisma.$transaction(async (tx) => {
      await tx.ringtone.update({
        where: { id },
        data: { ...(body.title !== undefined ? { title: body.title } : {}), startMs, durationMs },
      });
      // Kesma o'zgardi: eski fayllar o'chiriladi (fayllarni `stale-uploads-gc` tozalaydi), worker qayta kesadi.
      if (recut)
        await tx.mediaAsset.updateMany({
          where: {
            kind: 'audio_ringtone',
            ownerEntityType: 'ringtone',
            ownerEntityId: id,
            deletedAt: null,
          },
          data: { status: 'deleted', deletedAt: new Date() },
        });
    });
    if (recut) await this.enqueueRingtone(id);
    await this.log(user, req, 'studio.ringtone.update', 'ringtone', id, {
      fields: Object.keys(body),
    });
    return this.ringtoneDetail(user, id);
  }

  async submitRingtone(
    user: AuthUser,
    id: string,
    req: FastifyRequest,
  ): Promise<StudioRingtoneSubmitResult> {
    const r = await this.assertRingtone(user, id, true);
    if (!EDITABLE.includes(r.status))
      throw Errors.conflict(
        'RINGTONE_NOT_EDITABLE',
        "Rington allaqachon moderatsiyada yoki e'lon qilingan",
      );
    const files = (await this.ringtoneFiles([id])).get(id);
    if (!files?.size)
      throw Errors.badRequest(
        'RINGTONE_NOT_READY',
        "Rington fayli hali tayyor emas. Birozdan keyin qayta urinib ko'ring",
      );
    const item = await this.prisma.$transaction(async (tx) => {
      await tx.ringtone.update({ where: { id }, data: { status: 'in_review' } });
      const snapshot = {
        title: r.title,
        trackId: r.trackId,
        startMs: r.startMs,
        durationMs: r.durationMs,
      };
      const open = await tx.moderationItem.findFirst({
        where: { targetType: 'ringtone', targetId: id, status: { in: [...OPEN_ITEM] } },
      });
      if (open)
        return tx.moderationItem.update({
          where: { id: open.id },
          data: {
            status: 'pending',
            revision: open.revision + 1,
            submittedById: user.id,
            snapshot,
          },
        });
      return tx.moderationItem.create({
        data: {
          targetType: 'ringtone',
          targetId: id,
          submittedById: user.id,
          artistId: r.artistId,
          labelId: r.track?.ownerLabelId ?? null,
          snapshot,
        },
      });
    });
    await this.log(user, req, 'studio.ringtone.submit', 'ringtone', id, {
      moderationItemId: item.id,
    });
    return { ringtone: await this.ringtoneDetail(user, id), moderationItemId: item.id };
  }

  async removeRingtone(user: AuthUser, id: string, req: FastifyRequest): Promise<void> {
    const r = await this.assertRingtone(user, id, true);
    if (!EDITABLE.includes(r.status))
      throw Errors.conflict('RINGTONE_NOT_EDITABLE', "Faqat qoralamani o'chirish mumkin");
    await this.prisma.ringtone.update({ where: { id }, data: { deletedAt: new Date() } });
    await this.log(user, req, 'studio.ringtone.delete', 'ringtone', id);
  }
}
