import { Injectable } from '@nestjs/common';
import type { CreateReport, ReportResult } from '@zornavo/shared';
import { AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors/app-exception';
import type { RequestMeta } from '../common/http/request-meta';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { CommentsService } from '../social/comments.service';

/**
 * Foydalanuvchi shikoyatlari (trek, albom, pleylist, artist, profil, izoh). Izohlar — mavjud oqim (CommentsService,
 * moderatsiya navbatiga ham tushadi). Qolganlari `reports` jadvaliga yoziladi va admin "Shikoyatlar" sahifasida
 * ko'rib chiqiladi. Nishon ko'rinmasa (yoki o'z kontenti bo'lsa) — 404/400; ochiq shikoyat takrorlanmaydi.
 */
@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly comments: CommentsService,
    private readonly audit: AuditService,
  ) {}

  async create(userId: string, input: CreateReport, meta: RequestMeta): Promise<ReportResult> {
    await this.assertRate(userId);
    if (input.targetType === 'comment') {
      const r = await this.comments.report(userId, input.targetId, {
        reason: input.reason,
        details: input.details,
      });
      if (r.created) await this.log(userId, r.reportId, input, meta);
      return r;
    }
    await this.assertTarget(userId, input.targetType, input.targetId);
    const open = await this.prisma.report.findFirst({
      where: {
        reporterUserId: userId,
        targetType: input.targetType,
        targetId: input.targetId,
        status: { in: ['open', 'in_review'] },
      },
      select: { id: true },
    });
    if (open) return { reportId: open.id, created: false };
    const r = await this.prisma.report.create({
      data: {
        reporterUserId: userId,
        targetType: input.targetType,
        targetId: input.targetId,
        reason: input.reason,
        details: input.details || null,
      },
      select: { id: true },
    });
    await this.log(userId, r.id, input, meta);
    return { reportId: r.id, created: true };
  }

  private log(userId: string, reportId: string, input: CreateReport, meta: RequestMeta) {
    // Matn (details) auditga yozilmaydi — faqat nishon va sabab.
    return this.audit.log({
      actorUserId: userId,
      action: 'report.created',
      entityType: 'report',
      entityId: reportId,
      meta: { targetType: input.targetType, targetId: input.targetId, reason: input.reason },
      ip: meta.ip,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
  }

  /** Soatlik chegara (`reports_per_hour`): spam-shikoyatlar moderatorlarni ko'mib tashlamasligi uchun. */
  private async assertRate(userId: string) {
    const limit = await this.settings.get('reports_per_hour');
    const n = await this.prisma.report.count({
      where: { reporterUserId: userId, createdAt: { gt: new Date(Date.now() - 3600_000) } },
    });
    if (n >= limit)
      throw Errors.tooManyRequests(
        3600,
        'REPORT_RATE_LIMITED',
        "Juda ko'p shikoyat. Keyinroq urinib ko'ring",
      );
  }

  /** Nishon mavjud va shikoyat qiluvchiga ko'rinadi; o'z kontentiga shikoyat qilib bo'lmaydi. */
  private async assertTarget(
    userId: string,
    type: Exclude<CreateReport['targetType'], 'comment'>,
    id: string,
  ) {
    let found = false;
    switch (type) {
      case 'track':
        found =
          (await this.prisma.track.count({ where: { id, deletedAt: null, status: 'published' } })) >
          0;
        break;
      case 'album':
        found =
          (await this.prisma.album.count({ where: { id, deletedAt: null, status: 'published' } })) >
          0;
        break;
      case 'artist':
        found = (await this.prisma.artist.count({ where: { id, deletedAt: null } })) > 0;
        break;
      case 'playlist': {
        const p = await this.prisma.playlist.findFirst({
          where: { id, deletedAt: null },
          select: { ownerUserId: true, visibility: true, kind: true },
        });
        if (p && p.ownerUserId === userId)
          throw Errors.badRequest(
            'REPORT_OWN_CONTENT',
            "O'z kontentingizga shikoyat qilib bo'lmaydi",
          );
        // Yopiq (private) pleylistni faqat egasi ko'radi; unlisted — havola orqali ochilgan bo'lishi mumkin.
        found = Boolean(p && (p.visibility !== 'private' || p.kind !== 'user'));
        break;
      }
      case 'user': {
        if (id === userId)
          throw Errors.badRequest(
            'REPORT_OWN_CONTENT',
            "O'z kontentingizga shikoyat qilib bo'lmaydi",
          );
        found =
          (await this.prisma.user.count({
            where: { id, deletedAt: null, status: { in: ['active', 'pending_deletion'] } },
          })) > 0;
        break;
      }
    }
    if (!found) throw Errors.notFound('Kontent topilmadi');
  }
}
