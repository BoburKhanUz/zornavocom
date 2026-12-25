import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  BILLING_JOBS,
  billingJobPayloadSchemas,
  type BillingJobName,
  type BillingJobResult,
} from '@zornavo/shared';
import Redis from 'ioredis';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS } from '../redis/redis.module';
import { SettingsService } from '../settings/settings.service';
import { BillingConfig } from './billing.config';
import { FiscalService } from './fiscal.service';
import { RenewalService } from './renewal.service';

/**
 * `billing` navbati job'larining bajaruvchisi. Worker (BullMQ) job'ni olib shu servisni chaqiradi:
 *
 * ```ts
 * const ctx = await NestFactory.createApplicationContext(AppModule);
 * new Worker(BILLING_QUEUE, (job) => ctx.get(BillingJobsService).run(job.name as BillingJobName, job.data), { connection });
 * ```
 * Worker hali bo'lmasa `BILLING_SCHEDULER_ENABLED=true` — API ichidagi rejalashtiruvchi (Redis qulfi bilan, bitta instansiya).
 */
@Injectable()
export class BillingJobsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BillingJobsService.name);
  private timer?: NodeJS.Timeout;
  private lastDaily = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly renewal: RenewalService,
    private readonly fiscal: FiscalService,
    private readonly config: BillingConfig,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  async run(name: BillingJobName, data: unknown = {}): Promise<BillingJobResult> {
    switch (name) {
      case BILLING_JOBS.sweep: {
        const p = billingJobPayloadSchemas[name].parse(data);
        const r = await this.renewal.sweep(p.now ? new Date(p.now) : new Date(), p.limit);
        return {
          processed:
            r.charged +
            r.chargeFailed +
            r.pastDue +
            r.expired +
            r.canceled +
            r.reminders +
            r.trialReminders,
          details: { ...r },
        };
      }
      case BILLING_JOBS.charge: {
        const p = billingJobPayloadSchemas[name].parse(data);
        const r = await this.renewal.charge(p.subscriptionId);
        return { processed: r === 'skipped' ? 0 : 1, details: { [r]: 1 } };
      }
      case BILLING_JOBS.expirePending: {
        const p = billingJobPayloadSchemas[name].parse(data);
        return {
          processed: await this.renewal.expirePending(p.now ? new Date(p.now) : new Date()),
        };
      }
      case BILLING_JOBS.retention: {
        const p = billingJobPayloadSchemas[name].parse(data);
        return { processed: await this.purgeRawPayloads(p.now ? new Date(p.now) : new Date()) };
      }
      case BILLING_JOBS.fiscalRetry: {
        const p = billingJobPayloadSchemas[name].parse(data);
        return { processed: await this.fiscal.retryPending(p.limit) };
      }
      default:
        throw new Error(`Noma'lum billing job: ${String(name)}`);
    }
  }

  /** Xom payload'larni tozalash (summalar va holat qoladi) — docs/DB.md 5a. Muddati o'tgan idempotency kalitlari ham. */
  async purgeRawPayloads(now = new Date()): Promise<number> {
    const days = await this.settings.get('billing_raw_payload_retention_days');
    const before = new Date(now.getTime() - days * 86_400_000);
    const [a, b, c, d, e] = await this.prisma.$transaction([
      this.prisma.paymentEvent.updateMany({
        where: { createdAt: { lt: before }, NOT: { payload: { equals: {} } } },
        data: { payload: {} },
      }),
      this.prisma.payment.updateMany({
        where: { createdAt: { lt: before }, rawPayload: { not: Prisma.DbNull } },
        data: { rawPayload: Prisma.DbNull },
      }),
      this.prisma.refund.updateMany({
        where: { createdAt: { lt: before }, rawPayload: { not: Prisma.DbNull } },
        data: { rawPayload: Prisma.DbNull },
      }),
      this.prisma.fiscalReceipt.updateMany({
        where: { createdAt: { lt: before }, rawPayload: { not: Prisma.DbNull } },
        data: { rawPayload: Prisma.DbNull },
      }),
      this.prisma.idempotencyKey.deleteMany({ where: { expiresAt: { lt: now } } }),
    ]);
    return a.count + b.count + c.count + d.count + e.count;
  }

  onModuleInit(): void {
    if (!this.config.env.BILLING_SCHEDULER_ENABLED) return;
    const every = this.config.env.BILLING_SCHEDULER_INTERVAL_SEC * 1000;
    this.timer = setInterval(() => void this.tick(), every);
    this.timer.unref();
    this.logger.log(`Billing rejalashtiruvchisi yoqildi (${every / 1000}s)`);
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Bitta instansiya bajaradi (Redis `SET NX`). */
  async tick(): Promise<void> {
    const lockTtl = Math.max(30, this.config.env.BILLING_SCHEDULER_INTERVAL_SEC - 5);
    const got = await this.redis
      .set('billing:scheduler:lock', String(process.pid), 'EX', lockTtl, 'NX')
      .catch(() => null);
    if (got !== 'OK') return;
    try {
      await this.run(BILLING_JOBS.sweep, {});
      await this.run(BILLING_JOBS.expirePending, {});
      await this.run(BILLING_JOBS.fiscalRetry, {});
      if (Date.now() - this.lastDaily > 86_400_000) {
        this.lastDaily = Date.now();
        await this.run(BILLING_JOBS.retention, {});
      }
    } catch (err) {
      this.logger.error({ err }, 'Billing rejalashtiruvchisi xatosi');
    }
  }
}
