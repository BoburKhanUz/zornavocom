import { Injectable, Logger } from '@nestjs/common';
import type { NotificationType, Prisma, PushProvider } from '@prisma/client';
import {
  notificationDefaultEnabled,
  NOTIFICATION_TYPES,
  USER_NOTIFICATION_CHANNELS,
  type NotificationPreferenceItem,
  type NotificationView,
} from '@zornavo/shared';
import { Errors } from '../common/errors/app-exception';
import { decodeCursor, pageOf } from '../library/cursor';
import { stableUuid } from '../common/stable-uuid';
import { PrismaService } from '../prisma/prisma.service';
import { ListenerQueuesService } from './listener-queues.service';
import { notificationJobFromRow } from './notification-job';

export interface NotifyInput {
  type: NotificationType;
  titleKey: string;
  bodyKey?: string | null;
  params?: Record<string, unknown> | null;
  data?: Record<string, unknown> | null;
  imageUrl?: string | null;
  /**
   * Idempotentlik kaliti (fon vazifalari qayta urinishi uchun): bir xil kalit — bitta bildirishnoma
   * (deterministik id), takroriy chaqiruv yangisini yaratmaydi, faqat yetkazish job'ini (dedup) qayta qo'yadi.
   */
  dedupeKey?: string;
  /** Faqat shu kanallar (sozlamalar baribir hisobga olinadi). Bo'sh — barcha foydalanuvchi kanallari. */
  channels?: readonly UserChannel[];
}

type UserChannel = (typeof USER_NOTIFICATION_CHANNELS)[number];
const MAX_PUSH_TOKENS_PER_USER = 20;
const asRecord = (v: unknown) =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

