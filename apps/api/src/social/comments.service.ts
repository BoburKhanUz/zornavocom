import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { CommentView, CreateComment, ReportInput } from '@zornavo/shared';
import type Redis from 'ioredis';
import { ARTIST_SELECT, CatalogService, visibleTrack } from '../catalog/catalog.service';
import { AppException, Errors } from '../common/errors/app-exception';
import { publicMediaUrl } from '../common/http/media-url';
import type { AuthUser } from '../common/security/auth-user';
import { AppConfig } from '../config/app-config.service';
import { decodeCursor, pageOf } from '../library/cursor';
import { NotificationsService } from '../notifications/notifications.service';
import { PolicyService } from '../policy/policy.service';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS } from '../redis/redis.module';
import { SettingsService } from '../settings/settings.service';
import { checkProfanity } from './profanity';

const COMMENT_INCLUDE = {
  user: { select: { id: true, displayName: true, avatar: { select: { storageKey: true } } } },
  asArtist: { select: ARTIST_SELECT },
} satisfies Prisma.CommentInclude;
type CommentRow = Prisma.CommentGetPayload<{ include: typeof COMMENT_INCLUDE }>;

/**
 * Trek izohlari. Ko'rinadi: `published` (hammaga) va `pending` (faqat muallifga). Yaratish: ban (`comments`/`full`),
 * soatlik limit (`comment_rate_limit_per_hour`, Redis), so'kinish filtri (`comment_blocked_words` →
 * `comment_profanity_action`), oldindan moderatsiya (`comment_premoderation`) — `pending` izoh moderatsiya
 * navbatiga tushadi. Artist nomidan javob: foydalanuvchi artist kabineti a'zosi va artist trekda ishtirokchi.
 *
 * DB: izoh trek yoki videoga tegishli (`comments_target_check`); albom izohlari sxemada yo'q.
 */
