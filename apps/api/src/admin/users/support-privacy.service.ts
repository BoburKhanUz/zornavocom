import { Injectable } from '@nestjs/common';
import type { Prisma, TicketCategory, TicketPriority, TicketStatus } from '@prisma/client';
import type {
  attachmentUploadSchema,
  privacyDecisionSchema,
  ticketPatchSchema,
  ticketReplySchema,
} from '@zornavo/shared';
import type { z } from 'zod';
import { AuditService } from '../../audit/audit.service';
import { Errors } from '../../common/errors/app-exception';
import type { AuthUser } from '../../common/security/auth-user';
import { PrismaService } from '../../prisma/prisma.service';
import { SettingsService } from '../../settings/settings.service';
import { UsersService } from '../../users/users.service';
import { AdminViewHelper } from '../common/admin-view.util';
import { JobQueueService } from '../common/job-queue.service';
import { PrivateFilesService } from '../common/private-files.service';

const UI_CATEGORY: Record<
  TicketCategory,
  'feedback' | 'complaint' | 'payment' | 'account' | 'content' | 'bug'
> = {
  account: 'account',
  payment: 'payment',
  subscription: 'payment',
  content: 'content',
  copyright: 'complaint',
  artist: 'content',
  label: 'content',
  technical: 'bug',
  other: 'feedback',
};
const uiStatus = (s: TicketStatus) =>
  s === 'pending_user' || s === 'pending_staff' ? 'pending' : s;
const uiPriority = (p: TicketPriority) => (p === 'urgent' ? 'high' : p);

const ticketInclude = {
  user: { select: { displayName: true } },
  messages: {
    orderBy: { createdAt: 'asc' },
    take: 500,
    select: {
      id: true,
      isStaff: true,
      isInternal: true,
      body: true,
      attachmentAssetIds: true,
      createdAt: true,
      author: { select: { displayName: true } },
    },
  },
} satisfies Prisma.SupportTicketInclude;

/**
 * Qo'llab-quvvatlash qutisi (murojaatlar, javoblar, maxfiy bucketdagi ilovalar) va maxfiylik so'rovlari
 * (eksport/o'chirish) navbati — SLA `privacy_request_sla_days`.
 */
