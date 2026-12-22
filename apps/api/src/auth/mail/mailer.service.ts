import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { MAIL_QUEUE, mailJobSchema, type MailJob } from '@zornavo/shared';
import { Queue } from 'bullmq';
import { AppConfig } from '../../config/app-config.service';
import { Errors } from '../../common/errors/app-exception';
import { maskEmail } from '../../common/security/mask.util';

/** Dev/test uchun xotiradagi oxirgi xatlar soni (e2e testlar havolani shu yerdan o'qiydi). */
const OUTBOX_LIMIT = 50;

/**
 * Xat yuborish (SMTP worker'da). API faqat navbatga qo'yadi:
 * - `MAIL_TRANSPORT=queue` — BullMQ `mail` navbati (job nomi = shablon, ma'lumot = `MailJob`).
 * - `MAIL_TRANSPORT=console` — faqat dev/test (productionda env tekshiruvi taqiqlaydi): xat logga yoziladi
 *   va xotirada saqlanadi. Test muhitida log yozilmaydi.
 */
@Injectable()
export class MailerService implements OnModuleDestroy {
  private readonly logger = new Logger('Mailer');
  private queue: Queue | null = null;
  private readonly memory: MailJob[] = [];

  constructor(private readonly config: AppConfig) {}

  async send(job: MailJob): Promise<void> {
    const data = mailJobSchema.parse(job);
    if (this.config.get('MAIL_TRANSPORT') === 'console') {
      if (this.config.isProduction) throw Errors.serviceUnavailable('MAIL_UNAVAILABLE', 'Xat yuborish sozlanmagan');
      this.memory.push(data);
      if (this.memory.length > OUTBOX_LIMIT) this.memory.shift();
      if (!this.config.isTest) {
        // Faqat dev: havola ataylab ko'rsatiladi (Playwright e2e uni shu qatordan o'qiydi).
        this.logger.log(`[dev-mail] to=${data.to} template=${data.template} link=${data.params.link ?? '-'}`);
      }
      return;
    }
    try {
      this.queue ??= new Queue(MAIL_QUEUE, {
        connection: { url: this.config.get('REDIS_URL'), maxRetriesPerRequest: 2 },
        defaultJobOptions: {
          attempts: 5,
          backoff: { type: 'exponential', delay: 10_000 },
          // Havolali job'lar Redis'da qolib ketmasin.
          removeOnComplete: true,
          removeOnFail: { age: 24 * 3600 },
        },
      });
      await this.queue.add(data.template, data);
    } catch (err) {
      this.logger.error({ err: (err as Error).message, to: maskEmail(data.to), template: data.template }, 'Xat navbatga qo\'yilmadi');
      throw Errors.serviceUnavailable('MAIL_UNAVAILABLE', 'Xat yuborish vaqtincha mavjud emas');
    }
  }

  /** Faqat dev/test: shu manzilga oxirgi xat. */
  lastTo(to: string, template?: MailJob['template']): MailJob | undefined {
    if (this.config.isProduction) return undefined;
    const addr = to.toLowerCase();
    return [...this.memory].reverse().find((m) => m.to === addr && (!template || m.template === template));
  }

  async onModuleDestroy(): Promise<void> {
    await this.queue?.close().catch(() => undefined);
  }
}
