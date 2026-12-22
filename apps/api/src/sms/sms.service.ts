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
import { SMS_PROVIDER_ADAPTERS, type SmsProviderAdapter } from './sms.types';

export interface SendSmsOptions {
  purpose: string;
  otpCodeId?: string;
  /** Logga yoziladigan matn (kod yashirilgan). */
  logText?: string;
}

/**
 * SMS yuborish: provayderlar tartib bo'yicha (sozlama `sms_providers_order` yoki env `SMS_PROVIDERS`),
 * xato bo'lsa keyingisiga o'tadi (failover). Har urinish `sms_logs` ga yoziladi.
 * Kunlik budjet (`sms_daily_budget`) oshsa yuborish to'xtaydi va ALERT logi yoziladi; 0 — umuman yuborilmaydi.
 */
@Injectable()
export class SmsService {
  private readonly logger = new Logger(SmsService.name);
  private readonly byName: Map<string, SmsProviderAdapter>;

  constructor(
    @Inject(SMS_PROVIDER_ADAPTERS) adapters: SmsProviderAdapter[],
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly config: AppConfig,
    @Inject(REDIS) private readonly redis: Redis,
    @Optional() private readonly metrics?: MetricsService,
  ) {
    this.byName = new Map(adapters.map((a) => [a.name, a]));
  }

  async providerOrder(): Promise<SmsProviderAdapter[]> {
    const fromSettings = await this.settings.get('sms_providers_order');
    let names = fromSettings.length ? fromSettings : this.config.get('SMS_PROVIDERS');
    if (!names.length) names = this.config.isProduction ? [] : ['mock'];
    if (this.config.isProduction) names = names.filter((n) => n !== 'mock');
    return names.map((n) => this.byName.get(n)).filter((a): a is SmsProviderAdapter => Boolean(a && a.isConfigured()));
  }

  private async checkBudget(): Promise<void> {
    const budget = await this.settings.get('sms_daily_budget');
    // 0 — "hech narsa yubormaslik" (favqulodda to'xtatish), cheksiz EMAS.
    if (budget <= 0) {
      this.logger.error({ alert: 'sms_budget_zero', budget }, 'ALERT: sms_daily_budget = 0 — SMS yuborish to\'xtatilgan');
      throw Errors.serviceUnavailable('SMS_BUDGET_EXCEEDED', 'SMS xizmati vaqtincha mavjud emas. Keyinroq urinib ko\'ring');
    }
    const key = `sms:count:${new Date().toISOString().slice(0, 10)}`;
    const count = await this.redis.incr(key);
    if (count === 1) await this.redis.expire(key, 2 * 86400);
    if (count === Math.ceil(budget * 0.8)) {
      this.logger.warn({ alert: 'sms_budget_80', count, budget }, 'ALERT: kunlik SMS budjetining 80% ishlatildi');
    }
    if (count > budget) {
      this.logger.error({ alert: 'sms_budget_exceeded', count, budget }, 'ALERT: kunlik SMS budjeti tugadi');
      throw Errors.serviceUnavailable('SMS_BUDGET_EXCEEDED', 'SMS xizmati vaqtincha mavjud emas. Keyinroq urinib ko\'ring');
    }
  }

  async send(phone: string, text: string, opts: SendSmsOptions): Promise<{ provider: string }> {
    await this.checkBudget();
    const providers = await this.providerOrder();
    if (!providers.length) {
      this.logger.error('ALERT: hech qaysi SMS provayder sozlanmagan');
      throw Errors.serviceUnavailable('SMS_UNAVAILABLE', 'SMS xizmati sozlanmagan');
    }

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
          messagePreview: (opts.logText ?? text).slice(0, 500),
        },
      });
      try {
        const result = await provider.send(phone, text);
        await this.prisma.smsLog.update({
          where: { id: log.id },
          data: {
            status: 'sent',
            providerMessageId: result.providerMessageId,
            responsePayload: toJson(result.raw),
            durationMs: Date.now() - started,
          },
        });
        this.metrics?.smsSent.inc({ provider: provider.name, status: 'sent' });
        return { provider: provider.name };
      } catch (err) {
        this.metrics?.smsSent.inc({ provider: provider.name, status: 'failed' });
        const e = err as Error & { response?: unknown };
        this.logger.warn({ provider: provider.name, phone: maskPhone(phone), err: e.message }, 'SMS provayder xatosi, keyingisiga o\'tilmoqda');
        await this.prisma.smsLog.update({
          where: { id: log.id },
          data: { status: 'failed', errorMessage: e.message?.slice(0, 2000), responsePayload: toJson(e.response), durationMs: Date.now() - started },
        });
      }
    }
    this.logger.error({ phone: maskPhone(phone) }, 'ALERT: barcha SMS provayderlar ishlamadi');
    throw Errors.serviceUnavailable('SMS_SEND_FAILED', 'SMS yuborib bo\'lmadi. Keyinroq urinib ko\'ring');
  }
}

function toJson(v: unknown): Prisma.InputJsonValue | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v === 'string') return v;
  return JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue;
}