@Injectable()
export class SupportPrivacyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly files: PrivateFilesService,
    private readonly jobs: JobQueueService,
    private readonly settings: SettingsService,
    private readonly users: UsersService,
    private readonly view: AdminViewHelper,
  ) {}

  // ------------------------------------------------------------------ murojaatlar

  async tickets(q: { status?: string; limit: number; offset: number; q?: string }) {
    const status: Prisma.SupportTicketWhereInput =
      q.status === 'open'
        ? { status: 'open' }
        : q.status === 'pending'
          ? { status: { in: ['pending_user', 'pending_staff'] } }
          : q.status === 'resolved'
            ? { status: { in: ['resolved', 'closed'] } }
            : {};
    const rows = await this.prisma.supportTicket.findMany({
      where: { ...status, ...(q.q ? { subject: { contains: q.q, mode: 'insensitive' } } : {}) },
      orderBy: [{ updatedAt: 'desc' }],
      take: q.limit,
      skip: q.offset,
      include: ticketInclude,
    });
    const assignees = await this.view.userNames(rows.map((r) => r.assignedToId));
    return rows.map((t) => this.ticketView(t, assignees));
  }

  private ticketView(
    t: Prisma.SupportTicketGetPayload<{ include: typeof ticketInclude }>,
    assignees: Map<string, string>,
  ) {
    return {
      id: t.id,
      number: t.number,
      subject: t.subject,
      category: UI_CATEGORY[t.category],
      dbCategory: t.category,
      status: uiStatus(t.status),
      dbStatus: t.status,
      priority: uiPriority(t.priority),
      userName: t.user?.displayName ?? t.contactEmail ?? '—',
      assignee: (t.assignedToId && assignees.get(t.assignedToId)) || null,
      assigneeId: t.assignedToId,
      createdAt: t.createdAt.toISOString(),
      firstResponseAt: t.firstResponseAt?.toISOString() ?? null,
      messages: t.messages.map((m) => ({
        id: m.id,
        from: m.isStaff ? ('agent' as const) : ('user' as const),
        author: m.author?.displayName ?? (m.isStaff ? 'ZoʻrNavo' : (t.user?.displayName ?? '—')),
        body: m.body,
        internal: m.isInternal,
        attachments: m.attachmentAssetIds,
        at: m.createdAt.toISOString(),
      })),
    };
  }

  async ticket(id: string) {
    const t = await this.prisma.supportTicket.findUnique({ where: { id }, include: ticketInclude });
    if (!t) throw Errors.notFound('Murojaat topilmadi');
    return this.ticketView(t, await this.view.userNames([t.assignedToId]));
  }

  async reply(id: string, body: z.infer<typeof ticketReplySchema>, user: AuthUser) {
    const t = await this.prisma.supportTicket.findUnique({
      where: { id },
      select: { id: true, userId: true, status: true, firstResponseAt: true, assignedToId: true },
    });
    if (!t) throw Errors.notFound('Murojaat topilmadi');
    if (t.status === 'closed') throw Errors.conflict('TICKET_CLOSED', 'Murojaat yopilgan');
    if (body.attachmentAssetIds.length) {
      const ok = await this.prisma.mediaAsset.count({
        where: {
          id: { in: body.attachmentAssetIds },
          bucket: this.files.bucket,
          uploadedById: user.id,
          status: { in: ['uploaded', 'ready'] },
          deletedAt: null,
        },
      });
      if (ok !== body.attachmentAssetIds.length)
        throw Errors.badRequest('ATTACHMENT_INVALID', 'Ilova topilmadi yoki yuklanmagan');
    }
    const now = new Date();
    const status: TicketStatus = body.status ?? (body.internal ? t.status : 'pending_user');
    const [message] = await this.prisma.$transaction([
      this.prisma.ticketMessage.create({
        data: {
          ticketId: id,
          authorUserId: user.id,
          isStaff: true,
          isInternal: body.internal,
          body: body.body,
          attachmentAssetIds: body.attachmentAssetIds,
        },
        select: { id: true },
      }),
      this.prisma.supportTicket.update({
        where: { id },
        data: {
          status,
          assignedToId: t.assignedToId ?? user.id,
          ...(!body.internal && !t.firstResponseAt ? { firstResponseAt: now } : {}),
          ...(status === 'resolved' ? { resolvedAt: now } : {}),
          ...(status === 'closed' ? { closedAt: now } : {}),
        },
      }),
      // Ilovalar murojaatga biriktiriladi (egasi — murojaat; kim ko'ra olishi shu orqali tekshiriladi)
      this.prisma.mediaAsset.updateMany({
        where: { id: { in: body.attachmentAssetIds } },
        data: { ownerEntityType: 'support_ticket', ownerEntityId: id },
      }),
    ]);
    // messageId → deterministik jobId (support-replied-<messageId>) va dedupeKey: takror bildirishnoma yo'q.
    if (!body.internal && t.userId)
      await this.jobs.notify({
        kind: 'support.replied',
        ticketId: id,
        userId: t.userId,
        messageId: message.id,
      });
    return this.ticket(id);
  }

  async patchTicket(id: string, body: z.infer<typeof ticketPatchSchema>) {
    const t = await this.prisma.supportTicket.findUnique({ where: { id }, select: { id: true } });
    if (!t) throw Errors.notFound('Murojaat topilmadi');
    if (body.assigneeId) {
      const staff = await this.prisma.userRole.findUnique({
        where: { userId_role: { userId: body.assigneeId, role: 'staff' } },
      });
      if (!staff) throw Errors.badRequest('ASSIGNEE_NOT_STAFF', 'Faqat xodimga biriktiriladi');
    }
    const now = new Date();
    await this.prisma.supportTicket.update({
      where: { id },
      data: {
        ...(body.status
          ? {
              status: body.status,
              ...(body.status === 'resolved' ? { resolvedAt: now } : {}),
              ...(body.status === 'closed' ? { closedAt: now } : {}),
            }
          : {}),
        ...(body.priority ? { priority: body.priority } : {}),
        ...(body.category ? { category: body.category } : {}),
        ...(body.assigneeId !== undefined ? { assignedToId: body.assigneeId } : {}),
      },
    });
    return this.ticket(id);
  }

  attachmentUpload(body: z.infer<typeof attachmentUploadSchema>, user: AuthUser) {
    return this.files.createUpload(user.id, { ...body, usage: 'other' });
  }

  /** Ilovani yuklab olish: faqat murojaatga biriktirilgan (yoki shu xodim yuklagan) fayl, 60 soniyalik havola, audit. */
  async attachmentUrl(ticketId: string, assetId: string, user: AuthUser) {
    const msg = await this.prisma.ticketMessage.findFirst({
      where: { ticketId, attachmentAssetIds: { has: assetId } },
      select: { id: true },
    });
    const asset = await this.prisma.mediaAsset.findFirst({
      where: { id: assetId, bucket: this.files.bucket, deletedAt: null },
      select: { storageKey: true, originalFilename: true, uploadedById: true, mimeType: true },
    });
    if (!asset || (!msg && asset.uploadedById !== user.id))
      throw Errors.notFound('Ilova topilmadi');
    await this.audit.log({
      actorUserId: user.id,
      action: 'support.attachment.download',
      entityType: 'support_ticket',
      entityId: ticketId,
      meta: { assetId },
    });
    return this.files.downloadUrl(asset.storageKey, asset.originalFilename, 60, asset.mimeType);
  }

  // ------------------------------------------------------------------ maxfiylik so'rovlari

  async privacyRequests(q: { status?: string; limit: number; offset: number }) {
    const sla = await this.settings.get('privacy_request_sla_days');
    const rows = await this.prisma.dataRequest.findMany({
      where: q.status === 'open' ? { status: { in: ['pending', 'processing'] } } : {},
      orderBy: { createdAt: 'asc' },
      take: q.limit,
      skip: q.offset,
      include: { user: { select: { displayName: true } } },
    });
    const now = Date.now();
    return rows.map((r) => {
      const due = new Date(r.createdAt.getTime() + sla * 86_400_000);
      return {
        id: r.id,
        type: r.type,
        userId: r.userId,
        userName: r.user?.displayName ?? '—',
        requestedAt: r.createdAt.toISOString(),
        dueAt: due.toISOString(),
        overdue: (r.status === 'pending' || r.status === 'processing') && due.getTime() < now,
        status:
          r.status === 'pending'
            ? 'new'
            : r.status === 'processing'
              ? 'in_progress'
              : r.status === 'cancelled'
                ? 'rejected'
                : r.status,
        resultReady: Boolean(r.resultAssetId),
        processedAt: r.processedAt?.toISOString() ?? null,
      };
    });
  }

  /**
   * start: processing (eksport — worker navbatiga). complete: eksport — natija fayli bo'lishi shart; o'chirish —
   * akkaunt anonimlashtiriladi (UsersService.anonymize, sessiyalar bekor). reject: sabab bilan.
   */
  async privacyDecide(id: string, body: z.infer<typeof privacyDecisionSchema>, user: AuthUser) {
    const r = await this.prisma.dataRequest.findUnique({ where: { id } });
    if (!r) throw Errors.notFound("So'rov topilmadi");
    if (r.status === 'completed' || r.status === 'rejected' || r.status === 'cancelled')
      throw Errors.conflict('REQUEST_CLOSED', "So'rov yopilgan");
    const now = new Date();
    if (body.decision === 'start') {
      await this.prisma.dataRequest.update({
        where: { id },
        data: { status: 'processing', processedById: user.id, notes: body.note ?? r.notes },
      });
      if (r.type === 'export' && r.userId)
        await this.jobs.dataExport({ dataRequestId: id, userId: r.userId });
    } else if (body.decision === 'reject') {
      if (!body.note) throw Errors.badRequest('REASON_REQUIRED', 'Rad etish sababi kerak');
      await this.prisma.dataRequest.update({
        where: { id },
        data: { status: 'rejected', processedById: user.id, processedAt: now, notes: body.note },
      });
    } else if (r.type === 'export') {
      const assetId = body.resultAssetId ?? r.resultAssetId;
      if (!assetId) throw Errors.conflict('EXPORT_NOT_READY', 'Eksport fayli hali tayyor emas');
      // Qo'lda berilgan fayl faqat shu xodim yuklagan va hech narsaga biriktirilmagan bo'lishi mumkin — boshqa
      // foydalanuvchining eksporti / ariza hujjatini so'rovchiga berib yuborish (va retention'da o'chirish) mumkin emas.
      const manual = body.resultAssetId !== undefined && body.resultAssetId !== r.resultAssetId;
      const a = await this.prisma.mediaAsset.findFirst({
        where: {
          id: assetId,
          bucket: this.files.bucket,
          deletedAt: null,
          status: { in: ['uploaded', 'ready'] },
          ...(manual ? { uploadedById: user.id, ownerEntityId: null } : {}),
        },
        select: { id: true },
      });
      if (!a) throw Errors.badRequest('ASSET_NOT_READY', 'Eksport fayli topilmadi');
      await this.prisma.dataRequest.update({
        where: { id },
        data: {
          status: 'completed',
          resultAssetId: assetId,
          processedById: user.id,
          processedAt: now,
          expiresAt: new Date(now.getTime() + 7 * 86_400_000),
          notes: body.note ?? r.notes,
        },
      });
    } else {
      if (!r.userId)
        throw Errors.conflict('USER_ALREADY_DELETED', "Foydalanuvchi allaqachon o'chirilgan");
      await this.users.anonymize(r.userId);
      await this.prisma.dataRequest.update({
        where: { id },
        data: {
          status: 'completed',
          processedById: user.id,
          processedAt: now,
          notes: body.note ?? r.notes,
        },
      });
    }
    await this.audit.log({
      actorUserId: user.id,
      action: `privacy.${r.type}.${body.decision}`,
      entityType: 'data_request',
      entityId: id,
      meta: { userId: r.userId },
    });
    return (await this.privacyRequests({ limit: 200, offset: 0 })).find((x) => x.id === id);
  }
}