@Injectable()
export class CommentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly policy: PolicyService,
    private readonly notifications: NotificationsService,
    private readonly catalog: CatalogService,
    private readonly config: AppConfig,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  private toView(c: CommentRow, viewerId: string | undefined, liked: Set<string>): CommentView {
    return {
      id: c.id,
      body: c.body,
      timestampMs: c.timestampMs,
      parentId: c.parentId,
      rootId: c.rootId,
      user: {
        id: c.user.id,
        displayName: c.user.displayName,
        avatarUrl: publicMediaUrl(this.config.get('CDN_PUBLIC_URL'), c.user.avatar?.storageKey),
      },
      isArtistReply: Boolean(c.asArtist),
      artist: c.asArtist ? this.catalog.toArtist(c.asArtist) : null,
      likeCount: c.likeCount,
      replyCount: c.replyCount,
      liked: liked.has(c.id),
      isOwn: c.userId === viewerId,
      isPinned: c.isPinned,
      status: c.status === 'pending' ? 'pending' : 'published',
      createdAt: c.createdAt.toISOString(),
      editedAt: c.editedAt?.toISOString() ?? null,
    };
  }

  private visibleTo(viewerId: string | undefined): Prisma.CommentWhereInput {
    return {
      deletedAt: null,
      OR: [
        { status: 'published' },
        ...(viewerId ? [{ status: 'pending' as const, userId: viewerId }] : []),
      ],
    };
  }

  private async page(
    where: Prisma.CommentWhereInput,
    viewerId: string | undefined,
    q: { cursor?: string; limit: number },
    dir: 'asc' | 'desc',
  ) {
    const c = decodeCursor(q.cursor);
    const cmp = dir === 'desc' ? 'lt' : 'gt';
    const rows = await this.prisma.comment.findMany({
      where: {
        AND: [
          where,
          this.visibleTo(viewerId),
          ...(c
            ? [{ OR: [{ createdAt: { [cmp]: c.t } }, { createdAt: c.t, id: { [cmp]: c.id } }] }]
            : []),
        ],
      },
      orderBy: [{ createdAt: dir }, { id: dir }],
      take: q.limit + 1,
      include: COMMENT_INCLUDE,
    });
    const page = pageOf(rows, q.limit, (r) => ({ t: r.createdAt, id: r.id }));
    const liked = viewerId
      ? new Set(
          (
            await this.prisma.commentLike.findMany({
              where: { userId: viewerId, commentId: { in: page.rows.map((r) => r.id) } },
              select: { commentId: true },
            })
          ).map((x) => x.commentId),
        )
      : new Set<string>();
    return {
      items: page.rows.map((r) => this.toView(r, viewerId, liked)),
      nextCursor: page.nextCursor,
    };
  }

  private async track(trackId: string) {
    const t = await this.prisma.track.findFirst({
      where: { id: trackId, ...visibleTrack(false) },
      select: {
        id: true,
        title: true,
        commentsEnabled: true,
        artists: { select: { artistId: true } },
      },
    });
    if (!t) throw Errors.notFound('Trek topilmadi');
    return t;
  }

  async listForTrack(
    trackId: string,
    viewerId: string | undefined,
    q: { cursor?: string; limit: number },
  ) {
    await this.track(trackId);
    return this.page({ trackId, parentId: null }, viewerId, q, 'desc');
  }

  async replies(
    commentId: string,
    viewerId: string | undefined,
    q: { cursor?: string; limit: number },
  ) {
    const root = await this.prisma.comment.findFirst({
      where: { id: commentId, ...this.visibleTo(viewerId) },
      select: { id: true },
    });
    if (!root) throw Errors.notFound('Izoh topilmadi');
    return this.page({ rootId: commentId }, viewerId, q, 'asc');
  }

  private async assertNotBanned(userId: string) {
    const ban = await this.prisma.userBan.findFirst({
      where: {
        userId,
        scope: { in: ['comments', 'full'] },
        liftedAt: null,
        OR: [{ until: null }, { until: { gt: new Date() } }],
      },
      select: { id: true },
    });
    if (ban) throw Errors.forbidden('Izoh yozish cheklangan', 'COMMENTS_BANNED');
  }

  private async rateLimit(userId: string) {
    const limit = await this.settings.get('comment_rate_limit_per_hour');
    const key = `comments:v1:rate:${userId}:${Math.floor(Date.now() / 3600_000)}`;
    const [[, n]] = (await this.redis.multi().incr(key).expire(key, 3600).exec()) as [
      [unknown, number],
      unknown,
    ];
    if (n > limit)
      throw Errors.tooManyRequests(
        3600 - Math.floor((Date.now() / 1000) % 3600),
        'COMMENT_RATE_LIMIT',
        "Juda ko'p izoh. Keyinroq urinib ko'ring",
      );
  }

  async create(user: AuthUser, trackId: string, input: CreateComment): Promise<CommentView> {
    await this.assertNotBanned(user.id);
    const track = await this.track(trackId);
    if (!track.commentsEnabled)
      throw Errors.forbidden("Bu trekda izohlar o'chirilgan", 'COMMENTS_DISABLED');

    let parent: { id: string; rootId: string | null; userId: string } | null = null;
    if (input.parentId) {
      parent = await this.prisma.comment.findFirst({
        where: { id: input.parentId, trackId, status: 'published', deletedAt: null },
        select: { id: true, rootId: true, userId: true },
      });
      if (!parent) throw Errors.notFound('Javob berilayotgan izoh topilmadi');
    }
    if (input.asArtistId) {
      // Kabinet a'zosi (owner/manager yoki leybl menejeri) — aks holda 404 (PolicyService).
      await this.policy.assertArtist(user, input.asArtistId, 'edit_profile');
      if (!track.artists.some((a) => a.artistId === input.asArtistId))
        throw Errors.forbidden('Artist bu trekda ishtirok etmagan', 'ARTIST_NOT_ON_TRACK');
    }
    await this.rateLimit(user.id);

    const [blocked, action, premoderation] = await Promise.all([
      this.settings.get('comment_blocked_words'),
      this.settings.get('comment_profanity_action'),
      this.settings.get('comment_premoderation'),
    ]);
    const prof = checkProfanity(input.body, blocked);
    if (prof.matched.length && action === 'reject') {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'COMMENT_PROFANITY',
        "Izohda taqiqlangan so'zlar bor",
      );
    }
    const pending = premoderation || prof.matched.length > 0;

    const created = await this.prisma.$transaction(async (tx) => {
      const c = await tx.comment.create({
        data: {
          userId: user.id,
          trackId,
          parentId: parent?.id ?? null,
          rootId: parent ? (parent.rootId ?? parent.id) : null,
          asArtistId: input.asArtistId ?? null,
          body: input.body,
          timestampMs: input.timestampMs ?? null,
          status: pending ? 'pending' : 'published',
          toxicityScore: prof.score ? new Prisma.Decimal(prof.score.toFixed(3)) : null,
        },
        include: COMMENT_INCLUDE,
      });
      if (!pending) {
        await tx.track.update({ where: { id: trackId }, data: { commentCount: { increment: 1 } } });
        if (parent)
          await tx.comment.update({
            where: { id: parent.id },
            data: { replyCount: { increment: 1 } },
          });
      } else {
        await tx.moderationItem.create({
          data: {
            targetType: 'comment',
            targetId: c.id,
            submittedById: user.id,
            snapshot: { body: input.body, trackId },
            autoChecks: { profanity: prof.matched, premoderation },
          },
        });
      }
      return c;
    });

    if (!pending && parent && parent.userId !== user.id) {
      await this.notifications.notify(parent.userId, {
        type: 'comment_reply',
        titleKey: 'notifications.comment_reply',
        params: {
          actorName: created.asArtist?.name ?? created.user.displayName,
          trackTitle: track.title,
        },
        data: { trackId, commentId: created.id, parentId: parent.id },
      });
    }
    return this.toView(created, user.id, new Set());
  }

  /** O'z izohini o'chirish (yumshoq). Begona izoh — 404. */
  async remove(userId: string, id: string): Promise<{ deleted: true }> {
    const c = await this.prisma.comment.findFirst({
      where: { id, userId, deletedAt: null },
      select: { id: true, status: true, trackId: true, parentId: true },
    });
    if (!c) throw Errors.notFound('Izoh topilmadi');
    await this.prisma.$transaction(async (tx) => {
      await tx.comment.update({
        where: { id },
        data: { deletedAt: new Date(), status: 'removed' },
      });
      if (c.status === 'published') {
        if (c.trackId)
          await tx.$executeRaw`UPDATE tracks SET comment_count = GREATEST(comment_count - 1, 0) WHERE id = ${c.trackId}::uuid`;
        if (c.parentId)
          await tx.$executeRaw`UPDATE comments SET reply_count = GREATEST(reply_count - 1, 0) WHERE id = ${c.parentId}::uuid`;
      }
    });
    return { deleted: true };
  }

  async like(
    userId: string,
    id: string,
    like: boolean,
  ): Promise<{ active: boolean; count: number }> {
    const c = await this.prisma.comment.findFirst({
      where: { id, status: 'published', deletedAt: null },
      select: { id: true, likeCount: true },
    });
    if (!c) throw Errors.notFound('Izoh topilmadi');
    const count = await this.prisma.$transaction(async (tx) => {
      const n = like
        ? (
            await tx.commentLike.createMany({
              data: [{ userId, commentId: id }],
              skipDuplicates: true,
            })
          ).count
        : (await tx.commentLike.deleteMany({ where: { userId, commentId: id } })).count;
      if (!n) return c.likeCount;
      return (
        await tx.comment.update({
          where: { id },
          data: { likeCount: { increment: like ? n : -n } },
          select: { likeCount: true },
        })
      ).likeCount;
    });
    return { active: like, count: Math.max(0, count) };
  }

  /** Shikoyat: bitta foydalanuvchi bitta izohga bitta ochiq shikoyat; ochiq moderatsiya elementi bo'lmasa yaratiladi. */
  async report(
    userId: string,
    id: string,
    input: ReportInput,
  ): Promise<{ reportId: string; created: boolean }> {
    const c = await this.prisma.comment.findFirst({
      where: { id, deletedAt: null, status: { in: ['published', 'pending'] } },
      select: { id: true, body: true, trackId: true },
    });
    if (!c) throw Errors.notFound('Izoh topilmadi');
    const open = await this.prisma.report.findFirst({
      where: {
        reporterUserId: userId,
        targetType: 'comment',
        targetId: id,
        status: { in: ['open', 'in_review'] },
      },
      select: { id: true },
    });
    if (open) return { reportId: open.id, created: false };
    let item = await this.prisma.moderationItem.findFirst({
      where: {
        targetType: 'comment',
        targetId: id,
        status: { in: ['pending', 'in_review', 'escalated', 'changes_requested'] },
      },
      select: { id: true },
    });
    if (!item) {
      try {
        item = await this.prisma.moderationItem.create({
          data: {
            targetType: 'comment',
            targetId: id,
            submittedById: userId,
            snapshot: { body: c.body, trackId: c.trackId },
            autoChecks: { reported: true },
          },
          select: { id: true },
        });
      } catch (e) {
        if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e;
        item = await this.prisma.moderationItem.findFirst({
          where: {
            targetType: 'comment',
            targetId: id,
            status: { in: ['pending', 'in_review', 'escalated', 'changes_requested'] },
          },
          select: { id: true },
        });
      }
    }
    const r = await this.prisma.report.create({
      data: {
        reporterUserId: userId,
        targetType: 'comment',
        targetId: id,
        reason: input.reason,
        details: input.details ?? null,
        moderationItemId: item?.id ?? null,
      },
      select: { id: true },
    });
    return { reportId: r.id, created: true };
  }
}
