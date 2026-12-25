import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { StudioFanComment } from '@zornavo/shared';
import type { FastifyRequest } from 'fastify';
import { AuditService } from '../../audit/audit.service';
import { Errors } from '../../common/errors/app-exception';
import { requestMeta } from '../../common/http/request-meta';
import type { AuthUser } from '../../common/security/auth-user';
import { NotificationsService } from '../../notifications/notifications.service';
import { PrismaService } from '../../prisma/prisma.service';
import { StudioUploadsService } from '../uploads/studio-uploads.service';

type Action = 'hide' | 'unhide' | 'pin' | 'unpin';

/**
 * Artistning o'z treklaridagi fan izohlari: ro'yxat, javob (artist nomidan), yashirish/ko'rsatish, mahkamlash.
 * Faqat artist a'zolari (leybl xodimlari artist nomidan javob bermaydi). Moderator o'chirgan (removed) izohni
 * artist qayta ochmaydi.
 */
@Injectable()
export class StudioCommentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly uploads: StudioUploadsService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  async assertArtistMember(user: AuthUser, artistId: string) {
    if (!(await this.prisma.artistMember.count({ where: { artistId, userId: user.id } })))
      throw Errors.notFound('Artist topilmadi');
  }

  private trackFilter(artistId: string): Prisma.TrackWhereInput {
    return { deletedAt: null, artists: { some: { artistId, role: 'primary' } } };
  }

  async list(
    user: AuthUser,
    artistId: string,
    q: {
      status?: StudioFanComment['status'];
      trackId?: string;
      unanswered?: boolean;
      cursor?: string;
      limit: number;
    },
  ) {
    await this.assertArtistMember(user, artistId);
    const where: Prisma.CommentWhereInput = {
      parentId: null,
      deletedAt: null,
      trackId: q.trackId ?? { not: null },
      track: this.trackFilter(artistId),
      status: q.status ?? { in: ['published', 'hidden'] },
      ...(q.unanswered ? { replies: { none: { asArtistId: artistId, deletedAt: null } } } : {}),
    };
    const rows = await this.prisma.comment.findMany({
      where,
      include: {
        track: { select: { title: true } },
        user: {
          select: {
            displayName: true,
            avatar: { select: { bucket: true, storageKey: true, status: true } },
          },
        },
        replies: {
          where: { asArtistId: artistId, deletedAt: null },
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { body: true, createdAt: true },
        },
      },
      orderBy: [{ isPinned: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      take: q.limit + 1,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
    });
    const page = rows.slice(0, q.limit);
    const items: StudioFanComment[] = [];
    for (const c of page) {
      items.push({
        id: c.id,
        trackId: c.trackId!,
        trackTitle: c.track?.title ?? '',
        authorName: c.user.displayName ?? 'Tinglovchi',
        authorAvatarUrl: await this.uploads.previewUrl(c.user.avatar),
        body: c.body,
        createdAt: c.createdAt.toISOString(),
        likes: c.likeCount,
        reply: c.replies[0]
          ? { body: c.replies[0].body, createdAt: c.replies[0].createdAt.toISOString() }
          : null,
        status: c.status,
        isPinned: c.isPinned,
        replyCount: c.replyCount,
      });
    }
    return { items, nextCursor: rows.length > q.limit ? page[page.length - 1].id : null };
  }

  private async loadOwn(artistId: string, id: string) {
    const c = await this.prisma.comment.findFirst({
      where: { id, deletedAt: null, parentId: null, track: this.trackFilter(artistId) },
    });
    if (!c) throw Errors.notFound('Izoh topilmadi');
    return c;
  }

  private async one(artistId: string, id: string): Promise<StudioFanComment> {
    const full = await this.prisma.comment.findUniqueOrThrow({
      where: { id },
      include: {
        track: { select: { title: true } },
        user: {
          select: {
            displayName: true,
            avatar: { select: { bucket: true, storageKey: true, status: true } },
          },
        },
        replies: {
          where: { asArtistId: artistId, deletedAt: null },
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { body: true, createdAt: true },
        },
      },
    });
    return {
      id: full.id,
      trackId: full.trackId!,
      trackTitle: full.track?.title ?? '',
      authorName: full.user.displayName ?? 'Tinglovchi',
      authorAvatarUrl: await this.uploads.previewUrl(full.user.avatar),
      body: full.body,
      createdAt: full.createdAt.toISOString(),
      likes: full.likeCount,
      reply: full.replies[0]
        ? { body: full.replies[0].body, createdAt: full.replies[0].createdAt.toISOString() }
        : null,
      status: full.status,
      isPinned: full.isPinned,
      replyCount: full.replyCount,
    };
  }

  async reply(
    user: AuthUser,
    artistId: string,
    id: string,
    body: string,
    req: FastifyRequest,
  ): Promise<StudioFanComment> {
    await this.assertArtistMember(user, artistId);
    const c = await this.loadOwn(artistId, id);
    if (c.status === 'removed')
      throw Errors.conflict('COMMENT_REMOVED', "Izoh moderator tomonidan o'chirilgan");
    const reply = await this.prisma.$transaction(async (tx) => {
      const r = await tx.comment.create({
        data: {
          userId: user.id,
          trackId: c.trackId,
          parentId: c.id,
          rootId: c.rootId ?? c.id,
          asArtistId: artistId,
          body,
        },
      });
      await tx.comment.update({ where: { id: c.id }, data: { replyCount: { increment: 1 } } });
      return r;
    });
    // Fanga xuddi tinglovchi ilovasidagi javobdagidek `comment_reply` bildirishnomasi (avval studiya javobi jim edi).
    if (c.userId !== user.id && c.trackId) {
      const [artist, track] = await Promise.all([
        this.prisma.artist.findUnique({ where: { id: artistId }, select: { name: true } }),
        this.prisma.track.findUnique({ where: { id: c.trackId }, select: { title: true } }),
      ]);
      await this.notifications.notify(c.userId, {
        type: 'comment_reply',
        titleKey: 'notifications.comment_reply',
        params: { actorName: artist?.name ?? '', trackTitle: track?.title ?? '' },
        data: { trackId: c.trackId, commentId: reply.id, parentId: c.id },
      });
    }
    const m = requestMeta(req);
    await this.audit.log({
      actorUserId: user.id,
      action: 'studio.comment.reply',
      entityType: 'comment',
      entityId: reply.id,
      meta: { parentId: c.id, artistId },
      ip: m.ip,
      userAgent: m.userAgent,
      requestId: m.requestId,
    });
    return this.one(artistId, c.id);
  }

  async moderate(
    user: AuthUser,
    artistId: string,
    id: string,
    action: Action,
    req: FastifyRequest,
  ): Promise<StudioFanComment> {
    await this.assertArtistMember(user, artistId);
    const c = await this.loadOwn(artistId, id);
    if (c.status === 'removed' || c.status === 'pending')
      throw Errors.conflict('COMMENT_NOT_MODERATABLE', "Bu izoh holatini o'zgartirib bo'lmaydi");
    await this.prisma.$transaction(async (tx) => {
      if (action === 'hide')
        await tx.comment.update({ where: { id }, data: { status: 'hidden', isPinned: false } });
      if (action === 'unhide')
        await tx.comment.update({ where: { id }, data: { status: 'published' } });
      if (action === 'pin') {
        if (c.status !== 'published')
          throw Errors.conflict(
            'COMMENT_NOT_MODERATABLE',
            "Yashirilgan izohni mahkamlab bo'lmaydi",
          );
        // Trekda bitta mahkamlangan izoh.
        await tx.comment.updateMany({
          where: { trackId: c.trackId, isPinned: true, id: { not: id } },
          data: { isPinned: false },
        });
        await tx.comment.update({ where: { id }, data: { isPinned: true } });
      }
      if (action === 'unpin') await tx.comment.update({ where: { id }, data: { isPinned: false } });
    });
    const m = requestMeta(req);
    await this.audit.log({
      actorUserId: user.id,
      action: `studio.comment.${action}`,
      entityType: 'comment',
      entityId: id,
      meta: { artistId, trackId: c.trackId },
      ip: m.ip,
      userAgent: m.userAgent,
      requestId: m.requestId,
    });
    return this.one(artistId, id);
  }
}
