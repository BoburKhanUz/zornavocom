import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { JOBS, type ParsedJobPayload } from '@zornavo/shared';
import {
  NotificationsService,
  type NotifyInput,
} from '../../../api/src/notifications/notifications.service';
import { PrismaService } from '../../../api/src/prisma/prisma.service';
import type { JobContext, JobHandlers, QueueProcessor } from '../common/job-runner';
import { QueueService } from '../common/queues';

type Target = { title: string; route: string; userIds: string[] };

/**
 * `domain-events` navbati (API admin modullari: moderatsiya, takedown, qo'llab-quvvatlash, hamkorlik arizalari,
 * reliz e'loni) → bildirishnomalar. Bildirishnoma API bilan BIR XIL yo'l orqali yaratiladi —
 * `NotificationsService.notify()` (inbox qatori + sozlamalarga ko'ra `notifications/deliver` vazifasi); qayta
 * urinishda dublikat yo'q (`dedupeKey` = hodisa jobId'si). Reliz e'loni — obunachilarga fan-out (`release-fanout`).
 */
@Injectable()
export class DomainEventsProcessor implements QueueProcessor {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly queues: QueueService,
  ) {}

  handlers(): JobHandlers {
    return {
      [JOBS.releasePublished]: (d) => this.releasePublished(d),
      [JOBS.moderationDecided]: (d, ctx) => this.moderationDecided(d, ctx),
      [JOBS.takedownApplied]: (d, ctx) => this.takedown(d, 'notifications.takedown_applied', ctx),
      [JOBS.takedownRestored]: (d, ctx) => this.takedown(d, 'notifications.takedown_restored', ctx),
      [JOBS.supportReplied]: (d, ctx) => this.supportReplied(d, ctx),
      [JOBS.partnerApplicationDecided]: (d, ctx) => this.partnerDecided(d, ctx),
    };
  }

  /** Hodisa uchun barqaror kalit (BullMQ job id qayta urinishlarda o'zgarmaydi). */
  private key(ctx: JobContext, suffix: string): string {
    return `domain-event:${ctx.job.queueName}:${String(ctx.job.id)}:${suffix}`;
  }

  private async notifyMany(
    userIds: string[],
    input: Omit<NotifyInput, 'dedupeKey'>,
    ctx: JobContext,
  ): Promise<{ notified: number }> {
    const unique = [...new Set(userIds)];
    const active = await this.prisma.user.findMany({
      where: { id: { in: unique }, deletedAt: null, status: 'active' },
      select: { id: true },
    });
    for (const u of active)
      await this.notifications.notify(u.id, { ...input, dedupeKey: this.key(ctx, u.id) });
    return { notified: active.length };
  }

  // ------------------------------------------------------------------ reliz

  async releasePublished(
    d: ParsedJobPayload<typeof JOBS.releasePublished>,
  ): Promise<{ fanouts: number }> {
    const targets: { targetType: 'album' | 'track'; targetId: string }[] = d.albumId
      ? [{ targetType: 'album', targetId: d.albumId }]
      : d.trackIds.map((targetId) => ({ targetType: 'track' as const, targetId }));
    for (const t of targets) await this.queues.add(JOBS.releaseFanout, t);
    if (d.albumId) {
      // Outbox dispatcheri shu albomni qayta e'lon qilmasin (followersNotifiedAt).
      await this.prisma.$executeRaw(Prisma.sql`
        UPDATE albums SET metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('followersNotifiedAt', ${new Date().toISOString()}::text)
        WHERE id = ${d.albumId}::uuid AND (metadata->>'followersNotifiedAt') IS NULL`);
    }
    return { fanouts: targets.length };
  }

  // ------------------------------------------------------------------ moderatsiya / takedown

  /** Kontent nomi, havolasi va egalari (artist a'zolari). */
  async target(type: string, id: string): Promise<Target | null> {
    const members = (artistIds: string[]) =>
      this.prisma.artistMember
        .findMany({ where: { artistId: { in: artistIds } }, select: { userId: true } })
        .then((r) => r.map((m) => m.userId));
    switch (type) {
      case 'album': {
        const a = await this.prisma.album.findUnique({
          where: { id },
          select: { title: true, artists: { select: { artistId: true } } },
        });
        return a
          ? {
              title: a.title,
              route: `/album/${id}`,
              userIds: await members(a.artists.map((x) => x.artistId)),
            }
          : null;
      }
      case 'track': {
        const t = await this.prisma.track.findUnique({
          where: { id },
          select: { title: true, artists: { select: { artistId: true } } },
        });
        return t
          ? {
              title: t.title,
              route: `/track/${id}`,
              userIds: await members(t.artists.map((x) => x.artistId)),
            }
          : null;
      }
      case 'video': {
        const v = await this.prisma.video.findUnique({
          where: { id },
          select: { title: true, ownerArtistId: true },
        });
        return v
          ? {
              title: v.title,
              route: `/video/${id}`,
              userIds: v.ownerArtistId ? await members([v.ownerArtistId]) : [],
            }
          : null;
      }
      case 'artist': {
        const a = await this.prisma.artist.findUnique({ where: { id }, select: { name: true } });
        return a ? { title: a.name, route: `/artist/${id}`, userIds: await members([id]) } : null;
      }
      default:
        return null;
    }
  }

  async moderationDecided(
    d: ParsedJobPayload<typeof JOBS.moderationDecided>,
    ctx: JobContext,
  ): Promise<{ notified: number }> {
    const t = await this.target(d.targetType, d.targetId);
    const userIds = d.userId ? [d.userId] : (t?.userIds ?? []);
    if (!userIds.length) return { notified: 0 };
    const titleKey = {
      approve: 'notifications.moderation_approved',
      reject: 'notifications.moderation_rejected',
      request_changes: 'notifications.moderation_changes_requested',
    }[d.decision];
    return this.notifyMany(
      userIds,
      {
        type: 'moderation_result',
        titleKey,
        params: { title: t?.title ?? '' },
        data: {
          route: t?.route ?? '/',
          moderationItemId: d.moderationItemId,
          decision: d.decision,
        },
      },
      ctx,
    );
  }

  async takedown(
    d:
      | ParsedJobPayload<typeof JOBS.takedownApplied>
      | ParsedJobPayload<typeof JOBS.takedownRestored>,
    titleKey: string,
    ctx: JobContext,
  ): Promise<{ notified: number }> {
    const t = await this.target(d.targetType, d.targetId);
    if (!t?.userIds.length) return { notified: 0 };
    return this.notifyMany(
      t.userIds,
      {
        type: 'moderation_result',
        titleKey,
        params: { title: t.title },
        data: { route: t.route, claimId: d.claimId },
      },
      ctx,
    );
  }

  // ------------------------------------------------------------------ qo'llab-quvvatlash / hamkorlik

  async supportReplied(
    d: ParsedJobPayload<typeof JOBS.supportReplied>,
    ctx: JobContext,
  ): Promise<{ notified: number }> {
    const input = {
      type: 'support' as const,
      titleKey: 'notifications.support_reply',
      data: {
        route: `/support/${d.ticketId}`,
        ticketId: d.ticketId,
        ...(d.messageId ? { messageId: d.messageId } : {}),
      },
    };
    if (!d.messageId) return this.notifyMany([d.userId], input, ctx); // eski vazifa: job id bo'yicha kalit
    // Xabar bo'yicha barqaror kalit: bir xabar uchun ikki marta qo'yilgan hodisa (job id har xil) ham bitta bildirishnoma.
    const active = await this.prisma.user.findFirst({
      where: { id: d.userId, deletedAt: null, status: 'active' },
      select: { id: true },
    });
    if (!active) return { notified: 0 };
    await this.notifications.notify(active.id, {
      ...input,
      dedupeKey: `support-reply:${d.messageId}:${active.id}`,
    });
    return { notified: 1 };
  }

  async partnerDecided(
    d: ParsedJobPayload<typeof JOBS.partnerApplicationDecided>,
    ctx: JobContext,
  ): Promise<{ notified: number }> {
    if (!d.userId) return { notified: 0 };
    return this.notifyMany(
      [d.userId],
      {
        type: 'system',
        titleKey: d.approved
          ? 'notifications.partner_application_approved'
          : 'notifications.partner_application_rejected',
        data: { route: '/partners/application', applicationId: d.applicationId },
      },
      ctx,
    );
  }
}
