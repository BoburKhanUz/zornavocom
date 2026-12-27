import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Prisma, SmsStatus } from '@prisma/client';
import Redis from 'ioredis';
import { z } from 'zod';
import { maskPhone } from '../common/security/mask.util';
import { AppConfig } from '../config/app-config.service';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS } from '../redis/redis.module';
import {
  ONLINEGROUP_STATUSES,
  OnlineGroupSmsProvider,
  type OnlineGroupMessage,
  type OnlineGroupStatus,
} from './providers/onlinegroup.provider';
import { SmsMetrics } from './sms-metrics';

/** Gateway webhook tanasi (hujjat: "Webhook va imzo"). Noma'lum qo'shimcha maydonlar e'tiborsiz qoldiriladi. */
export const onlineGroupWebhookSchema = z.object({
  event: z.string().max(64),
  message_id: z.string().min(1).max(128),
  phone: z.string().max(32).nullish(),
  kind: z.string().max(32).nullish(),
  status: z.enum(ONLINEGROUP_STATUSES),
  provider: z.string().max(64).nullish(),
  error_code: z.string().max(64).nullish(),
  sent_at: z.string().max(64).nullish(),
  delivered_at: z.string().max(64).nullish(),
  /** Ixtiyoriy (hozirgi protokolda yo'q): gateway yuborsa replay oynasi va dedup uchun ishlatiladi (SEC2-N04). */
  timestamp: z.union([z.string().max(64), z.number()]).nullish(),
  event_id: z.string().max(128).nullish(),
});
export type OnlineGroupWebhookEvent = z.infer<typeof onlineGroupWebhookSchema>;

export type DeliveryOutcome = 'applied' | 'duplicate' | 'stale' | 'unknown_message' | 'ignored';

/** Gateway holati → bizning SmsStatus. queued/claimed/dispatched/sent — hali yo'lda (`sent` = provayder qabul qildi). */
export function mapOnlineGroupStatus(s: OnlineGroupStatus): SmsStatus {
  if (s === 'delivered') return 'delivered';
  if (s === 'failed' || s === 'expired') return 'failed';
  return 'sent';
}

/** Holat faqat oldinga siljiydi: yakuniy holat (delivered/failed) qayta o'zgarmaydi. */
const ALLOWED_FROM: Record<SmsStatus, SmsStatus[]> = {
  pending: [],
  sent: ['pending'],
  delivered: ['pending', 'sent'],
  failed: ['pending', 'sent'],
};

const KNOWN_ERROR_CODES = new Set([
  'GENERIC_FAILURE',
  'NO_SERVICE',
  'RADIO_OFF',
  'LIMIT_EXCEEDED',
  'NULL_PDU',
  'NOT_DELIVERED',
  'SEND_THREW',
  'TTL_EXPIRED',
  'NO_ACK',
  'DEVICE_UNREACHABLE',
  'BLOCKED_NOT_ALLOWED',
  'PROVIDER_NOT_CONFIGURED',
  'NETWORK_ERROR',
  'UNKNOWN',
]);

/** Metrika label kardinalligini cheklash: ERROR_<n> → ERROR_N, HTTP_<kod> → HTTP_N, boshqasi → OTHER. */
export function normalizeErrorCode(code: string | null | undefined): string {
  if (!code) return 'none';
  if (KNOWN_ERROR_CODES.has(code)) return code;
  if (/^ERROR_-?\d+$/.test(code)) return 'ERROR_N';
  if (/^HTTP_\d{3}$/.test(code)) return 'HTTP_N';
  return 'OTHER';
}

const DEDUP_TTL_SEC = 7 * 86_400;
const LOOKBACK_MS = 7 * 86_400_000;

/**
 * Yetkazish holatlarini (webhook yoki polling) `sms_logs` ga idempotent qo'llaydi.
 * Bir hodisa bir necha marta kelishi mumkin (gateway 1, 5, 25 s da qayta uradi) — `message_id + status` juftligi
 * Redis'da belgilanadi, yangilash esa shartli (`updateMany where status in ...`) — parallel takrorda ham xavfsiz.
 */
@Injectable()
export class SmsDeliveryService {
  private readonly logger = new Logger(SmsDeliveryService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly config: AppConfig,
    private readonly metrics: SmsMetrics,
    private readonly onlineGroup: OnlineGroupSmsProvider,
  ) {}

  private dedupKey(provider: string, messageId: string, status: string) {
    return `sms:dlr:${provider}:${messageId}:${status}`;
  }

