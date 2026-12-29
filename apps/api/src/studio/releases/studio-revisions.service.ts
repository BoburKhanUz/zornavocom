import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { Revision } from '@zornavo/shared';
import type { FastifyRequest } from 'fastify';
import type { z } from 'zod';
import type {
  albumRevisionCreateSchema,
  studioTakedownRequestSchema,
  trackRevisionCreateSchema,
} from '@zornavo/shared';
import { AuditService } from '../../audit/audit.service';
import { assertFeaturedArtists } from '../../catalog/featured-artists';
import { Errors } from '../../common/errors/app-exception';
import { requestMeta } from '../../common/http/request-meta';
import type { AuthUser } from '../../common/security/auth-user';
import { PolicyService } from '../../policy/policy.service';
import { PrismaService } from '../../prisma/prisma.service';
import { StudioQueueService } from '../common/studio-queue.service';
import { StudioUploadsService } from '../uploads/studio-uploads.service';
import { LIVE, normIsrc } from './studio-releases.service';

const OPEN_ITEM = ['pending', 'in_review', 'escalated', 'changes_requested'] as const;
type AlbumRevisionInput = z.infer<typeof albumRevisionCreateSchema>;
type TrackRevisionInput = z.infer<typeof trackRevisionCreateSchema>;
type TakedownInput = z.infer<typeof studioTakedownRequestSchema>;

/**
 * E'lon qilingan kontentni tahrirlash: o'zgarish album_revisions / track_revisions qatori + moderatsiya elementi.
 * Moderator tasdiqlagach admin tomoni revisionni qo'llaydi (status → applied). Yangi revision oldingi kutilayotganini
 * `superseded` qiladi. Olib tashlash so'rovi — moderatsiya elementi (snapshot.request = 'takedown').
 */
