import { Injectable } from '@nestjs/common';
import { Prisma, type NotificationChannel, type NotificationType } from '@prisma/client';
import { JOBS, pushAudienceSchema, type ParsedJobPayload } from '@zornavo/shared';
import { notificationJobFromRow } from '../../../api/src/notifications/notification-job';
import { NotificationsService } from '../../../api/src/notifications/notifications.service';
import { PrismaService } from '../../../api/src/prisma/prisma.service';
import { SettingsService } from '../../../api/src/settings/settings.service';
import { SmsService } from '../../../api/src/sms/sms.service';
import { WorkerConfig } from '../config/worker-config.service';
import { errorMessage, PermanentJobError } from '../common/errors';
import type { JobContext, JobHandlers, QueueProcessor } from '../common/job-runner';
import { WorkerMetrics } from '../common/metrics';
import { QueueService } from '../common/queues';
import { stableUuid } from '../common/stable-uuid';
import { runArtistWeekly } from './artist-weekly';
import { ExpoPushClient, isExpoToken, type ExpoMessage } from './expo-push';
import { runLegalChangeNotify } from './legal-change';
import { Mailer } from './mailer';
import {
  channelAllowed,
  DEFAULT_CHANNELS,
  effectiveQuietHours,
  quietDelayMs,
  TRANSACTIONAL,
} from './policy';
import { telegramReach, userConds } from '../../../api/src/admin/campaigns/campaign-audience';
import { telegramButton, TelegramSender } from './telegram-sender';
import { renderEmail, renderText } from './templates';

/** Push kvitansiyalarini (receipts) tekshirish kechikishi — Expo tavsiyasi ~15 daqiqa. */
const RECEIPT_DELAY_MS = 15 * 60_000;

type NotificationRow = Prisma.NotificationGetPayload<{
  include: {
    user: {
      select: {
        id: true;
        locale: true;
        email: true;
        emailVerifiedAt: true;
        phone: true;
        phoneVerifiedAt: true;
        status: true;
        deletedAt: true;
        preferences: true;
      };
    };
  };
}>;

interface PushTarget {
  deliveryId: string;
  tokenId: string;
  token: string;
  message: ExpoMessage;
}

/**
 * notifications navbati: bildirishnomalarni kanallar bo'yicha yetkazish (outbox: API `notifications` va
 * `notification_deliveries(pending)` yozadi, worker yuboradi), tranzaksion bildirishnoma yaratish, reliz
 * fan-out (obunachilarga bo'laklab, millionlab qatorni bir yo'la yozmasdan), push kvitansiyalari, kampaniyalar.
 * Foydalanuvchi sozlamalari (notification_preferences) va sokin soatlar hisobga olinadi.
 */
