import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import Redis from 'ioredis';
import { AppConfig } from '../config/app-config.service';
import { Errors } from '../common/errors/app-exception';
import { maskPhone } from '../common/security/mask.util';
import { MetricsService } from '../metrics/metrics.service';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS } from '../redis/redis.module';
import { SettingsService } from '../settings/settings.service';
import { SmsMetrics } from './sms-metrics';
import { countSegments, otpSmsText, prepareSmsText } from './sms-text';
import {
  SMS_PROVIDER_ADAPTERS,
  type SmsKind,
  type SmsProviderAdapter,
  type SmsProviderHealth,
  SmsProviderError,
  type SmsSendContext,
} from './sms.types';

/** OTP SMS'i provayder navbatida uzoq turmasin: kech kelgan kod foydasiz (OnlineGroup OTP navbati ham 60–120 s). */
export const OTP_SMS_MAX_TTL_SEC = 120;

export interface SendSmsOptions {
  purpose: string;
  otpCodeId?: string;
  /** Logga yoziladigan matn (kod yashirilgan). */
  logText?: string;
  kind?: SmsKind;
  /** Provayder navbatidagi umr (soniya). OTP uchun standart: min(OTP TTL, 120). */
  ttlSeconds?: number;
  /**
   * Biznes hodisasining barqaror ID'si (masalan `order-1042-shipped`). Provayder kaliti `<id>-<provayder>` bo'ladi:
   * job qayta urinsa ham shu provayder ikkinchi SMS yubormaydi. OTP uchun avtomatik: `otp-<otpCodeId>`.
   */
  idempotencyKey?: string;
  /** 429 da provayder ichida kutish (3/10/30 s). Standart: OTP — yo'q (darhol failover), boshqalar — ha. */
  allowBackoff?: boolean;
}

/**
 * SMS yuborish: provayderlar tartib bo'yicha (sozlama `sms_providers_order` yoki env `SMS_PROVIDERS`),
 * xato bo'lsa keyingisiga o'tadi (failover). Har urinish `sms_logs` ga yoziladi (segmentlar, provayder ID, holat).
 * - `invalid_recipient` (masalan OnlineGroup 422 phone) — boshqa provayder ham yubora olmaydi: darhol to'xtaydi.
 * - `permanent` (401/403 kalit, 422 matn) va `retryable` (429/5xx/tarmoq) — keyingi provayderga o'tiladi.
 * Kunlik budjet (`sms_daily_budget`) oshsa yuborish to'xtaydi va ALERT logi yoziladi; 0 — umuman yuborilmaydi.
 * Matn siyosati (`sms_text_policy`): o'zbek apostroflari ASCII ' ga (GSM-7, arzon).
 */
@Injectable()
export class SmsService {
  private readonly logger = new Logger(SmsService.name);
  private readonly byName: Map<string, SmsProviderAdapter>;

  constructor(
    @Inject(SMS_PROVIDER_ADAPTERS) private readonly adapters: SmsProviderAdapter[],
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly config: AppConfig,
    @Inject(REDIS) private readonly redis: Redis,
    @Optional() private readonly metrics?: MetricsService,
    @Optional() private readonly smsMetrics?: SmsMetrics,
  ) {
    this.byName = new Map(adapters.map((a) => [a.name, a]));
  }

  async providerOrder(): Promise<SmsProviderAdapter[]> {
    const fromSettings = await this.settings.get('sms_providers_order');
    let names = fromSettings.length ? fromSettings : this.config.get('SMS_PROVIDERS');
    if (!names.length) names = this.config.isProduction ? [] : ['mock'];
    if (this.config.isProduction) names = names.filter((n) => n !== 'mock');
    return names
      .map((n) => this.byName.get(n))
      .filter((a): a is SmsProviderAdapter => Boolean(a && a.isConfigured()));
  }

  private async checkBudget(): Promise<void> {
    const budget = await this.settings.get('sms_daily_budget');
    // 0 — "hech narsa yubormaslik" (favqulodda to'xtatish), cheksiz EMAS.
    if (budget <= 0) {
      this.logger.error(
        { alert: 'sms_budget_zero', budget },
        "ALERT: sms_daily_budget = 0 — SMS yuborish to'xtatilgan",
      );
      throw Errors.serviceUnavailable(
        'SMS_BUDGET_EXCEEDED',
        "SMS xizmati vaqtincha mavjud emas. Keyinroq urinib ko'ring",
      );
    }
    const key = `sms:count:${new Date().toISOString().slice(0, 10)}`;
    const count = await this.redis.incr(key);
    if (count === 1) await this.redis.expire(key, 2 * 86400);
    if (count === Math.ceil(budget * 0.8)) {
      this.logger.warn(
        { alert: 'sms_budget_80', count, budget },
        'ALERT: kunlik SMS budjetining 80% ishlatildi',
      );
    }
    if (count > budget) {
      this.logger.error(
        { alert: 'sms_budget_exceeded', count, budget },
        'ALERT: kunlik SMS budjeti tugadi',
      );
      throw Errors.serviceUnavailable(
        'SMS_BUDGET_EXCEEDED',
        "SMS xizmati vaqtincha mavjud emas. Keyinroq urinib ko'ring",
      );
    }
  }