@Injectable()
export class StudioRevisionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: PolicyService,
    private readonly uploads: StudioUploadsService,
    private readonly queue: StudioQueueService,
    private readonly audit: AuditService,
  ) {}

  private async log(
    user: AuthUser,
    req: FastifyRequest,
    action: string,
    entityType: string,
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

  private async cancelOpenItems(tx: Prisma.TransactionClient, itemIds: (string | null)[]) {
    const ids = itemIds.filter((x): x is string => Boolean(x));
    if (ids.length)
      await tx.moderationItem.updateMany({
        where: { id: { in: ids }, status: { in: [...OPEN_ITEM] } },
        data: { status: 'cancelled', resolvedAt: new Date() },
      });
  }

  async createAlbumRevision(
    user: AuthUser,
    albumId: string,
    body: AlbumRevisionInput,
    req: FastifyRequest,
  ): Promise<Revision> {
    await this.policy.assertContent(user, 'album', albumId, 'edit');
    const rev = await this.prisma.$transaction(async (tx) => {
      const album = await tx.album.findFirst({
        where: { id: albumId, deletedAt: null },
        include: { releaseTracks: true },
      });
      if (!album) throw Errors.notFound('Reliz topilmadi');
      if (!LIVE.includes(album.status))
        throw Errors.conflict(
          'RELEASE_NOT_LIVE',
          "Revision faqat e'lon qilingan relizga. Qoralamani to'g'ridan-to'g'ri tahrirlang",
        );
      if (body.trackOrder) {
        const cur = album.releaseTracks.map((r) => r.trackId);
        if (
          body.trackOrder.length !== cur.length ||
          new Set(body.trackOrder).size !== cur.length ||
          cur.some((c) => !body.trackOrder!.includes(c))
        ) {
          throw Errors.badRequest(
            'TRACK_ORDER_MISMATCH',
            'Tartib relizdagi treklar bilan mos emas',
          );
        }
      }
      if (body.genreId && !(await tx.genre.count({ where: { id: body.genreId, isActive: true } })))
        throw Errors.badRequest('GENRE_NOT_FOUND', 'Janr topilmadi');
      if (body.coverUploadId)
        await this.uploads.requireUploaded(tx, user.id, body.coverUploadId, 'cover');
      const pending = await tx.albumRevision.findMany({
        where: { entityId: albumId, status: { in: ['draft', 'pending_review'] } },
      });
      await tx.albumRevision.updateMany({
        where: { id: { in: pending.map((p) => p.id) } },
        data: { status: 'superseded' },
      });
      await this.cancelOpenItems(
        tx,
        pending.map((p) => p.moderationItemId),
      );
      const last = await tx.albumRevision.aggregate({
        where: { entityId: albumId },
        _max: { revision: true },
      });
      const { coverUploadId, ...payload } = body;
      const item = await tx.moderationItem.create({
        data: {
          targetType: 'album_revision',
          targetId: albumId,
          submittedById: user.id,
          artistId: album.ownerArtistId,
          labelId: album.ownerLabelId,
          snapshot: {
            albumId,
            changes: payload,
            coverUploadId: coverUploadId ?? null,
          } as Prisma.InputJsonValue,
        },
      });
      const created = await tx.albumRevision.create({
        data: {
          entityId: albumId,
          revision: (last._max.revision ?? 0) + 1,
          payload: payload as Prisma.InputJsonValue,
          coverAssetId: coverUploadId ?? null,
          status: 'pending_review',
          moderationItemId: item.id,
          createdByUserId: user.id,
        },
      });
      await tx.moderationItem.update({ where: { id: item.id }, data: { targetId: created.id } });
      if (coverUploadId)
        await this.uploads.attach(tx, [coverUploadId], { type: 'album_revision', id: created.id });
      return created;
    });
    await this.log(user, req, 'studio.release.revision.create', 'album', albumId, {
      revisionId: rev.id,
      fields: Object.keys(body),
    });
    return {
      id: rev.id,
      entityType: 'album',
      entityId: albumId,
      revision: rev.revision,
      status: rev.status,
      moderationItemId: rev.moderationItemId,
      createdAt: rev.createdAt.toISOString(),
    };
  }

  async createTrackRevision(
    user: AuthUser,
    trackId: string,
    body: TrackRevisionInput,
    req: FastifyRequest,
  ): Promise<Revision> {
    await this.policy.assertContent(user, 'track', trackId, 'edit');
    const rev = await this.prisma.$transaction(async (tx) => {
      const track = await tx.track.findFirst({ where: { id: trackId, deletedAt: null } });
      if (!track) throw Errors.notFound('Trek topilmadi');
      if (!LIVE.includes(track.status))
        throw Errors.conflict('TRACK_NOT_LIVE', "Revision faqat e'lon qilingan trekka");
      if (body.audioUploadId)
        await this.uploads.requireUploaded(tx, user.id, body.audioUploadId, 'audio');
      if (body.coverUploadId)
        await this.uploads.requireUploaded(tx, user.id, body.coverUploadId, 'cover');
      if (body.featuredArtistIds) {
        const now = await tx.trackArtist.findMany({ where: { trackId } });
        if (now.some((a) => a.role !== 'featured' && body.featuredArtistIds!.includes(a.artistId)))
          throw Errors.badRequest('FEATURED_IS_PRIMARY', "Asosiy artist ishtirokchi bo'la olmaydi");
        await assertFeaturedArtists(
          tx,
          body.featuredArtistIds,
          now.map((a) => a.artistId),
          (id) => this.policy.canArtist(user, id, 'view'),
        );
      }
      const pending = await tx.trackRevision.findMany({
        where: { entityId: trackId, status: { in: ['draft', 'pending_review'] } },
      });
      await tx.trackRevision.updateMany({
        where: { id: { in: pending.map((p) => p.id) } },
        data: { status: 'superseded' },
      });
      await this.cancelOpenItems(
        tx,
        pending.map((p) => p.moderationItemId),
      );
      const last = await tx.trackRevision.aggregate({
        where: { entityId: trackId },
        _max: { revision: true },
      });
      const { audioUploadId, coverUploadId, ...rest } = body;
      const payload = {
        ...rest,
        ...(rest.isrc !== undefined ? { isrc: normIsrc(rest.isrc) } : {}),
        ...(rest.featuredArtistIds
          ? { featuredArtistIds: [...new Set(rest.featuredArtistIds)] }
          : {}),
      };
      const item = await tx.moderationItem.create({
        data: {
          targetType: 'track_revision',
          targetId: trackId,
          submittedById: user.id,
          artistId: track.ownerArtistId,
          labelId: track.ownerLabelId,
          snapshot: {
            trackId,
            changes: payload,
            audioUploadId: audioUploadId ?? null,
            coverUploadId: coverUploadId ?? null,
          } as Prisma.InputJsonValue,
        },
      });
      const created = await tx.trackRevision.create({
        data: {
          entityId: trackId,
          revision: (last._max.revision ?? 0) + 1,
          payload: payload as Prisma.InputJsonValue,
          audioAssetId: audioUploadId ?? null,
          coverAssetId: coverUploadId ?? null,
          status: 'pending_review',
          moderationItemId: item.id,
          createdByUserId: user.id,
        },
      });
      await tx.moderationItem.update({ where: { id: item.id }, data: { targetId: created.id } });
      await this.uploads.attach(
        tx,
        [audioUploadId, coverUploadId].filter((x): x is string => Boolean(x)),
        { type: 'track_revision', id: created.id },
      );
      return created;
    });
    if (rev.audioAssetId) {
      await this.queue.media(
        {
          type: 'transcode-track-revision',
          revisionId: rev.id,
          trackId,
          assetId: rev.audioAssetId,
          requestedByUserId: user.id,
        },
        `transcode-revision-${rev.id}`,
      );
    }
    await this.log(user, req, 'studio.release.track.revision.create', 'track', trackId, {
      revisionId: rev.id,
      fields: Object.keys(body),
    });
    return {
      id: rev.id,
      entityType: 'track',
      entityId: trackId,
      revision: rev.revision,
      status: rev.status,
      moderationItemId: rev.moderationItemId,
      createdAt: rev.createdAt.toISOString(),
    };
  }

  async listRevisions(user: AuthUser, albumId: string): Promise<Revision[]> {
    await this.policy.assertContent(user, 'album', albumId, 'view');
    const album = await this.prisma.album.findFirstOrThrow({
      where: { id: albumId },
      include: { releaseTracks: { select: { trackId: true } } },
    });
    const [a, t] = await Promise.all([
      this.prisma.albumRevision.findMany({
        where: { entityId: albumId },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
      this.prisma.trackRevision.findMany({
        where: { entityId: { in: album.releaseTracks.map((r) => r.trackId) } },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    ]);
    return [
      ...a.map((r) => ({
        id: r.id,
        entityType: 'album' as const,
        entityId: r.entityId,
        revision: r.revision,
        status: r.status,
        moderationItemId: r.moderationItemId,
        createdAt: r.createdAt.toISOString(),
      })),
      ...t.map((r) => ({
        id: r.id,
        entityType: 'track' as const,
        entityId: r.entityId,
        revision: r.revision,
        status: r.status,
        moderationItemId: r.moderationItemId,
        createdAt: r.createdAt.toISOString(),
      })),
    ].sort((x, y) => y.createdAt.localeCompare(x.createdAt));
  }

  async requestTakedown(user: AuthUser, albumId: string, body: TakedownInput, req: FastifyRequest) {
    await this.policy.assertContent(user, 'album', albumId, 'delete');
    const album = await this.prisma.album.findFirst({ where: { id: albumId, deletedAt: null } });
    if (!album) throw Errors.notFound('Reliz topilmadi');
    if (!LIVE.includes(album.status))
      throw Errors.conflict(
        'RELEASE_NOT_LIVE',
        "Faqat e'lon qilingan yoki rejalashtirilgan relizni olib tashlash mumkin",
      );
    // Bitta ob'ektga bitta ochiq moderatsiya elementi (DB partial unique).
    const open = await this.prisma.moderationItem.findFirst({
      where: { targetType: 'album', targetId: albumId, status: { in: [...OPEN_ITEM] } },
    });
    if (open) {
      const isTakedown = (open.snapshot as { request?: string } | null)?.request === 'takedown';
      throw Errors.conflict(
        isTakedown ? 'TAKEDOWN_ALREADY_REQUESTED' : 'MODERATION_PENDING',
        isTakedown
          ? "Olib tashlash so'rovi allaqachon yuborilgan"
          : "Reliz bo'yicha moderatsiya davom etmoqda",
      );
    }
    const item = await this.prisma.moderationItem.create({
      data: {
        targetType: 'album',
        targetId: albumId,
        priority: 5,
        submittedById: user.id,
        artistId: album.ownerArtistId,
        labelId: album.ownerLabelId,
        snapshot: { request: 'takedown', reason: body.reason, note: body.note },
      },
    });
    await this.log(user, req, 'studio.release.takedown.request', 'album', albumId, {
      reason: body.reason,
      moderationItemId: item.id,
    });
    return { moderationItemId: item.id, status: 'pending' as const };
  }
}