@Injectable()
export class NotificationsProcessor implements QueueProcessor {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly sms: SmsService,
    private readonly push: ExpoPushClient,
    private readonly mailer: Mailer,
    private readonly queues: QueueService,
    private readonly metrics: WorkerMetrics,
    private readonly config: WorkerConfig,
    private readonly notifications: NotificationsService,
    private readonly telegram: TelegramSender,
  ) {}

  handlers(): JobHandlers {
    return {
      [JOBS.deliverNotification]: (d, ctx) => this.deliverNotification(d, ctx),
      [JOBS.releaseFanout]: (d, ctx) => this.releaseFanout(d, ctx),
      [JOBS.releaseFanoutChunk]: (d, ctx) => this.releaseFanoutChunk(d, ctx),
      [JOBS.pushReceipts]: (d) => this.pushReceipts(d),
      [JOBS.sendCampaign]: (d, ctx) => this.sendCampaign(d, ctx),
      [JOBS.artistWeekly]: (d, ctx) =>
        runArtistWeekly(
          {
            prisma: this.prisma,
            settings: this.settings,
            notifications: this.notifications,
            studioUrl: this.config.get('STUDIO_ARTIST_URL'),
          },
          d.now ? new Date(d.now) : new Date(),
          ctx,
        ),
      [JOBS.legalChangeNotify]: (d, ctx) =>
        runLegalChangeNotify(
          {
            prisma: this.prisma,
            settings: this.settings,
            notifications: this.notifications,
            queues: this.queues,
          },
          d,
          ctx,
        ),
    };
  }

  // ------------------------------------------------------------------ yetkazish

  private loadNotification(id: string): Promise<NotificationRow | null> {
    return this.prisma.notification.findUnique({
      where: { id },
      include: {
        user: {
          select: {
            id: true,
            locale: true,
            email: true,
            emailVerifiedAt: true,
            phone: true,
            phoneVerifiedAt: true,
            status: true,
            deletedAt: true,
            preferences: true,
          },
        },
      },
    });
  }

  async deliverNotification(
    data: ParsedJobPayload<typeof JOBS.deliverNotification>,
    ctx: JobContext,
  ): Promise<Record<string, string>> {
    // Payload (API `notificationJobSchema`) faqat ID va kanallar uchun; matn/parametrlar DB'dagi qatordan (haqiqat manbai).
    const n = await this.loadNotification(data.notificationId);
    if (!n) throw new PermanentJobError('NOTIFICATION_NOT_FOUND', data.notificationId);
    if (n.userId !== data.userId)
      throw new PermanentJobError('NOTIFICATION_USER_MISMATCH', data.notificationId);
    return this.deliver(n, data.channels as NotificationChannel[], ctx);
  }

  /** Kanal → natija (`sent`, `skipped:<sabab>`, `deferred`, `failed`). */
  async deliver(
    n: NotificationRow,
    requested: NotificationChannel[] | undefined,
    ctx: JobContext,
  ): Promise<Record<string, string>> {
    const result: Record<string, string> = {};
    if (n.user.deletedAt || n.user.status !== 'active') {
      await this.prisma.notificationDelivery.updateMany({
        where: { notificationId: n.id, status: 'pending' },
        data: { status: 'skipped', error: 'user_inactive' },
      });
      await this.prisma.notificationDelivery.createMany({
        data: [
          {
            id: stableUuid(`delivery:${n.id}:in_app:`),
            notificationId: n.id,
            channel: 'in_app',
            status: 'skipped',
            error: 'user_inactive',
          },
        ],
        skipDuplicates: true,
      });
      return { all: 'skipped:user_inactive' };
    }
    let channels = requested;
    if (!channels?.length) {
      const pending = await this.prisma.notificationDelivery.findMany({
        where: { notificationId: n.id, status: 'pending' },
        select: { channel: true },
      });
      channels = pending.length
        ? [...new Set(pending.map((p) => p.channel))]
        : DEFAULT_CHANNELS[n.type];
    }
    const prefs = new Map(
      (
        await this.prisma.notificationPreference.findMany({
          where: { userId: n.userId, type: n.type },
          select: { channel: true, enabled: true },
        })
      ).map((p) => [p.channel, p.enabled]),
    );
    const quiet = effectiveQuietHours(
      await this.settings.get('notification_quiet_hours'),
      n.user.preferences,
    );
    const delay = TRANSACTIONAL.has(n.type) ? 0 : quietDelayMs(quiet, new Date());
    const deferred: NotificationChannel[] = [];
    const text = renderText(n.titleKey, n.user.locale, n.params as Record<string, unknown> | null);
    let transientError: Error | null = null;

    for (const channel of channels) {
      if (channel === 'in_app') {
        // Inbox — `notifications` qatorining o'zi; yetkazish qatori dispatcher qayta navbatga qo'ymasligi uchun.
        await this.prisma.notificationDelivery.updateMany({
          where: { notificationId: n.id, channel: 'in_app', status: 'pending' },
          data: { status: 'delivered', sentAt: new Date() },
        });
        await this.prisma.notificationDelivery.createMany({
          data: [
            {
              id: stableUuid(`delivery:${n.id}:in_app:`),
              notificationId: n.id,
              channel: 'in_app',
              status: 'delivered',
              sentAt: new Date(),
            },
          ],
          skipDuplicates: true,
        });
        result.in_app = 'sent';
        continue;
      }
      if (!channelAllowed(n.type, channel, prefs.get(channel))) {
        await this.markChannel(n.id, channel, 'skipped', 'preference');
        result[channel] = 'skipped:preference';
        continue;
      }
      if ((channel === 'push' || channel === 'telegram') && delay > 0) {
        deferred.push(channel);
        result[channel] = 'deferred';
        continue;
      }
      try {
        result[channel] = await this.sendChannel(n, channel, text, ctx);
        // API yozgan umumiy `pending` qator yopiladi — aks holda dispatcher shu bildirishnomani qayta-qayta oladi.
        await this.prisma.notificationDelivery.updateMany({
          where: { notificationId: n.id, channel, status: 'pending', pushTokenId: null },
          data: { status: 'skipped', error: 'merged' },
        });
      } catch (err) {
        transientError = err as Error;
        result[channel] = 'failed';
        ctx.log.warn(
          { notificationId: n.id, channel, err: errorMessage(err, 300) },
          'yetkazish xatosi (qayta uriniladi)',
        );
      }
    }
    if (deferred.length) {
      const day = new Date().toISOString().slice(0, 10);
      await this.queues.add(JOBS.deliverNotification, notificationJobFromRow(n, deferred), {
        delay,
        jobId: `notif-${n.id}-quiet-${day}`,
      });
    }
    if (transientError) throw transientError;
    return result;
  }

  private async sendChannel(
    n: NotificationRow,
    channel: NotificationChannel,
    text: { title: string; body: string },
    ctx: JobContext,
  ): Promise<string> {
    switch (channel) {
      case 'push':
        return this.sendPushToUser(n, text, ctx);
      case 'email': {
        const row = await this.claimDelivery(n.id, channel, null);
        if (!row) return 'sent';
        if (!this.mailer.isConfigured())
          return this.finish(row, channel, 'skipped', 'not_configured');
        if (!n.user.email || !n.user.emailVerifiedAt)
          return this.finish(row, channel, 'skipped', 'no_verified_email');
        const mail = renderEmail(
          n.titleKey,
          n.user.locale,
          n.params as Record<string, unknown> | null,
          this.linkFor(n.data),
          { webUrl: this.config.get('PUBLIC_WEB_URL') },
        );
        try {
          const { messageId } = await this.mailer.send({ to: n.user.email, ...mail });
          return this.finish(row, channel, 'sent', null, messageId);
        } catch (err) {
          await this.finish(row, channel, 'failed', errorMessage(err, 500));
          throw err;
        }
      }
      case 'sms': {
        const row = await this.claimDelivery(n.id, channel, null);
        if (!row) return 'sent';
        if (!n.user.phone || !n.user.phoneVerifiedAt)
          return this.finish(row, channel, 'skipped', 'no_verified_phone');
        try {
          await this.sms.send(n.user.phone, `${text.title}: ${text.body}`.slice(0, 480), {
            purpose: `notify_${n.type}`.slice(0, 32),
          });
          return this.finish(row, channel, 'sent', null);
        } catch (err) {
          await this.finish(row, channel, 'failed', errorMessage(err, 500));
          throw err;
        }
      }
      case 'telegram': {
        const chat = await this.prisma.telegramChat.findUnique({ where: { userId: n.userId } });
        // Ulanmaganlar (ko'pchilik) uchun ortiqcha yetkazish qatori yozilmaydi.
        if (!chat) return 'skipped:no_chat';
        if (chat.blockedAt) return 'skipped:blocked';
        const row = await this.claimDelivery(n.id, channel, null);
        if (!row) return 'sent';
        try {
          const r = await this.telegram.notify(chat.telegramId, {
            ...text,
            imageUrl: n.imageUrl,
            url: this.linkFor(n.data) ?? this.config.get('PUBLIC_WEB_URL'),
            button: telegramButton(n.type, n.user.locale),
          });
          if (r.kind === 'blocked') {
            await this.prisma.telegramChat.updateMany({
              where: { telegramId: chat.telegramId },
              data: { blockedAt: new Date() },
            });
            return this.finish(row, channel, 'skipped', 'blocked');
          }
          if (r.kind === 'not_configured')
            return this.finish(row, channel, 'skipped', 'not_configured');
          return this.finish(row, channel, 'sent', null, String(r.messageId));
        } catch (err) {
          await this.finish(row, channel, 'failed', errorMessage(err, 500));
          throw err;
        }
      }
      default:
        await this.markChannel(n.id, channel, 'skipped', 'unsupported_channel');
        return 'skipped:unsupported_channel';
    }
  }

  private linkFor(data: unknown): string | null {
    const d = (data ?? {}) as Record<string, unknown>;
    const web = this.config.get('PUBLIC_WEB_URL').replace(/\/$/, '');
    // Kampaniya havolasi: https://… yoki ilova havolasi (zornavo://album/… → saytdagi shu sahifa).
    if (typeof d.deepLink === 'string') {
      if (d.deepLink.startsWith('https://')) return d.deepLink;
      if (d.deepLink.startsWith('zornavo://'))
        return `${web}/${d.deepLink.slice('zornavo://'.length).replace(/^\/+/, '')}`;
    }
    if (typeof d.url === 'string' && /^https:\/\//.test(d.url)) return d.url;
    // `route` (bildirishnomalar) yoki `link` (billing SubscriptionLifecycle) — sayt ichidagi yo'l.
    const path = typeof d.route === 'string' ? d.route : typeof d.link === 'string' ? d.link : null;
    if (path && path.startsWith('/') && !path.startsWith('//')) return `${web}${path}`;
    return null;
  }

  /**
   * Yetkazish qatori (deterministik id — qayta urinishda dublikat yo'q). Allaqachon yakunlangan bo'lsa `null`.
   */
  private async claimDelivery(
    notificationId: string,
    channel: NotificationChannel,
    pushTokenId: string | null,
  ): Promise<{ id: string } | null> {
    const id = stableUuid(`delivery:${notificationId}:${channel}:${pushTokenId ?? ''}`);
    await this.prisma.notificationDelivery.createMany({
      data: [{ id, notificationId, channel, pushTokenId, status: 'pending' }],
      skipDuplicates: true,
    });
    // Kanal bo'yicha umumiy pending qator (API yozgan) bo'lsa ham shu yetkazishga birlashtiriladi.
    const row = await this.prisma.notificationDelivery.findUnique({
      where: { id },
      select: { id: true, status: true },
    });
    if (!row || row.status === 'sent' || row.status === 'delivered' || row.status === 'skipped')
      return null;
    return row;
  }

  private async finish(
    row: { id: string },
    channel: NotificationChannel,
    status: 'sent' | 'failed' | 'skipped',
    error: string | null,
    providerMessageId?: string,
  ): Promise<string> {
    await this.prisma.notificationDelivery.update({
      where: { id: row.id },
      data: {
        status,
        error,
        providerMessageId: providerMessageId?.slice(0, 255),
        sentAt: status === 'sent' ? new Date() : null,
      },
    });
    this.metrics.notificationsSent.inc({ channel, status });
    return status === 'sent' ? 'sent' : `${status}${error ? `:${error.split(':')[0]}` : ''}`;
  }

  /** API yozgan umumiy `pending` qatorlarni (pushTokenId yo'q) yakunlash. */
  private async markChannel(
    notificationId: string,
    channel: NotificationChannel,
    status: 'skipped' | 'sent',
    reason: string,
  ): Promise<void> {
    const updated = await this.prisma.notificationDelivery.updateMany({
      where: { notificationId, channel, status: 'pending' },
      data: { status, error: reason },
    });
    if (!updated.count && status === 'skipped') {
      await this.prisma.notificationDelivery.createMany({
        data: [
          {
            id: stableUuid(`delivery:${notificationId}:${channel}:`),
            notificationId,
            channel,
            status,
            error: reason,
          },
        ],
        skipDuplicates: true,
      });
    }
    this.metrics.notificationsSent.inc({ channel, status });
  }

  private async sendPushToUser(
    n: NotificationRow,
    text: { title: string; body: string },
    ctx: JobContext,
  ): Promise<string> {
    const tokens = await this.prisma.pushToken.findMany({
      where: { userId: n.userId, revokedAt: null },
      select: { id: true, token: true, provider: true },
    });
    const expo = tokens.filter((t) => t.provider === 'expo' || isExpoToken(t.token));
    if (!expo.length) {
      await this.markChannel(n.id, 'push', 'skipped', 'no_token');
      return 'skipped:no_token';
    }
    const targets: PushTarget[] = [];
    for (const t of expo) {
      const row = await this.claimDelivery(n.id, 'push', t.id);
      if (!row) continue;
      targets.push({
        deliveryId: row.id,
        tokenId: t.id,
        token: t.token,
        message: this.pushMessage(n.id, n.type, t.token, text, n.data),
      });
    }
    // API yozgan umumiy push qatori — token bo'yicha qatorlar bilan almashtirildi.
    await this.prisma.notificationDelivery.updateMany({
      where: { notificationId: n.id, channel: 'push', pushTokenId: null, status: 'pending' },
      data: { status: 'skipped', error: 'expanded_per_token' },
    });
    const sent = await this.sendPushTargets(targets, ctx);
    return sent > 0 ? 'sent' : targets.length ? 'failed' : 'sent';
  }

  private pushMessage(
    notificationId: string,
    type: NotificationType,
    token: string,
    text: { title: string; body: string },
    data: unknown,
  ): ExpoMessage {
    return {
      to: token,
      title: text.title,
      body: text.body,
      sound: 'default',
      priority: TRANSACTIONAL.has(type) ? 'high' : 'default',
      channelId: type === 'marketing' ? 'marketing' : 'default',
      data: { notificationId, type, ...((data as Record<string, unknown>) ?? {}) },
    };
  }

  /** Expo'ga yuborish, natijalarni yozish, noto'g'ri tokenlarni bekor qilish; kvitansiya tekshiruvi rejalashtiriladi. */
  private async sendPushTargets(targets: PushTarget[], ctx: JobContext): Promise<number> {
    if (!targets.length) return 0;
    const tickets = await this.push.send(targets.map((t) => t.message));
    const ok: { id: string; ticket: string }[] = [];
    const failed: { id: string; error: string }[] = [];
    const revoke: string[] = [];
    tickets.forEach((tk, i) => {
      const t = targets[i];
      if (tk.status === 'ok') ok.push({ id: t.deliveryId, ticket: tk.id });
      else {
        failed.push({
          id: t.deliveryId,
          error: `${tk.details?.error ?? 'error'}: ${tk.message}`.slice(0, 500),
        });
        if (tk.details?.error === 'DeviceNotRegistered') revoke.push(t.tokenId);
      }
    });
    const now = new Date();
    for (let i = 0; i < ok.length; i += 200) {
      await this.prisma.$transaction(
        ok.slice(i, i + 200).map((o) =>
          this.prisma.notificationDelivery.update({
            where: { id: o.id },
            data: { status: 'sent', providerMessageId: o.ticket, sentAt: now, error: null },
          }),
        ),
      );
    }
    for (let i = 0; i < failed.length; i += 200) {
      await this.prisma.$transaction(
        failed.slice(i, i + 200).map((f) =>
          this.prisma.notificationDelivery.update({
            where: { id: f.id },
            data: { status: 'failed', error: f.error },
          }),
        ),
      );
    }
    if (revoke.length)
      await this.prisma.pushToken.updateMany({
        where: { id: { in: revoke } },
        data: { revokedAt: now },
      });
    this.metrics.notificationsSent.inc({ channel: 'push', status: 'sent' }, ok.length);
    if (failed.length)
      this.metrics.notificationsSent.inc({ channel: 'push', status: 'failed' }, failed.length);
    for (let i = 0; i < ok.length; i += 1000) {
      const ids = ok.slice(i, i + 1000).map((o) => o.id);
      await this.queues.add(
        JOBS.pushReceipts,
        { deliveryIds: ids },
        { delay: RECEIPT_DELAY_MS, jobId: `receipts-${stableUuid(ids.join(','))}` },
      );
    }
    if (revoke.length)
      ctx.log.info({ revoked: revoke.length }, "ro'yxatdan chiqqan push tokenlar bekor qilindi");
    return ok.length;
  }

  async pushReceipts(
    data: ParsedJobPayload<typeof JOBS.pushReceipts>,
  ): Promise<{ delivered: number; failed: number }> {
    const rows = await this.prisma.notificationDelivery.findMany({
      where: { id: { in: data.deliveryIds }, status: 'sent', providerMessageId: { not: null } },
      select: { id: true, providerMessageId: true, pushTokenId: true },
    });
    if (!rows.length) return { delivered: 0, failed: 0 };
    const receipts = await this.push.receipts(rows.map((r) => r.providerMessageId!));
    let delivered = 0;
    let failed = 0;
    const revoke: string[] = [];
    for (const r of rows) {
      const rc = receipts[r.providerMessageId!];
      if (!rc) continue; // hali tayyor emas
      if (rc.status === 'ok') {
        delivered++;
        await this.prisma.notificationDelivery.update({
          where: { id: r.id },
          data: { status: 'delivered' },
        });
      } else {
        failed++;
        await this.prisma.notificationDelivery.update({
          where: { id: r.id },
          data: {
            status: 'failed',
            error: `${rc.details?.error ?? 'error'}: ${rc.message}`.slice(0, 500),
          },
        });
        if (rc.details?.error === 'DeviceNotRegistered' && r.pushTokenId)
          revoke.push(r.pushTokenId);
      }
    }
    if (revoke.length)
      await this.prisma.pushToken.updateMany({
        where: { id: { in: revoke } },
        data: { revokedAt: new Date() },
      });
    return { delivered, failed };
  }

  // ------------------------------------------------------------------ reliz fan-out

  private async releaseInfo(targetType: 'album' | 'track', targetId: string) {
    const now = new Date();
    if (targetType === 'album') {
      const a = await this.prisma.album.findFirst({
        where: {
          id: targetId,
          status: 'published',
          deletedAt: null,
          OR: [{ releaseAt: null }, { releaseAt: { lte: now } }],
        },
        select: {
          id: true,
          title: true,
          cover: { select: { storageKey: true } },
          artists: {
            where: { role: 'primary' },
            orderBy: { position: 'asc' },
            select: { artist: { select: { id: true, name: true } } },
          },
        },
      });
      return a
        ? {
            title: a.title,
            artists: a.artists.map((x) => x.artist),
            cover: a.cover?.storageKey ?? null,
            route: `/album/${a.id}`,
          }
        : null;
    }
    const t = await this.prisma.track.findFirst({
      where: {
        id: targetId,
        status: 'published',
        deletedAt: null,
        OR: [{ releaseAt: null }, { releaseAt: { lte: now } }],
      },
      select: {
        id: true,
        title: true,
        cover: { select: { storageKey: true } },
        artists: {
          where: { role: 'primary' },
          orderBy: { position: 'asc' },
          select: { artist: { select: { id: true, name: true } } },
        },
      },
    });
    return t
      ? {
          title: t.title,
          artists: t.artists.map((x) => x.artist),
          cover: t.cover?.storageKey ?? null,
          route: `/track/${t.id}`,
        }
      : null;
  }

  async releaseFanout(
    data: ParsedJobPayload<typeof JOBS.releaseFanout>,
    ctx: JobContext,
  ): Promise<{ artists: number; deferredMs: number }> {
    const info = await this.releaseInfo(data.targetType, data.targetId);
    if (!info) return { artists: 0, deferredMs: 0 }; // nashr etilmagan/olib tashlangan — jim o'tkaziladi
    const chunkSize = await this.settings.get('release_fanout_chunk_size');
    // Reliz e'loni marketingga yaqin: global sokin soatlarda boshlanmaydi (in-app ham, push ham keyin).
    const delay = quietDelayMs(await this.settings.get('notification_quiet_hours'), new Date());
    await this.queues.addBulk(
      JOBS.releaseFanoutChunk,
      info.artists.map((a) => ({
        data: {
          targetType: data.targetType,
          targetId: data.targetId,
          artistId: a.id,
          afterUserId: null,
          chunkSize,
        },
        opts: { delay, jobId: `fanout-${data.targetType}-${data.targetId}-${a.id}-start` },
      })),
    );
    ctx.log.info(
      { target: data.targetId, artists: info.artists.length, delay },
      'reliz fan-out boshlandi',
    );
    return { artists: info.artists.length, deferredMs: delay };
  }

  /**
   * Bitta bo'lak: `chunkSize` ta obunachi (keyset — userId bo'yicha), har biriga in-app bildirishnoma
   * (deterministik id → qayta bajarishda dublikat yo'q, bir nechta artistli relizda ham bitta) va push.
   * Keyingi bo'lak alohida vazifa — xotira va tranzaksiyalar kichik.
   */
  async releaseFanoutChunk(
    data: ParsedJobPayload<typeof JOBS.releaseFanoutChunk>,
    ctx: JobContext,
  ): Promise<{ users: number; created: number; pushed: number; next: boolean }> {
    const info = await this.releaseInfo(data.targetType, data.targetId);
    if (!info) return { users: 0, created: 0, pushed: 0, next: false };
    const artistName = info.artists
      .map((a) => a.name)
      .join(', ')
      .slice(0, 200);
    const followers = await this.prisma.artistFollow.findMany({
      where: {
        artistId: data.artistId,
        notify: true,
        ...(data.afterUserId ? { userId: { gt: data.afterUserId } } : {}),
        user: { deletedAt: null, status: 'active' },
      },
      select: { userId: true, user: { select: { locale: true } } },
      orderBy: { userId: 'asc' },
      take: data.chunkSize,
    });
    if (!followers.length) return { users: 0, created: 0, pushed: 0, next: false };

    const params = { title: info.title, artist: artistName };
    const cdn = this.config.get('CDN_PUBLIC_URL').replace(/\/$/, '');
    const imageUrl = info.cover ? `${cdn}/${info.cover}`.slice(0, 500) : undefined;
    const inserted = await this.prisma.notification.createManyAndReturn({
      data: followers.map((f) => ({
        id: stableUuid(`release:${data.targetType}:${data.targetId}:${f.userId}`),
        userId: f.userId,
        type: 'new_release' as const,
        titleKey: 'notifications.new_release',
        params,
        data: { route: info.route, targetType: data.targetType, targetId: data.targetId },
        imageUrl,
      })),
      skipDuplicates: true,
      select: { id: true, userId: true },
    });

    let pushed = 0;
    if (inserted.length) {
      const userIds = inserted.map((x) => x.userId);
      const optedOut = new Set(
        (
          await this.prisma.notificationPreference.findMany({
            where: {
              userId: { in: userIds },
              type: 'new_release',
              channel: 'push',
              enabled: false,
            },
            select: { userId: true },
          })
        ).map((p) => p.userId),
      );
      const eligible = userIds.filter((u) => !optedOut.has(u));
      const tokens = await this.prisma.pushToken.findMany({
        where: { userId: { in: eligible }, revokedAt: null },
        select: { id: true, userId: true, token: true, provider: true, locale: true },
      });
      const locales = new Map(followers.map((f) => [f.userId, f.user.locale]));
      const notifByUser = new Map(inserted.map((x) => [x.userId, x.id]));
      const targets: PushTarget[] = [];
      const deliveries: Prisma.NotificationDeliveryCreateManyInput[] = [];
      for (const t of tokens) {
        if (!(t.provider === 'expo' || isExpoToken(t.token))) continue;
        const notificationId = notifByUser.get(t.userId)!;
        const id = stableUuid(`delivery:${notificationId}:push:${t.id}`);
        deliveries.push({
          id,
          notificationId,
          channel: 'push',
          pushTokenId: t.id,
          status: 'pending',
        });
        const text = renderText(
          'notifications.new_release',
          t.locale ?? locales.get(t.userId),
          params,
        );
        targets.push({
          deliveryId: id,
          tokenId: t.id,
          token: t.token,
          message: this.pushMessage(notificationId, 'new_release', t.token, text, {
            route: info.route,
          }),
        });
      }
      await this.prisma.notificationDelivery.createMany({ data: deliveries, skipDuplicates: true });
      pushed = await this.sendPushTargets(targets, ctx);
      await this.queueReleaseTelegram(inserted.map((x) => x.id));
    }

    const next = followers.length === data.chunkSize;
    if (next) {
      const last = followers[followers.length - 1].userId;
      await this.queues.add(
        JOBS.releaseFanoutChunk,
        { ...data, afterUserId: last },
        { jobId: `fanout-${data.targetType}-${data.targetId}-${data.artistId}-${last}` },
      );
    }
    return { users: followers.length, created: inserted.length, pushed, next };
  }

  /** Reliz e'loni Telegram'ga: faqat botni ulaganlarga alohida vazifa (sozlama yetkazishda tekshiriladi). */
  private async queueReleaseTelegram(ids: string[]): Promise<void> {
    const rows = await this.prisma.notification.findMany({
      where: { id: { in: ids }, user: { telegramChat: { blockedAt: null } } },
    });
    if (rows.length)
      await this.queues.addBulk(
        JOBS.deliverNotification,
        rows.map((n) => ({
          data: notificationJobFromRow(n, ['telegram']),
          opts: { jobId: `notif-${n.id}-telegram` },
        })),
      );
  }

  // ------------------------------------------------------------------ kampaniyalar

  /**
   * Admin kampaniyasi (push_campaigns): segment bo'yicha foydalanuvchilarga bo'laklab. Holat:
   * scheduled → sending → sent. Har bo'lak keyingisini navbatga qo'yadi (afterUserId).
   */
  async sendCampaign(
    data: ParsedJobPayload<typeof JOBS.sendCampaign>,
    ctx: JobContext,
  ): Promise<{ users: number; next: boolean }> {
    const c = await this.prisma.pushCampaign.findUnique({ where: { id: data.campaignId } });
    if (!c) throw new PermanentJobError('CAMPAIGN_NOT_FOUND', data.campaignId);
    if (c.status === 'cancelled' || c.status === 'sent' || c.status === 'failed')
      return { users: 0, next: false };
    if (c.status === 'draft')
      throw new PermanentJobError('CAMPAIGN_NOT_APPROVED', 'kampaniya tasdiqlanmagan');
    if (!data.afterUserId) {
      await this.prisma.pushCampaign.updateMany({
        where: { id: c.id, status: 'scheduled' },
        data: { status: 'sending', startedAt: new Date() },
      });
    }
    // Segment API bilan bitta manbadan (`campaign-audience`). O'qib bo'lmaydigan segment hammaga yuborilmaydi.
    const seg = pushAudienceSchema.safeParse({ segment: 'all', ...(c.segment as object | null) });
    if (!seg.success) throw new PermanentJobError('CAMPAIGN_BAD_SEGMENT', c.id);
    const chunk = await this.settings.get('release_fanout_chunk_size');
    const onlyTelegram = c.channels.includes('telegram') && !c.channels.includes('push');
    const users = await this.prisma.$queryRaw<Array<{ id: string; locale: string }>>`
      SELECT u.id::text AS id, u.locale FROM users u
      WHERE ${userConds(seg.data)}
        ${data.afterUserId ? Prisma.sql`AND u.id > ${data.afterUserId}::uuid` : Prisma.empty}
        ${onlyTelegram ? Prisma.sql`AND ${telegramReach}` : Prisma.empty}
      ORDER BY u.id LIMIT ${chunk}`;
    const content = (c.contentI18n ?? {}) as Record<string, { title?: string; body?: string }>;
    const pick = (locale: string) =>
      content[locale] ?? content['uz-Latn'] ?? Object.values(content)[0] ?? {};
    if (users.length) {
      const inserted = await this.prisma.notification.createManyAndReturn({
        data: users.map((u) => ({
          id: stableUuid(`campaign:${c.id}:${u.id}`),
          userId: u.id,
          type: 'marketing' as const,
          titleKey: 'notifications.campaign',
          params: {
            title: String(pick(u.locale).title ?? '').slice(0, 120),
            body: String(pick(u.locale).body ?? '').slice(0, 500),
          },
          data: (c.data ?? undefined) as Prisma.InputJsonValue | undefined,
          imageUrl: c.imageUrl,
          campaignId: c.id,
        })),
        skipDuplicates: true,
      });
      if (c.channels.some((ch) => ch === 'push' || ch === 'email' || ch === 'telegram')) {
        const channels = c.channels.filter((ch) => ch !== 'in_app');
        await this.queues.addBulk(
          JOBS.deliverNotification,
          inserted.map((n) => ({ data: notificationJobFromRow(n, channels) })),
        );
      }
      // Birinchi bo'lakda rejalashtirishdagi taxmin o'rniga haqiqiy son sanaladi.
      const stats = (data.afterUserId ? (c.stats ?? {}) : {}) as Record<string, number>;
      await this.prisma.pushCampaign.update({
        where: { id: c.id },
        data: { stats: { ...stats, targeted: (stats.targeted ?? 0) + inserted.length } },
      });
    }
    const next = users.length === chunk;
    if (next)
      await this.queues.add(
        JOBS.sendCampaign,
        { campaignId: c.id, afterUserId: users[users.length - 1].id },
        { jobId: `campaign-${c.id}-${users[users.length - 1].id}` },
      );
    else
      await this.prisma.pushCampaign.updateMany({
        where: { id: c.id, status: 'sending' },
        data: { status: 'sent', completedAt: new Date() },
      });
    ctx.log.info({ campaignId: c.id, users: users.length, next }, "kampaniya bo'lagi");
    return { users: users.length, next };
  }
}
