import { Inject, Injectable, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { Gauge } from 'prom-client';
import type { Logger } from 'pino';
import { IntegrationConfigService } from '../../../api/src/integrations/integration-config.service';
import { LOGGER } from '../common/logger';
import { WorkerMetrics } from '../common/metrics';
import { WorkerConfig } from '../config/worker-config.service';
import { Mailer } from '../notifications/mailer';

/**
 * - `ok` — sozlangan va (productionda) SMTP serveri javob berdi;
 * - `unconfigured` — seyf `email.smtp` ham, env (SMTP_*) ham to'liq emas;
 * - `unreachable` — sozlangan, lekin ulanish/autentifikatsiya muvaffaqiyatsiz;
 * - `not_required` — xatlar navbat orqali yuborilmaydi (MAIL_TRANSPORT≠queue) yoki production emas.
 */
export type SmtpState = 'ok' | 'unconfigured' | 'unreachable' | 'not_required';
export interface SmtpStatus {
  state: SmtpState;
  /** Yetishmayotgan maydon NOMLARI (qiymatlar hech qachon). */
  missing: string[];
  checkedAt: string | null;
}

const RECHECK_MS = 5 * 60_000;
const VERIFY_TIMEOUT_MS = 10_000;
/** `email.smtp` majburiy maydonlari (`from` — MAIL_FROM zaxirasi bor). */
const REQUIRED = ['host', 'port', 'user', 'password'] as const;

/**
 * SMTP ishga tushish tekshiruvi. Productionda `MAIL_TRANSPORT=queue` bo'lsa (API xatlarni `mail` navbatiga qo'yadi,
 * worker yuboradi) SMTP sozlamasi ishga tushishda va har 5 daqiqada tekshiriladi. Worker YIQILMAYDI: holat `/health`
 * da (`status: degraded`) va `zornavo_worker_smtp_ready` gauge'ida ko'rinadi, `WorkerSmtpNotReady` ogohlantirishi
 * ishga tushadi (infra/prod/monitoring/prometheus/rules/app.yml). Admin seyfga kalit kiritgach keyingi tekshiruvda tiklanadi.
 */
@Injectable()
export class SmtpHealthService implements OnApplicationBootstrap, OnApplicationShutdown {
  private status: SmtpStatus = { state: 'not_required', missing: [], checkedAt: null };
  private timer?: NodeJS.Timeout;
  private readonly gauge: Gauge<'state'>;

  constructor(
    private readonly config: WorkerConfig,
    private readonly integrations: IntegrationConfigService,
    private readonly mailer: Mailer,
    metrics: WorkerMetrics,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {
    const existing = metrics.registry.getSingleMetric('zornavo_worker_smtp_ready') as
      Gauge<'state'> | undefined;
    this.gauge =
      existing ??
      new Gauge({
        name: 'zornavo_worker_smtp_ready',
        help: "SMTP (email.smtp) tayyor: 1 — ok yoki talab qilinmaydi, 0 — sozlanmagan/ulanib bo'lmadi (state yorlig'ida sabab)",
        labelNames: ['state'] as const,
        registers: [metrics.registry],
      });
  }

  /** Productionda va xatlar navbat orqali ketganda tekshiriladi. */
  required(): boolean {
    return this.config.isProduction && this.config.get('MAIL_TRANSPORT') === 'queue';
  }

  current(): SmtpStatus {
    return this.status;
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.check();
    if (this.required()) {
      this.timer = setInterval(() => void this.check(), RECHECK_MS);
      this.timer.unref();
    }
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async check(): Promise<SmtpStatus> {
    let next: SmtpStatus;
    try {
      next = await this.evaluate();
    } catch (err) {
      // Tekshiruvning o'zi yiqilmasin (masalan DB vaqtincha yo'q) — `unreachable` sifatida ko'rsatiladi.
      next = { state: 'unreachable', missing: [], checkedAt: new Date().toISOString() };
      this.logger.warn({ err: (err as Error)?.name }, 'SMTP tekshiruvi bajarilmadi');
    }
    const prev = this.status.state;
    this.status = next;
    this.gauge.reset();
    this.gauge.set(
      { state: next.state },
      next.state === 'ok' || next.state === 'not_required' ? 1 : 0,
    );
    if (next.state !== prev && next.state !== 'not_required') {
      if (next.state === 'ok') this.logger.info('SMTP tayyor (email.smtp)');
      else
        this.logger.error(
          { state: next.state, missing: next.missing },
          'SMTP tayyor emas — email xatlari navbatda kutadi (admin → Integratsiyalar → email.smtp)',
        );
    }
    return next;
  }

  private async evaluate(): Promise<SmtpStatus> {
    const checkedAt = new Date().toISOString();
    if (!this.required()) return { state: 'not_required', missing: [], checkedAt };
    const c = (await this.integrations.get('email.smtp')) as Partial<
      Record<(typeof REQUIRED)[number] | 'from', string>
    >;
    const missing: string[] = REQUIRED.filter((k) => !c[k]);
    if (c.port && !/^\d{1,5}$/.test(c.port)) missing.push('port');
    if (!c.from && !this.config.get('MAIL_FROM')) missing.push('from');
    if (missing.length) return { state: 'unconfigured', missing: [...new Set(missing)], checkedAt };
    const reachable = await this.mailer.verify(VERIFY_TIMEOUT_MS);
    return { state: reachable ? 'ok' : 'unreachable', missing: [], checkedAt };
  }
}
