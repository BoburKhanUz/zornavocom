import { Injectable } from '@nestjs/common';
import { JOBS, type MailJob } from '@zornavo/shared';
import { WorkerConfig } from '../config/worker-config.service';
import { PermanentJobError } from '../common/errors';
import type { JobContext, JobHandlers, QueueProcessor } from '../common/job-runner';
import { WorkerMetrics } from '../common/metrics';
import { Mailer } from '../notifications/mailer';
import { renderEmail } from '../notifications/templates';

/** Shablon parametri sifatida ruxsat etilgan kalitlar (qolganlari e'tiborsiz — matnga begona qiymat tushmaydi). */
const PARAM_KEYS = ['ttlHours', 'ttlMinutes', 'newEmail'] as const;

/**
 * `mail` navbati (API `MailerService`, MAIL_TRANSPORT=queue): job nomi = shablon (`email_verify`, `password_reset`,
 * `email_change_verify`, `email_changed_notice`, `password_changed_notice`). Matn 4 tilda (`templates.ts`, `mail.*`),
 * barcha qiymatlar HTML-escape qilinadi; havola faqat sayt manzili (WEB_PUBLIC_URL/PUBLIC_WEB_URL) originida bo'lsa
 * tugma sifatida qo'yiladi. Manzil va havola logga yozilmaydi.
 */
@Injectable()
export class MailProcessor implements QueueProcessor {
  constructor(
    private readonly mailer: Mailer,
    private readonly config: WorkerConfig,
    private readonly metrics: WorkerMetrics,
  ) {}

  handlers(): JobHandlers {
    const h = (d: MailJob, ctx: JobContext) => this.send(d, ctx);
    return {
      [JOBS.mailEmailVerify]: h,
      [JOBS.mailPasswordReset]: h,
      [JOBS.mailEmailChangeVerify]: h,
      [JOBS.mailEmailChangedNotice]: h,
      [JOBS.mailPasswordChangedNotice]: h,
    };
  }

  /** Havola faqat o'z saytimiz originida (boshqa domen — fishing ehtimoli, rad etiladi). */
  safeLink(raw: unknown): string | null {
    if (raw === undefined || raw === null || raw === '') return null;
    let url: URL;
    try {
      url = new URL(String(raw));
    } catch {
      throw new PermanentJobError('MAIL_LINK_INVALID', "havola noto'g'ri");
    }
    const allowed = new Set(
      [this.config.get('WEB_PUBLIC_URL'), this.config.get('PUBLIC_WEB_URL')].map(
        (u) => new URL(u).origin,
      ),
    );
    if (!allowed.has(url.origin))
      throw new PermanentJobError('MAIL_LINK_FOREIGN', 'havola sayt manzilida emas');
    return url.toString();
  }

  async send(
    d: MailJob,
    ctx: JobContext,
  ): Promise<{ status: 'sent' | 'skipped'; messageId?: string }> {
    const link = this.safeLink(d.params.link);
    if (!this.mailer.isConfigured()) {
      if (this.config.isProduction) throw new Error('SMTP sozlanmagan (email.smtp) — xat kutmoqda');
      ctx.log.warn({ template: d.template }, 'SMTP sozlanmagan — xat yuborilmadi (dev)');
      this.metrics.notificationsSent.inc({ channel: 'email', status: 'skipped' });
      return { status: 'skipped' };
    }
    const params = Object.fromEntries(
      PARAM_KEYS.filter((k) => d.params[k] !== undefined).map((k) => [k, d.params[k]]),
    );
    const mail = renderEmail(`mail.${d.template}`, d.locale, params, link, {
      transactional: true,
      webUrl: this.config.get('PUBLIC_WEB_URL'),
    });
    const { messageId } = await this.mailer.send({ to: d.to, ...mail });
    this.metrics.notificationsSent.inc({ channel: 'email', status: 'sent' });
    ctx.log.info({ template: d.template, locale: d.locale }, 'xat yuborildi');
    return { status: 'sent', messageId };
  }
}
