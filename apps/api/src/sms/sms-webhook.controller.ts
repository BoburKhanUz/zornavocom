import { Controller, HttpCode, Inject, Logger, Optional, Post, Req } from '@nestjs/common';
import { ApiExcludeEndpoint } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import Redis from 'ioredis';
import { Readable } from 'node:stream';
import { GuestAllowed, Public, SkipCsrf } from '../common/decorators/auth.decorators';
import { AppException, Errors } from '../common/errors/app-exception';
import { clientIp } from '../common/http/request-meta';
import { AppConfig } from '../config/app-config.service';
import { IntegrationConfigService } from '../integrations/integration-config.service';
import { REDIS } from '../redis/redis.module';
import { onlineGroupWebhookSchema, SmsDeliveryService } from './sms-delivery.service';
import { SmsMetrics } from './sms-metrics';
import {
  SMS_WEBHOOK_SEEN_TTL_SEC,
  timestampWithinWindow,
  webhookSeenKey,
  webhookTimestamp,
} from './webhook-replay';
import { verifyWebhookSignature } from './webhook-signature';

export const ONLINEGROUP_WEBHOOK_PATH = '/webhooks/sms/onlinegroup';
/** Webhook tanasi kichik (bitta holat hodisasi); kattaroq so'rov o'qilmasdan rad etiladi. */
export const SMS_WEBHOOK_BODY_LIMIT = 16 * 1024;

declare module 'fastify' {
  interface FastifyRequest {
    smsRawBody?: Buffer;
  }
}

/**
 * Imzo XOM baytlar ustida tekshirilishi uchun faqat webhook yo'lida tanani buferga oladi (`req.smsRawBody`),
 * so'ng Fastify odatdagidek JSON parse qiladi. Boshqa yo'llarga ta'sir qilmaydi.
 */
export function registerSmsWebhookRawBody(fastify: FastifyInstance): void {
  fastify.addHook('preParsing', async (req, reply, payload) => {
    if (req.method !== 'POST' || req.url.split('?')[0] !== ONLINEGROUP_WEBHOOK_PATH) return payload;
    const declared = Number(req.headers['content-length'] ?? 0);
    const tooLarge = () =>
      Object.assign(new Error('Payload too large'), { statusCode: 413, code: 'PAYLOAD_TOO_LARGE' });
    if (declared > SMS_WEBHOOK_BODY_LIMIT) throw tooLarge();
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of payload) {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk) : (chunk as Buffer);
      size += buf.length;
      if (size > SMS_WEBHOOK_BODY_LIMIT) throw tooLarge();
      chunks.push(buf);
    }
    const raw = Buffer.concat(chunks);
    req.smsRawBody = raw;
    const stream = Readable.from([raw]) as Readable & { receivedEncodedLength?: number };
    stream.receivedEncodedLength = raw.length;
    return stream;
  });
}

/**
 * OnlineGroup gateway holat webhooklari: `POST /webhooks/sms/onlinegroup`.
 * Ochiq marshrut (CSRF yo'q), himoya — HMAC-SHA256 imzo (xom tana) + ixtiyoriy IP allowlist.
 * Javob tez qaytadi (gateway 10 s kutadi, 1/5/25 s da qayta uradi); ishlov idempotent.
 * Noma'lum message_id → 404: yuborish javobi hali saqlanmagan bo'lishi mumkin (poyga), gateway qayta uradi.
 */
@GuestAllowed()
@Controller('webhooks/sms')
export class SmsWebhookController {
  private readonly logger = new Logger(SmsWebhookController.name);

  constructor(
    private readonly config: AppConfig,
    private readonly delivery: SmsDeliveryService,
    private readonly metrics: SmsMetrics,
    @Inject(REDIS) private readonly redis: Redis,
    @Optional() private readonly integrations?: IntegrationConfigService,
  ) {}

  /** Webhook sirlari: seyf (`sms.onlinegroup`) > env. */
  private async webhookConfig(): Promise<{ secret: string; ips: string[] }> {
    if (!this.integrations)
      return {
        secret: this.config.get('ONLINEGROUP_WEBHOOK_SECRET'),
        ips: this.config.get('ONLINEGROUP_WEBHOOK_IPS'),
      };
    const c = await this.integrations.get('sms.onlinegroup');
    return {
      secret: c.webhookSecret ?? '',
      ips: (c.webhookIps ?? '')
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean),
    };
  }

  private reject(reason: string, err: AppException): never {
    this.metrics.webhookRejected?.inc({ provider: 'onlinegroup', reason });
    throw err;
  }

  @Post('onlinegroup')
  @Public()
  @SkipCsrf()
  @Throttle({ default: { limit: 1200, ttl: 60_000 } })
  @HttpCode(200)
  @ApiExcludeEndpoint()
  async onlineGroup(@Req() req: FastifyRequest): Promise<{ ok: true; result: string }> {
    const { secret, ips: allowIps } = await this.webhookConfig();
    if (!secret) {
      this.logger.error(
        { alert: 'sms_webhook_unconfigured' },
        'ALERT: ONLINEGROUP_WEBHOOK_SECRET sozlanmagan — webhook rad etildi',
      );
      this.reject(
        'unconfigured',
        Errors.serviceUnavailable('WEBHOOK_NOT_CONFIGURED', 'Webhook sozlanmagan'),
      );
    }
    if (allowIps.length) {
      const ip = clientIp(req);
      if (!ip || !allowIps.includes(ip))
        this.reject('ip', Errors.forbidden("Ruxsat yo'q", 'WEBHOOK_IP_FORBIDDEN'));
    }
    if (!verifyWebhookSignature(req.smsRawBody, req.headers['x-signature'], secret)) {
      this.reject('signature', Errors.unauthorized("Imzo noto'g'ri", 'INVALID_SIGNATURE'));
    }
    let json: unknown;
    try {
      json = JSON.parse(req.smsRawBody!.toString('utf8'));
    } catch {
      this.reject('format', Errors.badRequest('VALIDATION_ERROR', "JSON noto'g'ri"));
    }
    const parsed = onlineGroupWebhookSchema.safeParse(json);
    if (!parsed.success) {
      this.reject(
        'format',
        Errors.badRequest(
          'VALIDATION_ERROR',
          "Webhook tanasi noto'g'ri",
          parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
        ),
      );
    }
    // SEC2-N04: vaqt tamg'asi (gateway yuborsa) ±5 daqiqa, aynan shu hodisa qayta kelsa — duplicate.
    if (!timestampWithinWindow(webhookTimestamp(req.headers, parsed.data))) {
      this.reject(
        'replay',
        Errors.unauthorized("Webhook vaqt tamg'asi eskirgan", 'WEBHOOK_TIMESTAMP_INVALID'),
      );
    }
    const seenKey = webhookSeenKey(
      'onlinegroup',
      req.headers,
      parsed.data,
      String(req.headers['x-signature']),
    );
    if (await this.redis.exists(seenKey)) return { ok: true, result: 'duplicate' };
    if (parsed.data.event !== 'message.status') return { ok: true, result: 'ignored' };
    const outcome = await this.delivery.applyOnlineGroupEvent(parsed.data);
    // Noma'lum xabar belgilanmaydi: gateway qayta uradi va keyingi urinish qo'llanishi kerak.
    if (outcome === 'unknown_message')
      throw Errors.notFound('Xabar topilmadi', 'SMS_MESSAGE_NOT_FOUND');
    await this.redis.set(seenKey, '1', 'EX', SMS_WEBHOOK_SEEN_TTL_SEC, 'NX');
    return { ok: true, result: outcome };
  }
}
