import { Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';
import { AppConfig } from '../config/app-config.service';
import { IntegrationConfigService } from '../integrations/integration-config.service';
import { MetricsService } from '../metrics/metrics.service';

/** Cloudflare Turnstile tokenini server tomonda tekshirish. */
@Injectable()
export class TurnstileService implements OnModuleInit {
  private readonly logger = new Logger(TurnstileService.name);
  /** Testlarda almashtirish uchun. */
  fetchFn: typeof fetch = (...args) => fetch(...args);

  constructor(
    private readonly config: AppConfig,
    @Optional() private readonly metrics?: MetricsService,
    @Optional() private readonly integrations?: IntegrationConfigService,
  ) {}

  /** Maxfiy kalit: seyf (`security.turnstile`) > env (TURNSTILE_SECRET_KEY). */
  private secret(): string {
    return (
      (this.integrations
        ? this.integrations.peek('security.turnstile').secretKey
        : this.config.get('TURNSTILE_SECRET_KEY')) ?? ''
    );
  }

  /** Productionda captcha o'chiq bo'lsa — ishga tushishda ogohlantirish va `zornavo_turnstile_enabled 0` metrikasi. */
  onModuleInit(): void {
    this.metrics?.turnstileEnabled.set(this.enabled ? 1 : 0);
    if (!this.enabled && this.config.isProduction) {
      this.logger.warn(
        { alert: 'turnstile_disabled' },
        "ALERT: TURNSTILE_SECRET_KEY berilmagan — productionda captcha o'chiq (OTP/kirish suiiste'moliga ochiq)",
      );
    }
  }

  get enabled(): boolean {
    return Boolean(this.secret());
  }

  async verify(token: string | undefined, ip: string | null): Promise<boolean> {
    const secret = this.integrations
      ? ((await this.integrations.get('security.turnstile')).secretKey ?? '')
      : this.secret();
    if (!secret) return true;
    if (!token) return false;
    try {
      const form = new URLSearchParams({ secret, response: token });
      if (ip) form.set('remoteip', ip);
      const res = await this.fetchFn('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(5000),
      });
      const body = (await res.json()) as { success?: boolean; 'error-codes'?: string[] };
      return body.success === true;
    } catch (err) {
      this.logger.error({ err }, 'Turnstile tekshiruvi ishlamadi');
      return false;
    }
  }
}