  private async buildContext(
    opts: SendSmsOptions,
  ): Promise<Omit<SmsSendContext, 'idempotencyKey'> & { baseKey?: string }> {
    const isOtp = Boolean(opts.otpCodeId);
    let ttlSeconds = opts.ttlSeconds;
    if (ttlSeconds === undefined && isOtp) {
      const limits = await this.settings.get('otp_limits');
      ttlSeconds = Math.min(limits.ttlSeconds, OTP_SMS_MAX_TTL_SEC);
    }
    return {
      kind: opts.kind ?? 'transactional',
      ttlSeconds,
      purpose: opts.purpose,
      allowBackoff: opts.allowBackoff ?? !isOtp,
      baseKey: opts.idempotencyKey ?? (opts.otpCodeId ? `otp-${opts.otpCodeId}` : undefined),
    };
  }

  async send(
    phone: string,
    rawText: string,
    opts: SendSmsOptions,
  ): Promise<{ provider: string; providerMessageId?: string; segments: number }> {
    await this.checkBudget();
    const providers = await this.providerOrder();
    if (!providers.length) {
      this.logger.error('ALERT: hech qaysi SMS provayder sozlanmagan');
      throw Errors.serviceUnavailable('SMS_UNAVAILABLE', 'SMS xizmati sozlanmagan');
    }

    const policy = await this.settings.get('sms_text_policy');
    const text = prepareSmsText(rawText, policy);
    const logText = prepareSmsText(opts.logText ?? rawText, policy);
    const seg = countSegments(text);
    const { baseKey, ...ctxBase } = await this.buildContext(opts);

    let attempt = 0;
    for (const provider of providers) {
      attempt += 1;
      const started = Date.now();
      const log = await this.prisma.smsLog.create({
        data: {
          phone,
          provider: provider.name,
          purpose: opts.purpose,
          attempt,
          otpCodeId: opts.otpCodeId,
          messagePreview: logText.slice(0, 500),
        },
      });
      const ctx: SmsSendContext = {
        ...ctxBase,
        idempotencyKey: baseKey ? `${baseKey}-${provider.name}` : undefined,
      };
      try {
        const result = await provider.send(phone, text, ctx);
        const segments = result.segments ?? seg.segments;
        await this.prisma.smsLog.update({
          where: { id: log.id },
          data: {
            status: 'sent',
            providerMessageId: result.providerMessageId,
            responsePayload: toJson({
              response: result.raw ?? null,
              segments,
              encoding: seg.encoding,
              providerStatus: result.providerStatus ?? null,
              duplicate: result.duplicate ?? false,
            }),
            durationMs: Date.now() - started,
          },
        });
        this.metrics?.smsSent.inc({ provider: provider.name, status: 'sent' });
        this.smsMetrics?.segments?.inc(
          { provider: provider.name, encoding: seg.encoding },
          segments,
        );
        return { provider: provider.name, providerMessageId: result.providerMessageId, segments };
      } catch (err) {
        this.metrics?.smsSent.inc({ provider: provider.name, status: 'failed' });
        const e = err as Error & { response?: unknown };
        const errorClass = err instanceof SmsProviderError ? err.errorClass : 'retryable';
        await this.prisma.smsLog.update({
          where: { id: log.id },
          data: {
            status: 'failed',
            errorMessage: `${errorClass}: ${e.message ?? ''}`.slice(0, 2000),
            responsePayload: toJson(e.response),
            durationMs: Date.now() - started,
          },
        });
        if (errorClass === 'invalid_recipient') {
          this.logger.warn(
            { provider: provider.name, phone: maskPhone(phone) },
            "SMS: raqam provayder tomonidan rad etildi — failover to'xtatildi",
          );
          throw Errors.badRequest('SMS_INVALID_PHONE', "Bu raqamga SMS yuborib bo'lmaydi");
        }
        this.logger.warn(
          { provider: provider.name, phone: maskPhone(phone), errorClass, err: e.message },
          "SMS provayder xatosi, keyingisiga o'tilmoqda",
        );
      }
    }
    this.logger.error({ phone: maskPhone(phone) }, 'ALERT: barcha SMS provayderlar ishlamadi');
    throw Errors.serviceUnavailable(
      'SMS_SEND_FAILED',
      "SMS yuborib bo'lmadi. Keyinroq urinib ko'ring",
    );
  }

  /**
   * OTP SMS: lokalga mos qisqa ASCII shablon (`sms_text_policy.forceLatinOtp`), logda kod yashiriladi,
   * idempotency kaliti `otp-<otpCodeId>-<provayder>`, navbat umri min(OTP TTL, 120 s).
   */
  async sendOtp(
    phone: string,
    code: string,
    opts: { otpCodeId: string; purpose: string; locale?: string | null },
  ) {
    const policy = await this.settings.get('sms_text_policy');
    const text = otpSmsText(code, opts.locale, policy);
    return this.send(phone, text, {
      purpose: opts.purpose,
      otpCodeId: opts.otpCodeId,
      logText: text.replace(code, '******'),
    });
  }

  /** Admin ops health uchun: har provayder sozlanganmi va tirikmi (OnlineGroup — kalitsiz `GET /health`). */
  async providerHealth(): Promise<SmsProviderHealth[]> {
    const order = (await this.providerOrder()).map((p) => p.name);
    const list = this.adapters.filter((a) => a.name !== 'mock' || !this.config.isProduction);
    const results = await Promise.all(
      list.map(async (a): Promise<SmsProviderHealth & { active: boolean }> => {
        const active = order.includes(a.name);
        if (!a.health)
          return { provider: a.name, configured: a.isConfigured(), ok: a.isConfigured(), active };
        try {
          return { ...(await a.health()), active };
        } catch (err) {
          return {
            provider: a.name,
            configured: a.isConfigured(),
            ok: false,
            detail: (err as Error).name,
            active,
          };
        }
      }),
    );
    return results;
  }
}

function toJson(v: unknown): Prisma.InputJsonValue | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v === 'string') return v;
  return JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue;
}
