import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type {
  CreateSupportTicket,
  SupportAttachmentLimits,
  SupportAttachmentUpload,
  SupportReply,
  UserSupportTicket,
  UserSupportTicketDetail,
  UserSupportTicketList,
} from '@zornavo/shared';
import { PrivateFilesService } from '../admin/common/private-files.service';
import { AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors/app-exception';
import type { RequestMeta } from '../common/http/request-meta';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';

/** Foydalanuvchiga ko'rinadigan xabarlar: ichki (xodimlar uchun) izohlar hech qachon qaytarilmaydi. */
const publicMessages = {
  where: { isInternal: false },
  orderBy: { createdAt: 'asc' },
  take: 500,
  select: { id: true, isStaff: true, body: true, attachmentAssetIds: true, createdAt: true },
} satisfies Prisma.SupportTicket$messagesArgs;

const lastMessage = {
  where: { isInternal: false },
  orderBy: { createdAt: 'desc' },
  take: 1,
  select: { isStaff: true, createdAt: true },
} satisfies Prisma.SupportTicket$messagesArgs;

type TicketRow = Prisma.SupportTicketGetPayload<{ include: { messages: typeof lastMessage } }>;

/**
 * Tinglovchi murojaatlari (`support_tickets` / `ticket_messages`) — admin "Qo'llab-quvvatlash" sahifasi aynan shu
 * jadvallarni o'qiydi. Har bir amal faqat murojaat egasiga (boshqasiniki — 404, IDOR yo'q). Ilovalar — maxfiy
 * bucket (`POST /support/attachments` + `/media/uploads/:id/complete`), yuklab olish 60 soniyalik havola orqali.
 */
@Injectable()
export class SupportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly files: PrivateFilesService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
  ) {}

  private summary(t: TicketRow): UserSupportTicket {
    const last = t.messages[0];
    return {
      id: t.id,
      number: t.number,
      subject: t.subject,
      category: t.category,
      status: t.status,
      createdAt: t.createdAt.toISOString(),
      updatedAt: t.updatedAt.toISOString(),
      lastMessageAt: last?.createdAt.toISOString() ?? null,
      awaitingYou:
        t.status === 'pending_user' ||
        (Boolean(last?.isStaff) && t.status !== 'resolved' && t.status !== 'closed'),
    };
  }

  async list(userId: string, q: { limit: number; offset: number }): Promise<UserSupportTicketList> {
    const rows = await this.prisma.supportTicket.findMany({
      where: { userId },
      orderBy: { updatedAt: 'desc' },
      take: q.limit,
      skip: q.offset,
      include: { messages: lastMessage },
    });
    return { items: rows.map((t) => this.summary(t)) };
  }

  async detail(userId: string, id: string): Promise<UserSupportTicketDetail> {
    const t = await this.prisma.supportTicket.findFirst({
      where: { id, userId },
      include: { messages: publicMessages },
    });
    if (!t) throw Errors.notFound('Murojaat topilmadi');
    const assetIds = [...new Set(t.messages.flatMap((m) => m.attachmentAssetIds))];
    const assets = assetIds.length
      ? await this.prisma.mediaAsset.findMany({
          where: { id: { in: assetIds }, deletedAt: null },
          select: { id: true, originalFilename: true, mimeType: true },
        })
      : [];
    const byId = new Map(assets.map((a) => [a.id, a]));
    const last = t.messages[t.messages.length - 1];
    return {
      ...this.summary({
        ...t,
        messages: last ? [{ isStaff: last.isStaff, createdAt: last.createdAt }] : [],
      }),
      messages: t.messages.map((m) => ({
        id: m.id,
        fromStaff: m.isStaff,
        body: m.body,
        attachments: m.attachmentAssetIds.flatMap((aid) => {
          const a = byId.get(aid);
          return a
            ? [
                {
                  id: a.id,
                  filename: a.originalFilename ?? 'file',
                  contentType: a.mimeType ?? null,
                },
              ]
            : [];
        }),
        createdAt: m.createdAt.toISOString(),
      })),
    };
  }

  async create(
    userId: string,
    input: CreateSupportTicket,
    meta: RequestMeta,
  ): Promise<UserSupportTicketDetail> {
    const [perDay, openMax] = await Promise.all([
      this.settings.get('support_tickets_per_day'),
      this.settings.get('support_open_tickets_max'),
    ]);
    const [today, open] = await Promise.all([
      this.prisma.supportTicket.count({
        where: { userId, createdAt: { gt: new Date(Date.now() - 86_400_000) } },
      }),
      this.prisma.supportTicket.count({
        where: { userId, status: { in: ['open', 'pending_user', 'pending_staff'] } },
      }),
    ]);
    if (today >= perDay)
      throw Errors.tooManyRequests(
        3600,
        'SUPPORT_RATE_LIMITED',
        "Bugun juda ko'p murojaat yuborildi. Keyinroq urinib ko'ring",
      );
    if (open >= openMax)
      throw Errors.conflict(
        'SUPPORT_TOO_MANY_OPEN',
        "Ochiq murojaatlaringiz juda ko'p — avval mavjudlariga javob kuting",
      );
    const attachments = input.attachmentAssetIds ?? [];
    await this.assertAttachments(userId, attachments);
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, phone: true, locale: true },
    });
    const t = await this.prisma.$transaction(async (tx) => {
      const ticket = await tx.supportTicket.create({
        data: {
          userId,
          subject: input.subject,
          category: input.category,
          relatedType: input.relatedType ?? null,
          relatedId: input.relatedId ?? null,
          locale: user?.locale ?? null,
          // Kontakt — xodim javobi bildirishnoma bilan ham boradi; bu yerda faqat murojaat vaqtidagi qiymat.
          contactEmail: user?.email ?? null,
          contactPhone: user?.phone ?? null,
          messages: {
            create: { authorUserId: userId, body: input.body, attachmentAssetIds: attachments },
          },
        },
      });
      if (attachments.length)
        await tx.mediaAsset.updateMany({
          where: { id: { in: attachments } },
          data: { ownerEntityType: 'support_ticket', ownerEntityId: ticket.id },
        });
      return ticket;
    });
    // Mavzu/matn auditga yozilmaydi (PII bo'lishi mumkin).
    await this.audit.log({
      actorUserId: userId,
      action: 'support.ticket_created',
      entityType: 'support_ticket',
      entityId: t.id,
      meta: { category: input.category },
      ip: meta.ip,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return this.detail(userId, t.id);
  }

  async reply(userId: string, id: string, input: SupportReply): Promise<UserSupportTicketDetail> {
    const t = await this.prisma.supportTicket.findFirst({
      where: { id, userId },
      select: { id: true, status: true },
    });
    if (!t) throw Errors.notFound('Murojaat topilmadi');
    if (t.status === 'closed') throw Errors.conflict('TICKET_CLOSED', 'Murojaat yopilgan');
    const attachments = input.attachmentAssetIds ?? [];
    await this.assertAttachments(userId, attachments);
    await this.prisma.$transaction([
      this.prisma.ticketMessage.create({
        data: {
          ticketId: id,
          authorUserId: userId,
          body: input.body,
          attachmentAssetIds: attachments,
        },
      }),
      // Foydalanuvchi javobi — navbat xodimga o'tadi (hal qilingan murojaat qayta ochiladi).
      this.prisma.supportTicket.update({
        where: { id },
        data: { status: 'pending_staff', resolvedAt: null },
      }),
      this.prisma.mediaAsset.updateMany({
        where: { id: { in: attachments } },
        data: { ownerEntityType: 'support_ticket', ownerEntityId: id },
      }),
    ]);
    return this.detail(userId, id);
  }

  /** Foydalanuvchi muammo hal bo'lganini belgilaydi (keyin yozsa — qayta ochiladi). */
  async resolve(userId: string, id: string): Promise<UserSupportTicketDetail> {
    const t = await this.prisma.supportTicket.findFirst({
      where: { id, userId },
      select: { id: true, status: true },
    });
    if (!t) throw Errors.notFound('Murojaat topilmadi');
    if (t.status !== 'resolved' && t.status !== 'closed') {
      await this.prisma.supportTicket.update({
        where: { id },
        data: { status: 'resolved', resolvedAt: new Date() },
      });
    }
    return this.detail(userId, id);
  }

  /** Ilova chegaralari (`settings.support_attachment_limits`) — klientlar fayl tanlashda shu qiymatlarni ishlatadi. */
  limits(): Promise<SupportAttachmentLimits> {
    return this.settings.get('support_attachment_limits');
  }

  /** Tur va hajm sozlamadagi chegaralar bilan tekshiriladi; haqiqiy tur — yuklash tugaganda (magic bytes). */
  async attachmentUpload(userId: string, body: SupportAttachmentUpload) {
    const limits = await this.limits();
    if (limits.maxCount === 0 || !(limits.types as readonly string[]).includes(body.contentType)) {
      throw Errors.badRequest(
        'ATTACHMENT_TYPE_NOT_ALLOWED',
        "Bu turdagi faylni biriktirib bo'lmaydi",
        { allowed: limits.types },
      );
    }
    if (body.sizeBytes > limits.maxBytes)
      throw Errors.badRequest('ATTACHMENT_TOO_LARGE', 'Fayl juda katta', {
        maxBytes: limits.maxBytes,
      });
    return this.files.createUpload(userId, { ...body, usage: 'other' });
  }

  /** Faqat o'z murojaatining ochiq (ichki bo'lmagan) xabaridagi ilova. */
  async attachmentUrl(userId: string, ticketId: string, assetId: string) {
    const msg = await this.prisma.ticketMessage.findFirst({
      where: {
        ticketId,
        isInternal: false,
        attachmentAssetIds: { has: assetId },
        ticket: { userId },
      },
      select: { id: true },
    });
    const asset = msg
      ? await this.prisma.mediaAsset.findFirst({
          where: { id: assetId, bucket: this.files.bucket, deletedAt: null },
          select: { storageKey: true, originalFilename: true },
        })
      : null;
    if (!asset) throw Errors.notFound('Ilova topilmadi');
    return this.files.downloadUrl(asset.storageKey, asset.originalFilename);
  }

  /** Ilovalar: shu foydalanuvchi yuklagan, maxfiy bucketda, yuklangan va hali hech narsaga biriktirilmagan. */
  private async assertAttachments(userId: string, ids: string[]) {
    if (!ids.length) return;
    const { maxCount } = await this.limits();
    if (new Set(ids).size > maxCount)
      throw Errors.badRequest('ATTACHMENTS_TOO_MANY', "Ilovalar soni juda ko'p", { maxCount });
    const ok = await this.prisma.mediaAsset.count({
      where: {
        id: { in: ids },
        bucket: this.files.bucket,
        usage: 'other',
        uploadedById: userId,
        ownerEntityId: null,
        status: { in: ['uploaded', 'ready'] },
        deletedAt: null,
      },
    });
    if (ok !== new Set(ids).size)
      throw Errors.badRequest('ATTACHMENT_INVALID', 'Ilova topilmadi yoki yuklanmagan');
  }
}
