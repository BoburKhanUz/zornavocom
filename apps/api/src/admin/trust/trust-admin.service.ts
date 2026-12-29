import { Injectable, OnModuleInit } from '@nestjs/common';
import { Prisma, type CopyrightClaim, type FraudFlag } from '@prisma/client';
import {
  copyrightStatusToUi,
  type fraudDecisionSchema,
  type reportDecisionSchema,
  type takedownActionSchema,
  type takedownCreateSchema,
} from '@zornavo/shared';
import { z } from 'zod';
import { AuditService } from '../../audit/audit.service';
import { Errors } from '../../common/errors/app-exception';
import type { AuthUser } from '../../common/security/auth-user';
import { lockHolds, settleResolvedHolds } from '../../royalty/royalty-ledger.service';
import { PLAYABLE_VIDEO_WHERE } from '../../media-extras/video-lifecycle';
import { PrismaService } from '../../prisma/prisma.service';
import { ApprovalService } from '../approval.service';
import { JobQueueService } from '../common/job-queue.service';

type TakedownTarget = 'track' | 'album' | 'video';
const restorePayload = z.object({
  claimId: z.string().uuid(),
  note: z.string().max(2000).optional(),
  outcome: z.enum(['rejected', 'reinstated']),
});
const FRAUD_PATTERNS = [
  'device_farm',
  'ip_cluster',
  'looping',
  'short_plays',
  'new_accounts_burst',
] as const;
type FraudPattern = (typeof FRAUD_PATTERNS)[number];

/**
 * Ishonch va mualliflik huquqi: firibgarlik belgilarini ko'rib chiqish (tasdiqlansa — tinglashlar royaltidan chiqariladi),
 * takedown jarayoni (bildirishnoma → yashirish → e'tiroz → qoldirish/qaytarish; qaytarish — to'rt ko'z),
 * izohlar bo'yicha shikoyatlar.
 */