/**
 * Bildirishnomalar: inbox (`notifications`), sozlamalar, push tokenlar. Yetkazish (push/email) — worker:
 * `notify()` inbox yozuvini yaratadi va `notifications` navbatiga job qo'yadi (`notificationJobSchema`).
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly queues: ListenerQueuesService,
  ) {}

  async notify(userId: string, input: NotifyInput): Promise<{ id: string }> {
    const id = input.dedupeKey ? stableUuid(`notification:${input.dedupeKey}`) : undefined;
    const data = {
      ...(id ? { id } : {}),
      userId,
      type: input.type,
      titleKey: input.titleKey,
      params: (input.params ?? undefined) as Prisma.InputJsonValue | undefined,
      data: (input.data ?? undefined) as Prisma.InputJsonValue | undefined,
      imageUrl: input.imageUrl ?? null,
    };
    const n = id
      ? await this.prisma.notification.upsert({ where: { id }, create: data, update: {} })
      : await this.prisma.notification.create({ data });
    const [prefs, chat] = await Promise.all([
      this.prisma.notificationPreference.findMany({ where: { userId, type: input.type } }),
      this.prisma.telegramChat.findUnique({ where: { userId }, select: { blockedAt: true } }),
    ]);
    const channels = USER_NOTIFICATION_CHANNELS.filter((ch) => {
      if (ch === 'telegram' && (!chat || chat.blockedAt)) return false;
      if (input.channels && !input.channels.includes(ch)) return false;
      if (input.type === 'system') return true;
      const p = prefs.find((x) => x.channel === ch);
      return p ? p.enabled : notificationDefaultEnabled(input.type, ch);
    });
    if (channels.length) {
      try {
        await this.queues.notification(notificationJobFromRow(n, channels, input.bodyKey));
      } catch (err) {
        // Inbox yozuvi bor; push keyin (worker qayta tekshiruvi) — so'rovni buzmaymiz.
        this.logger.error({ err, notificationId: n.id }, "notifications navbatiga qo'yilmadi");
      }
    }
    return { id: n.id };
  }

  toView(n: Prisma.NotificationGetPayload<object>): NotificationView {
    return {
      id: n.id,
      type: n.type,
      titleKey: n.titleKey,
      params: asRecord(n.params),
      data: asRecord(n.data),
      imageUrl: n.imageUrl,
      read: Boolean(n.readAt),
      readAt: n.readAt?.toISOString() ?? null,
      createdAt: n.createdAt.toISOString(),
    };
  }

  async list(userId: string, q: { cursor?: string; limit: number; unreadOnly: boolean }) {
    const c = decodeCursor(q.cursor);
    const rows = await this.prisma.notification.findMany({
      where: {
        userId,
        ...(q.unreadOnly ? { readAt: null } : {}),
        ...(c ? { OR: [{ createdAt: { lt: c.t } }, { createdAt: c.t, id: { lt: c.id } }] } : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: q.limit + 1,
    });
    const page = pageOf(rows, q.limit, (r) => ({ t: r.createdAt, id: r.id }));
    return { items: page.rows.map((r) => this.toView(r)), nextCursor: page.nextCursor };
  }

  async unreadCount(userId: string): Promise<{ unread: number }> {
    return { unread: await this.prisma.notification.count({ where: { userId, readAt: null } }) };
  }

  /** O'qilgan deb belgilash: faqat o'z bildirishnomalari (begona ID'lar e'tiborsiz — IDOR yo'q). */
  async markRead(
    userId: string,
    input: { ids: string[] } | { all: true },
  ): Promise<{ updated: number; unread: number }> {
    const where: Prisma.NotificationWhereInput =
      'all' in input ? { userId, readAt: null } : { userId, readAt: null, id: { in: input.ids } };
    const { count } = await this.prisma.notification.updateMany({
      where,
      data: { readAt: new Date() },
    });
    return { updated: count, ...(await this.unreadCount(userId)) };
  }

  async remove(userId: string, id: string): Promise<{ deleted: true }> {
    const { count } = await this.prisma.notification.deleteMany({ where: { id, userId } });
    if (!count) throw Errors.notFound('Bildirishnoma topilmadi');
    return { deleted: true };
  }

  // ---------- Sozlamalar ----------
  async preferences(userId: string): Promise<{ items: NotificationPreferenceItem[] }> {
    const rows = await this.prisma.notificationPreference.findMany({ where: { userId } });
    const items: NotificationPreferenceItem[] = [];
    for (const type of NOTIFICATION_TYPES) {
      if (type === 'system') continue;
      for (const channel of USER_NOTIFICATION_CHANNELS) {
        const r = rows.find((x) => x.type === type && x.channel === channel);
        items.push({
          type,
          channel,
          enabled: r ? r.enabled : notificationDefaultEnabled(type, channel),
        });
      }
    }
    return { items };
  }

  async updatePreferences(userId: string, items: NotificationPreferenceItem[]) {
    if (items.some((i) => i.type === 'system'))
      throw Errors.badRequest('NOTIFICATION_TYPE_LOCKED', "Tizim xabarlarini o'chirib bo'lmaydi");
    await this.prisma.$transaction(
      items.map((i) =>
        this.prisma.notificationPreference.upsert({
          where: { userId_type_channel: { userId, type: i.type, channel: i.channel } },
          create: { userId, type: i.type, channel: i.channel, enabled: i.enabled },
          update: { enabled: i.enabled },
        }),
      ),
    );
    return this.preferences(userId);
  }

  // ---------- Push tokenlar ----------
  /** Token qurilmaga tegishli: boshqa akkauntda bo'lsa, joriy foydalanuvchiga o'tkaziladi (qurilmada akkaunt almashgan). */
  async registerPushToken(
    userId: string,
    input: { provider: PushProvider; token: string; locale?: string },
    installId: string | null,
  ) {
    const device = installId
      ? await this.prisma.device.findUnique({
          where: { userId_installId: { userId, installId } },
          select: { id: true },
        })
      : null;
    const now = new Date();
    const t = await this.prisma.pushToken.upsert({
      where: { token: input.token },
      create: {
        userId,
        provider: input.provider,
        token: input.token,
        locale: input.locale ?? null,
        deviceId: device?.id ?? null,
      },
      update: {
        userId,
        provider: input.provider,
        locale: input.locale ?? null,
        deviceId: device?.id ?? null,
        lastSeenAt: now,
        revokedAt: null,
      },
      select: { id: true },
    });
    // Eskilarini tozalash (bitta foydalanuvchida ko'pi bilan 20 ta faol token).
    const extra = await this.prisma.pushToken.findMany({
      where: { userId, revokedAt: null },
      orderBy: { lastSeenAt: 'desc' },
      skip: MAX_PUSH_TOKENS_PER_USER,
      select: { id: true },
    });
    if (extra.length)
      await this.prisma.pushToken.deleteMany({ where: { id: { in: extra.map((e) => e.id) } } });
    return { id: t.id, registered: true as const };
  }

  async unregisterPushToken(userId: string, token: string): Promise<{ removed: boolean }> {
    const { count } = await this.prisma.pushToken.deleteMany({ where: { token, userId } });
    return { removed: count > 0 };
  }
}
