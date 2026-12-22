import { Injectable, Logger } from '@nestjs/common';
import { AppConfig } from '../config/app-config.service';

/** Cloudflare Turnstile tokenini server tomonda tekshirish. */
@Injectable()
export class TurnstileService {
  private readonly logger = new Logger(TurnstileService.name);
  /** Testlarda almashtirish uchun. */
  fetchFn: typeof fetch = (...args) => fetch(...args);

  constructor(private readonly config: AppConfig) {}

  get enabled(): boolean {
    return Boolean(this.config.get('TURNSTILE_SECRET_KEY'));
  }

  async verify(token: string | undefined, ip: string | null): Promise<boolean> {
    if (!this.enabled) return true;
    if (!token) return false;
    try {
      const form = new URLSearchParams({ secret: this.config.get('TURNSTILE_SECRET_KEY'), response: token });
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