  async applyOnlineGroupEvent(
    ev: OnlineGroupWebhookEvent | (OnlineGroupMessage & { message_id?: string }),
  ): Promise<DeliveryOutcome> {
    const provider = 'onlinegroup';
    const messageId =
      'message_id' in ev && ev.message_id ? ev.message_id : (ev as OnlineGroupMessage).id;
    const status = ev.status as OnlineGroupStatus;
    if (!(ONLINEGROUP_STATUSES as readonly string[]).includes(status)) return 'ignored';
    const key = this.dedupKey(provider, messageId, status);
    if (await this.redis.exists(key)) return 'duplicate';

    const log = await this.prisma.smsLog.findFirst({
      where: {
        provider,
        providerMessageId: messageId,
        createdAt: { gte: new Date(Date.now() - LOOKBACK_MS) },
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true, status: true, phone: true, responsePayload: true },
    });
    if (!log) return 'unknown_message';

    const target = mapOnlineGroupStatus(status);
    const errorCode = ev.error_code ?? null;
    const delivery = {
      status,
      errorCode,
      gatewayProvider: ev.provider ?? null,
      sentAt: ev.sent_at ?? null,
      deliveredAt: ev.delivered_at ?? null,
      receivedAt: new Date().toISOString(),
    };
    const prev =
      log.responsePayload &&
      typeof log.responsePayload === 'object' &&
      !Array.isArray(log.responsePayload)
        ? (log.responsePayload as Record<string, unknown>)
        : { send: log.responsePayload };
    const data: Prisma.SmsLogUpdateManyMutationInput = {
      status: target,
      responsePayload: JSON.parse(JSON.stringify({ ...prev, delivery })) as Prisma.InputJsonValue,
    };
    if (target === 'failed') data.errorMessage = `${status}: ${errorCode ?? 'UNKNOWN'}`;

    let outcome: DeliveryOutcome;
    if (target === log.status) {
      // Oraliq holatlar (claimed → dispatched → sent) — faqat payload yangilanadi, yakuniy holat tegilmaydi.
      if (target === 'sent')
        await this.prisma.smsLog.updateMany({
          where: { id: log.id, status: 'sent' },
          data: { responsePayload: data.responsePayload },
        });
      outcome = target === 'sent' ? 'applied' : 'stale';
    } else {
      const r = await this.prisma.smsLog.updateMany({
        where: { id: log.id, status: { in: ALLOWED_FROM[target] } },
        data,
      });
      outcome = r.count > 0 ? 'applied' : 'stale';
    }

    await this.redis.set(key, '1', 'EX', DEDUP_TTL_SEC, 'NX');
    if (outcome === 'applied') {
      this.metrics.deliveryEvents?.inc({
        provider,
        status,
        error_code: normalizeErrorCode(errorCode),
      });
      if (errorCode === 'BLOCKED_NOT_ALLOWED') {
        const msg =
          "gateway raqamni SMS_ALLOWED_RECIPIENTS ro'yxatida topmadi (dev/staging himoyasi) — SMS yuborilmadi";
        if (this.config.isProduction)
          this.logger.error(
            { alert: 'sms_blocked_not_allowed', provider, phone: maskPhone(log.phone), messageId },
            `ALERT: ${msg}`,
          );
        else this.logger.warn({ provider, phone: maskPhone(log.phone), messageId }, msg);
      } else if (target === 'failed') {
        this.logger.warn(
          { provider, phone: maskPhone(log.phone), messageId, status, errorCode },
          'SMS yetkazilmadi',
        );
      }
    }
    return outcome;
  }

  /**
   * Webhook kelmay qolgan xabarlarni `GET /v1/sms/{id}` bilan solishtirish (worker/cron chaqiradi).
   * Gateway limiti 60 so'rov/daqiqa (yuborish bilan umumiy) — shuning uchun `limit` kichik (standart 20).
   */
  async reconcileOnlineGroup(
    opts: { limit?: number; olderThanMs?: number; maxAgeMs?: number } = {},
  ): Promise<{ checked: number; applied: number }> {
    if (!this.onlineGroup.isConfigured()) return { checked: 0, applied: 0 };
    const now = Date.now();
    const rows = await this.prisma.smsLog.findMany({
      where: {
        provider: 'onlinegroup',
        status: 'sent',
        providerMessageId: { not: null },
        createdAt: {
          lte: new Date(now - (opts.olderThanMs ?? 10 * 60_000)),
          gte: new Date(now - (opts.maxAgeMs ?? 86_400_000)),
        },
      },
      orderBy: { createdAt: 'asc' },
      take: Math.min(50, opts.limit ?? 20),
      select: { providerMessageId: true },
    });
    let applied = 0;
    for (const row of rows) {
      const m = await this.onlineGroup.getMessage(row.providerMessageId!);
      if (!m) continue;
      if ((await this.applyOnlineGroupEvent({ ...m, message_id: m.id })) === 'applied')
        applied += 1;
    }
    return { checked: rows.length, applied };
  }
}