@Injectable()
export class TrustAdminService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly approvals: ApprovalService,
    private readonly jobs: JobQueueService,
  ) {}

  onModuleInit() {
    this.approvals.register('takedown.restore', {
      requestPermission: 'copyright.manage',
      approvePermission: 'copyright.manage',
      payload: restorePayload,
      precheck: async (p) => {
        const body = p as z.infer<typeof restorePayload>;
        const c = await this.prisma.copyrightClaim.findUnique({ where: { id: body.claimId } });
        if (!c) throw Errors.notFound('Takedown topilmadi');
        if (c.status !== 'in_review' && c.status !== 'disputed' && c.status !== 'accepted')
          throw Errors.conflict('NOTHING_TO_RESTORE', 'Kontent yashirilmagan');
        return { entityType: 'copyright_claim', entityId: c.id };
      },
      summary: (r) => `Takedown qaytarish: ${r.entityId}`,
      execute: async (row, approverId) => {
        const body = row.payload as z.infer<typeof restorePayload>;
        await this.restore(body.claimId, body.outcome, body.note ?? null, approverId);
        return { auditMeta: { claimId: body.claimId, outcome: body.outcome } };
      },
    });
  }

  // ------------------------------------------------------------------ firibgarlik

  private async fraudRows(rows: FraudFlag[]) {
    const trackIds = rows
      .filter((r) => r.targetType === 'track' && r.targetId)
      .map((r) => r.targetId!);
    const tracks = await this.prisma.track.findMany({
      where: { id: { in: trackIds } },
      select: {
        id: true,
        title: true,
        artists: {
          where: { role: 'primary' },
          orderBy: { position: 'asc' },
          select: { artist: { select: { name: true } } },
        },
      },
    });
    const artistIds = rows
      .filter((r) => r.targetType === 'artist' && r.targetId)
      .map((r) => r.targetId!);
    const artists = await this.prisma.artist.findMany({
      where: { id: { in: artistIds } },
      select: { id: true, name: true },
    });
    return rows.map((r) => {
      const d = (r.details ?? {}) as Record<string, unknown>;
      const t = tracks.find((x) => x.id === r.targetId);
      const num = (k: string) => (typeof d[k] === 'number' ? (d[k] as number) : 0);
      return {
        id: r.id,
        pattern: (FRAUD_PATTERNS.includes(r.rule as FraudPattern)
          ? r.rule
          : 'looping') as FraudPattern,
        rule: r.rule,
        targetType: r.targetType,
        targetId: r.targetId,
        trackTitle: t?.title ?? (typeof d.trackTitle === 'string' ? d.trackTitle : '—'),
        artistName:
          t?.artists[0]?.artist.name ??
          artists.find((a) => a.id === r.targetId)?.name ??
          (typeof d.artistName === 'string' ? d.artistName : '—'),
        suspiciousStreams: num('plays') || num('suspiciousStreams'),
        devices: num('devices'),
        ips: num('ips'),
        score: Math.max(0, Math.min(100, r.score)),
        detectedAt: r.createdAt.toISOString(),
        status: r.status === 'confirmed' ? ('excluded' as const) : r.status,
        excludeFromRoyalty: r.excludeFromRoyalty,
        periodStart: r.periodStart?.toISOString() ?? null,
        periodEnd: r.periodEnd?.toISOString() ?? null,
        reviewNote: r.reviewNote,
      };
    });
  }

  async fraudFlags(q: {
    limit: number;
    offset: number;
    status?: 'open' | 'confirmed' | 'dismissed';
  }) {
    const rows = await this.prisma.fraudFlag.findMany({
      where: q.status ? { status: q.status } : {},
      orderBy: [{ status: 'asc' }, { score: 'desc' }, { createdAt: 'desc' }],
      take: q.limit,
      skip: q.offset,
    });
    return this.fraudRows(rows);
  }

  /** Belgi doirasidagi tinglashlarni (play_events) belgilash/yechish — royalti hisobi `fraud_flagged` larni chiqarib tashlaydi. */
  private async markPlays(
    tx: Prisma.TransactionClient,
    f: FraudFlag,
    flagged: boolean,
  ): Promise<number> {
    if (!f.targetId && f.targetType !== 'ip') return 0;
    if (f.targetType === 'play_event') {
      if (!f.targetOccurredAt) return 0;
      return tx.$executeRaw`UPDATE play_events SET fraud_flagged = ${flagged} WHERE id = ${f.targetId}::uuid AND occurred_at = ${f.targetOccurredAt}`;
    }
    const from = f.periodStart ?? new Date(Date.now() - 30 * 86_400_000);
    const to = f.periodEnd ?? new Date();
    const col =
      f.targetType === 'track'
        ? Prisma.sql`track_id = ${f.targetId}::uuid`
        : f.targetType === 'user'
          ? Prisma.sql`user_id = ${f.targetId}::uuid`
          : f.targetType === 'device'
            ? Prisma.sql`device_id = ${f.targetId}::uuid`
            : f.targetType === 'artist'
              ? Prisma.sql`artist_id = ${f.targetId}::uuid`
              : f.ip
                ? Prisma.sql`ip = ${f.ip}::inet`
                : null;
    if (!col) return 0;
    return tx.$executeRaw`UPDATE play_events SET fraud_flagged = ${flagged} WHERE ${col} AND occurred_at >= ${from} AND occurred_at < ${to}`;
  }

  async decideFraud(id: string, body: z.infer<typeof fraudDecisionSchema>, user: AuthUser) {
    const f = await this.prisma.fraudFlag.findUnique({ where: { id } });
    if (!f) throw Errors.notFound('Belgi topilmadi');
    if (body.decision === 'reopen' ? f.status === 'open' : f.status !== 'open')
      throw Errors.conflict('INVALID_STATUS', 'Belgi holati bu amalga mos emas');
    const now = new Date();
    const affected = await this.prisma.$transaction(async (tx) => {
      let n = 0;
      if (body.decision === 'exclude') {
        await tx.fraudFlag.update({
          where: { id },
          data: {
            status: 'confirmed',
            excludeFromRoyalty: true,
            reviewedById: user.id,
            reviewedAt: now,
            reviewNote: body.note ?? null,
          },
        });
        n = await this.markPlays(tx, f, true);
      } else if (body.decision === 'dismiss') {
        await tx.fraudFlag.update({
          where: { id },
          data: {
            status: 'dismissed',
            excludeFromRoyalty: false,
            reviewedById: user.id,
            reviewedAt: now,
            reviewNote: body.note ?? null,
          },
        });
      } else {
        if (f.status === 'confirmed') n = await this.markPlays(tx, f, false);
        await tx.fraudFlag.update({
          where: { id },
          data: {
            status: 'open',
            reviewedById: user.id,
            reviewedAt: now,
            reviewNote: body.note ?? f.reviewNote,
          },
        });
      }
      return n;
    });
    await this.audit.log({
      actorUserId: user.id,
      action: `fraud.${body.decision}`,
      entityType: 'fraud_flag',
      entityId: id,
      meta: { playsAffected: affected, targetType: f.targetType, targetId: f.targetId },
    });
    const row = await this.prisma.fraudFlag.findUniqueOrThrow({ where: { id } });
    return { ...(await this.fraudRows([row]))[0]!, playsAffected: affected };
  }

  // ------------------------------------------------------------------ takedown

  private async contentInfo(claims: CopyrightClaim[]) {
    const ids = (t: string) => claims.filter((c) => c.targetType === t).map((c) => c.targetId);
    const [tracks, albums, videos] = await Promise.all([
      this.prisma.track.findMany({
        where: { id: { in: ids('track') } },
        select: {
          id: true,
          title: true,
          status: true,
          artists: {
            where: { role: 'primary' },
            orderBy: { position: 'asc' },
            select: { artist: { select: { name: true } } },
          },
        },
      }),
      this.prisma.album.findMany({
        where: { id: { in: ids('album') } },
        select: {
          id: true,
          title: true,
          status: true,
          artists: {
            where: { role: 'primary' },
            orderBy: { position: 'asc' },
            select: { artist: { select: { name: true } } },
          },
        },
      }),
      this.prisma.video.findMany({
        where: { id: { in: ids('video') } },
        select: { id: true, title: true, status: true, ownerArtist: { select: { name: true } } },
      }),
    ]);
    return (c: CopyrightClaim) => {
      const t = tracks.find((x) => x.id === c.targetId) ?? albums.find((x) => x.id === c.targetId);
      const v = videos.find((x) => x.id === c.targetId);
      return {
        title: t?.title ?? v?.title ?? '—',
        owner: t ? (t.artists[0]?.artist.name ?? '—') : (v?.ownerArtist?.name ?? '—'),
        contentStatus: t?.status ?? v?.status ?? null,
      };
    };
  }

  async takedowns(q: { limit: number; offset: number }) {
    const rows = await this.prisma.copyrightClaim.findMany({
      orderBy: { createdAt: 'desc' },
      take: q.limit,
      skip: q.offset,
      include: { disputes: { orderBy: { createdAt: 'desc' }, take: 1 } },
    });
    const info = await this.contentInfo(rows);
    return rows.map((c) => {
      const i = info(c);
      return {
        id: c.id,
        claimant: c.claimantOrganization
          ? `${c.claimantName} (${c.claimantOrganization})`
          : c.claimantName,
        contentTitle: i.title,
        contentOwner: i.owner,
        contentStatus: i.contentStatus,
        targetType: c.targetType,
        targetId: c.targetId,
        basis: c.originalWork
          ? `${c.originalWork} — ${c.description}`.slice(0, 500)
          : c.description.slice(0, 500),
        receivedAt: c.createdAt.toISOString(),
        status: copyrightStatusToUi(c.status),
        dbStatus: c.status,
        counterNotice: c.disputes[0]
          ? {
              id: c.disputes[0].id,
              statement: c.disputes[0].statement,
              status: c.disputes[0].status,
              at: c.disputes[0].createdAt.toISOString(),
            }
          : null,
        resolution: c.resolution,
      };
    });
  }

  private async assertContent(type: TakedownTarget, id: string) {
    const where = { id, deletedAt: null };
    const found =
      type === 'track'
        ? await this.prisma.track.findFirst({ where, select: { id: true } })
        : type === 'album'
          ? await this.prisma.album.findFirst({ where, select: { id: true } })
          : await this.prisma.video.findFirst({ where, select: { id: true } });
    if (!found) throw Errors.badRequest('TARGET_NOT_FOUND', 'Kontent topilmadi');
  }

  async createTakedown(body: z.infer<typeof takedownCreateSchema>, user: AuthUser) {
    await this.assertContent(body.targetType, body.targetId);
    const open = await this.prisma.copyrightClaim.findFirst({
      where: {
        targetType: body.targetType,
        targetId: body.targetId,
        status: { in: ['submitted', 'in_review', 'disputed'] },
      },
      select: { id: true },
    });
    if (open)
      throw Errors.conflict(
        'TAKEDOWN_ALREADY_OPEN',
        `Bu kontent bo'yicha ochiq takedown bor: ${open.id}`,
      );
    const c = await this.prisma.copyrightClaim.create({
      data: {
        claimantName: body.claimantName,
        claimantOrganization: body.claimantOrganization ?? null,
        claimantEmail: body.claimantEmail ?? null,
        targetType: body.targetType,
        targetId: body.targetId,
        originalWork: body.originalWork ?? null,
        description: body.description,
        declarationAccepted: true,
      },
    });
    await this.audit.log({
      actorUserId: user.id,
      action: 'copyright.takedown.create',
      entityType: 'copyright_claim',
      entityId: c.id,
      meta: { targetType: c.targetType, targetId: c.targetId },
    });
    return (await this.takedowns({ limit: 200, offset: 0 })).find((x) => x.id === c.id);
  }

  /** Albom yashirilsa uning treklari ham; har bir trek uchun royalti ushlab turiladi (escrow). */
  private async trackIdsOf(type: string, id: string): Promise<string[]> {
    if (type === 'track') return [id];
    if (type === 'album')
      return (
        await this.prisma.releaseTrack.findMany({
          where: { albumId: id },
          select: { trackId: true },
        })
      ).map((t) => t.trackId);
    return [];
  }

  private async hide(c: CopyrightClaim, userId: string, note: string | null) {
    const now = new Date();
    const trackIds = await this.trackIdsOf(c.targetType, c.targetId);
    const hidden = {
      status: 'taken_down' as const,
      takenDownAt: now,
      takedownReason: 'copyright' as const,
    };
    await this.prisma.$transaction(async (tx) => {
      if (c.targetType === 'video')
        await tx.video.updateMany({
          where: { id: c.targetId, status: { in: ['published', 'scheduled'] } },
          data: hidden,
        });
      if (c.targetType === 'album')
        await tx.album.updateMany({
          where: { id: c.targetId, status: { in: ['published', 'scheduled'] } },
          data: hidden,
        });
      if (trackIds.length)
        await tx.track.updateMany({
          where: { id: { in: trackIds }, status: { in: ['published', 'scheduled'] } },
          data: hidden,
        });
      for (const trackId of trackIds)
        await tx.royaltyHold.create({
          data: {
            trackId,
            validFrom: now,
            reason: 'copyright_claim',
            claimId: c.id,
            createdById: userId,
          },
        });
      await tx.copyrightClaim.update({
        where: { id: c.id },
        data: { status: 'in_review', resolution: note ?? c.resolution },
      });
    });
    await this.jobs.searchIndex({
      op: 'delete',
      entityType: c.targetType,
      entityIds: [c.targetId],
      reason: 'takedown',
    });
    await this.jobs.notify({
      kind: 'takedown.applied',
      claimId: c.id,
      targetType: c.targetType,
      targetId: c.targetId,
    });
  }

  /**
   * SEC2-N11: da'vo bo'yicha ochiq hold'larni hal qilish — qulf (postRun bilan ketma-ketlik), holat va allaqachon
   * escrow'ga yozilgan summalarning release/forfeit yozuvlari bitta tranzaksiyada (avval escrow qolib ketardi).
   */
  private async resolveClaimHolds(
    tx: Prisma.TransactionClient,
    claimId: string,
    resolution: 'released' | 'forfeited',
    now: Date,
    actorId: string,
  ) {
    const open = await tx.royaltyHold.findMany({
      where: { claimId, validTo: null, resolution: null },
      select: { id: true },
    });
    const ids = open.map((h) => h.id);
    if (!ids.length) return;
    await lockHolds(tx, ids);
    const r = await tx.royaltyHold.updateMany({
      where: { id: { in: ids }, resolution: null },
      data: { validTo: now, resolution, resolvedAt: now },
    });
    if (r.count) await settleResolvedHolds(tx, ids, actorId);
  }

  /** To'rt ko'z tasdiqidan keyin: kontent qaytariladi, ushlab turilgan royalti bo'shatiladi. */
  private async restore(
    claimId: string,
    outcome: 'rejected' | 'reinstated',
    note: string | null,
    approverId: string,
  ) {
    const c = await this.prisma.copyrightClaim.findUniqueOrThrow({ where: { id: claimId } });
    const now = new Date();
    const trackIds = await this.trackIdsOf(c.targetType, c.targetId);
    const live = { status: 'published' as const, takenDownAt: null, takedownReason: null };
    await this.prisma.$transaction(async (tx) => {
      const where = { status: 'taken_down' as const, takedownReason: 'copyright' as const };
      if (c.targetType === 'video') {
        await tx.video.updateMany({
          where: { id: c.targetId, ...where, ...PLAYABLE_VIDEO_WHERE },
          data: live,
        });
        // Fayli hali tayyor bo'lmagan klip — navbatda: tayyor bo'lgach o'zi ochiladi.
        await tx.video.updateMany({
          where: { id: c.targetId, ...where },
          data: { ...live, status: 'scheduled' },
        });
      }
      if (c.targetType === 'album')
        await tx.album.updateMany({ where: { id: c.targetId, ...where }, data: live });
      if (trackIds.length)
        await tx.track.updateMany({ where: { id: { in: trackIds }, ...where }, data: live });
      await this.resolveClaimHolds(tx, claimId, 'released', now, approverId);
      await tx.claimDispute.updateMany({
        where: { claimId, status: { in: ['open', 'in_review'] } },
        data: { status: 'upheld', decidedById: approverId, decidedAt: now, resolution: note },
      });
      await tx.copyrightClaim.update({
        where: { id: claimId },
        data: {
          status: outcome,
          decidedById: approverId,
          decidedAt: now,
          resolution: note ?? c.resolution,
        },
      });
    });
    await this.jobs.searchIndex({
      op: 'upsert',
      entityType: c.targetType,
      entityIds: [c.targetId],
      reason: 'takedown_restore',
    });
    await this.jobs.notify({
      kind: 'takedown.restored',
      claimId,
      targetType: c.targetType,
      targetId: c.targetId,
    });
  }

  async takedownAction(
    id: string,
    body: z.infer<typeof takedownActionSchema>,
    user: AuthUser,
  ): Promise<{ status: number; body: unknown }> {
    const c = await this.prisma.copyrightClaim.findUnique({ where: { id } });
    if (!c) throw Errors.notFound('Takedown topilmadi');
    const now = new Date();
    const bad = () =>
      Errors.conflict('INVALID_STATUS', `Takedown holati (${c.status}) bu amalga mos emas`);
    switch (body.action) {
      case 'hide':
        if (c.status !== 'submitted') throw bad();
        await this.hide(c, user.id, body.note ?? null);
        break;
      case 'counter_notice':
        if (c.status !== 'in_review') throw bad();
        if (!body.statement || body.statement.trim().length < 10)
          throw Errors.badRequest('STATEMENT_REQUIRED', "E'tiroz matni kerak (kamida 10 belgi)");
        await this.prisma.$transaction([
          this.prisma.claimDispute.create({
            data: { claimId: id, statement: body.statement, status: 'open' },
          }),
          this.prisma.copyrightClaim.update({ where: { id }, data: { status: 'disputed' } }),
        ]);
        break;
      case 'uphold':
        if (c.status !== 'in_review' && c.status !== 'disputed') throw bad();
        await this.prisma.$transaction(async (tx) => {
          await tx.claimDispute.updateMany({
            where: { claimId: id, status: { in: ['open', 'in_review'] } },
            data: {
              status: 'rejected',
              decidedById: user.id,
              decidedAt: now,
              resolution: body.note ?? null,
            },
          });
          await this.resolveClaimHolds(tx, id, 'forfeited', now, user.id);
          await tx.copyrightClaim.update({
            where: { id },
            data: {
              status: 'accepted',
              decidedById: user.id,
              decidedAt: now,
              resolution: body.note ?? c.resolution,
            },
          });
        });
        break;
      case 'reject':
      case 'restore': {
        // Hali yashirilmagan bo'lsa — rad etish darhol. Yashirilgan kontentni qaytarish — boshqa xodim tasdiqlashi kerak.
        if (c.status === 'submitted' && body.action === 'reject') {
          await this.prisma.copyrightClaim.update({
            where: { id },
            data: {
              status: 'rejected',
              decidedById: user.id,
              decidedAt: now,
              resolution: body.note ?? null,
            },
          });
          break;
        }
        const approval = await this.approvals.request(
          user,
          'takedown.restore',
          {
            claimId: id,
            note: body.note,
            outcome: body.action === 'reject' ? 'rejected' : 'reinstated',
          },
          body.note ?? 'Takedown qaytarish',
        );
        await this.audit.log({
          actorUserId: user.id,
          action: 'copyright.takedown.restore_requested',
          entityType: 'copyright_claim',
          entityId: id,
          meta: { approvalId: approval.id },
        });
        return { status: 202, body: { approvalRequired: true, approvalRequest: approval } };
      }
    }
    await this.audit.log({
      actorUserId: user.id,
      action: `copyright.takedown.${body.action}`,
      entityType: 'copyright_claim',
      entityId: id,
      meta: { note: body.note ?? null },
    });
    return {
      status: 200,
      body: (await this.takedowns({ limit: 200, offset: 0 })).find((x) => x.id === id),
    };
  }

  // ------------------------------------------------------------------ izoh shikoyatlari

  async reports(q: {
    limit: number;
    offset: number;
    status?: 'open' | 'in_review' | 'resolved' | 'dismissed';
    targetType?: string;
  }) {
    const rows = await this.prisma.report.findMany({
      where: {
        ...(q.status ? { status: q.status } : { status: { in: ['open', 'in_review'] } }),
        ...(q.targetType ? { targetType: q.targetType as never } : {}),
      },
      orderBy: { createdAt: 'asc' },
      take: q.limit,
      skip: q.offset,
      include: { reporter: { select: { displayName: true } } },
    });
    const idsOf = (t: string) => [
      ...new Set(rows.filter((r) => r.targetType === t).map((r) => r.targetId)),
    ];
    const [comments, tracks, albums, playlists, artists, users, counts] = await Promise.all([
      this.prisma.comment.findMany({
        where: { id: { in: idsOf('comment') } },
        select: {
          id: true,
          body: true,
          status: true,
          deletedAt: true,
          user: { select: { id: true, displayName: true } },
          track: { select: { title: true } },
        },
      }),
      this.prisma.track.findMany({
        where: { id: { in: idsOf('track') } },
        select: {
          id: true,
          title: true,
          status: true,
          deletedAt: true,
          ownerArtist: { select: { name: true } },
        },
      }),
      this.prisma.album.findMany({
        where: { id: { in: idsOf('album') } },
        select: { id: true, title: true, status: true, deletedAt: true },
      }),
      this.prisma.playlist.findMany({
        where: { id: { in: idsOf('playlist') } },
        select: {
          id: true,
          title: true,
          description: true,
          visibility: true,
          deletedAt: true,
          metadata: true,
          ownerUserId: true,
          owner: { select: { displayName: true } },
        },
      }),
      this.prisma.artist.findMany({
        where: { id: { in: idsOf('artist') } },
        select: { id: true, name: true, status: true, deletedAt: true },
      }),
      this.prisma.user.findMany({
        where: { id: { in: idsOf('user') } },
        select: { id: true, displayName: true, username: true, status: true, deletedAt: true },
      }),
      this.prisma.report.groupBy({
        by: ['targetType', 'targetId'],
        where: {
          targetId: { in: [...new Set(rows.map((r) => r.targetId))] },
          status: { in: ['open', 'in_review'] },
        },
        _count: { _all: true },
      }),
    ]);
    const cut = (v: string | null | undefined) =>
      v ? (v.length > 280 ? `${v.slice(0, 280)}…` : v) : null;
    const target = (type: string, id: string) => {
      switch (type) {
        case 'comment': {
          const c = comments.find((x) => x.id === id);
          return c
            ? {
                title: c.user.displayName,
                subtitle: c.track?.title ?? null,
                visible: c.status === 'published' && !c.deletedAt,
                excerpt: cut(c.body),
                ownerUserId: c.user.id,
              }
            : null;
        }
        case 'track': {
          const t = tracks.find((x) => x.id === id);
          return t
            ? {
                title: t.title,
                subtitle: t.ownerArtist?.name ?? null,
                visible: t.status === 'published' && !t.deletedAt,
                excerpt: null,
                ownerUserId: null,
              }
            : null;
        }
        case 'album': {
          const a = albums.find((x) => x.id === id);
          return a
            ? {
                title: a.title,
                subtitle: null,
                visible: a.status === 'published' && !a.deletedAt,
                excerpt: null,
                ownerUserId: null,
              }
            : null;
        }
        case 'playlist': {
          const p = playlists.find((x) => x.id === id);
          const hidden = Boolean(
            (p?.metadata as { moderationHiddenAt?: string } | null)?.moderationHiddenAt,
          );
          return p
            ? {
                title: p.title,
                subtitle: p.owner?.displayName ?? null,
                visible: !p.deletedAt && !hidden && p.visibility !== 'private',
                excerpt: cut(p.description),
                ownerUserId: p.ownerUserId,
              }
            : null;
        }
        case 'artist': {
          const a = artists.find((x) => x.id === id);
          return a
            ? {
                title: a.name,
                subtitle: null,
                visible: a.status === 'active' && !a.deletedAt,
                excerpt: null,
                ownerUserId: null,
              }
            : null;
        }
        case 'user': {
          const u = users.find((x) => x.id === id);
          return u
            ? {
                title: u.displayName,
                subtitle: u.username ? `@${u.username}` : null,
                visible: u.status === 'active' && !u.deletedAt,
                excerpt: null,
                ownerUserId: u.id,
              }
            : null;
        }
        default:
          return null;
      }
    };
    return rows.map((r) => {
      const c = r.targetType === 'comment' ? comments.find((x) => x.id === r.targetId) : undefined;
      return {
        id: r.id,
        targetType: r.targetType,
        targetId: r.targetId,
        reason: r.reason,
        details: r.details,
        reporter: r.reporter?.displayName ?? '—',
        status: r.status,
        createdAt: r.createdAt.toISOString(),
        handledAt: r.handledAt?.toISOString() ?? null,
        resolutionNote: r.resolutionNote,
        openCount:
          counts.find((x) => x.targetType === r.targetType && x.targetId === r.targetId)?._count
            ._all ?? 0,
        // Matn faqat oddiy matn sifatida ko'rsatiladi (UI'da textContent)
        target: target(r.targetType, r.targetId),
        comment: c
          ? { body: c.body, status: c.status, authorId: c.user.id, author: c.user.displayName }
          : null,
      };
    });
  }

  /**
   * remove_content: izoh → `removed`; pleylist → yopiladi (private + `metadata.moderationHiddenAt`, egasi qayta ocholmaydi).
   * Shu nishondagi barcha ochiq shikoyatlar yopiladi. resolve: chora boshqa joyda ko'rildi (izoh majburiy) — shu
   * nishondagi ochiq shikoyatlar `resolved`. dismiss: faqat shu shikoyat.
   */
  async decideReport(id: string, body: z.infer<typeof reportDecisionSchema>, user: AuthUser) {
    const r = await this.prisma.report.findUnique({ where: { id } });
    if (!r) throw Errors.notFound('Shikoyat topilmadi');
    if (r.status === 'resolved' || r.status === 'dismissed')
      throw Errors.conflict('REPORT_CLOSED', 'Shikoyat yopilgan');
    if (
      body.decision === 'remove_content' &&
      r.targetType !== 'comment' &&
      r.targetType !== 'playlist'
    ) {
      throw Errors.badRequest(
        'UNSUPPORTED_TARGET',
        'Bu yerda faqat izoh va pleylistlar yopiladi — boshqa kontent moderatsiya/takedown orqali',
      );
    }
    if (body.decision === 'resolve' && !body.note?.trim())
      throw Errors.badRequest('REASON_REQUIRED', "Qanday chora ko'rilganini yozing");
    const now = new Date();
    const status = body.decision === 'dismiss' ? 'dismissed' : 'resolved';
    await this.prisma.$transaction(async (tx) => {
      if (body.decision === 'remove_content' && r.targetType === 'comment')
        await tx.comment.updateMany({ where: { id: r.targetId }, data: { status: 'removed' } });
      if (body.decision === 'remove_content' && r.targetType === 'playlist') {
        const p = await tx.playlist.findUnique({
          where: { id: r.targetId },
          select: { metadata: true },
        });
        const meta = {
          ...((p?.metadata as Record<string, unknown> | null) ?? {}),
          moderationHiddenAt: now.toISOString(),
          moderationReportId: id,
        };
        await tx.playlist.updateMany({
          where: { id: r.targetId },
          data: { visibility: 'private', metadata: meta },
        });
      }
      // Bir xil nishonga kelgan boshqa ochiq shikoyatlar ham yopiladi
      await tx.report.updateMany({
        where:
          body.decision === 'dismiss'
            ? { id }
            : {
                targetType: r.targetType,
                targetId: r.targetId,
                status: { in: ['open', 'in_review'] },
              },
        data: { status, handledById: user.id, handledAt: now, resolutionNote: body.note ?? null },
      });
    });
    await this.audit.log({
      actorUserId: user.id,
      action: `report.${body.decision}`,
      entityType: 'report',
      entityId: id,
      meta: { targetType: r.targetType, targetId: r.targetId },
    });
    return { id, status };
  }
}
