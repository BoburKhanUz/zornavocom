import { Inject, Injectable, Optional } from '@nestjs/common';
import { AppConfig } from '../../config/app-config.service';
import { IntegrationConfigService } from '../../integrations/integration-config.service';
import {
  FetchFn,
  readBody,
  SMS_FETCH,
  SmsProviderAdapter,
  SmsProviderError,
  SmsSendResult,
  toMsisdn,
} from '../sms.types';

/**
 * Eskiz.uz: email/parol bilan token olinadi (POST /auth/login), muddati o'tsa PATCH /auth/refresh yoki qayta login.
 * Yuborish: POST /message/sms/send (multipart/form: mobile_phone, message, from).
 * Eslatma: Eskiz'da SMS matni shabloni oldindan tasdiqlangan bo'lishi kerak.
 */
@Injectable()
export class EskizSmsProvider implements SmsProviderAdapter {
  readonly name = 'eskiz';
  private token: string | null = null;

  /** Token qaysi hisobga tegishli (seyfda login almashsa token tashlanadi). */
  private tokenFor: string | null = null;

  constructor(
    private readonly config: AppConfig,
    @Inject(SMS_FETCH) private readonly fetchFn: FetchFn,
    @Optional() private readonly integrations?: IntegrationConfigService,
  ) {}

  /** Kalitlar: seyf (`sms.eskiz`) > env > default; seyf servisi bo'lmasa (unit test) — AppConfig. */
  private cfg(): { email: string; password: string; from: string; apiUrl: string } {
    const c = this.integrations?.peek('sms.eskiz');
    const out = c
      ? {
          email: c.email ?? '',
          password: c.password ?? '',
          from: c.from ?? '',
          apiUrl: c.apiUrl ?? this.config.get('ESKIZ_API_URL'),
        }
      : {
          email: this.config.get('ESKIZ_EMAIL'),
          password: this.config.get('ESKIZ_PASSWORD'),
          from: this.config.get('ESKIZ_FROM'),
          apiUrl: this.config.get('ESKIZ_API_URL'),
        };
    const who = `${out.apiUrl}\u0000${out.email}\u0000${out.password}`;
    if (this.tokenFor !== who) {
      this.token = null;
      this.tokenFor = who;
    }
    return out;
  }

  isConfigured(): boolean {
    const c = this.cfg();
    return Boolean(c.email && c.password);
  }

  private url(path: string) {
    return `${this.cfg().apiUrl.replace(/\/$/, '')}${path}`;
  }

  private signal() {
    return AbortSignal.timeout(this.config.get('SMS_HTTP_TIMEOUT_MS'));
  }

  async login(): Promise<string> {
    const form = new FormData();
    const c = this.cfg();
    form.set('email', c.email);
    form.set('password', c.password);
    const res = await this.fetchFn(this.url('/auth/login'), {
      method: 'POST',
      body: form,
      signal: this.signal(),
    });
    const body = (await readBody(res)) as { data?: { token?: string } } | null;
    if (!res.ok || !body?.data?.token)
      throw new SmsProviderError(this.name, `login muvaffaqiyatsiz (${res.status})`, body);
    this.token = body.data.token;
    return this.token;
  }

  async refresh(): Promise<string> {
    if (!this.token) return this.login();
    const res = await this.fetchFn(this.url('/auth/refresh'), {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${this.token}` },
      signal: this.signal(),
    });
    const body = (await readBody(res)) as { data?: { token?: string } } | null;
    if (!res.ok || !body?.data?.token) return this.login();
    this.token = body.data.token;
    return this.token;
  }

  private async doSend(token: string, phone: string, text: string) {
    const form = new FormData();
    form.set('mobile_phone', toMsisdn(phone));
    form.set('message', text);
    form.set('from', this.cfg().from);
    return this.fetchFn(this.url('/message/sms/send'), {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form,
      signal: this.signal(),
    });
  }

  async send(phone: string, text: string): Promise<SmsSendResult> {
    this.cfg(); // hisob almashgan bo'lsa eski tokenni tashlaydi
    let token = this.token ?? (await this.login());
    let res = await this.doSend(token, phone, text);
    if (res.status === 401) {
      token = await this.refresh();
      res = await this.doSend(token, phone, text);
    }
    const body = (await readBody(res)) as { id?: string | number; status?: string } | null;
    if (!res.ok || body?.status === 'error')
      throw new SmsProviderError(this.name, `yuborilmadi (${res.status})`, body);
    return { providerMessageId: body?.id !== undefined ? String(body.id) : undefined, raw: body };
  }
}
