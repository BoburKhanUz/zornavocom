import { Inject, Injectable } from '@nestjs/common';
import { AppConfig } from '../../config/app-config.service';
import { FetchFn, readBody, SMS_FETCH, SmsProviderAdapter, SmsProviderError, SmsSendResult, toMsisdn } from '../sms.types';

/**
 * Eskiz.uz: email/parol bilan token olinadi (POST /auth/login), muddati o'tsa PATCH /auth/refresh yoki qayta login.
 * Yuborish: POST /message/sms/send (multipart/form: mobile_phone, message, from).
 * Eslatma: Eskiz'da SMS matni shabloni oldindan tasdiqlangan bo'lishi kerak.
 */
@Injectable()
export class EskizSmsProvider implements SmsProviderAdapter {
  readonly name = 'eskiz';
  private token: string | null = null;

  constructor(
    private readonly config: AppConfig,
    @Inject(SMS_FETCH) private readonly fetchFn: FetchFn,
  ) {}

  isConfigured(): boolean {
    return Boolean(this.config.get('ESKIZ_EMAIL') && this.config.get('ESKIZ_PASSWORD'));
  }

  private url(path: string) {
    return `${this.config.get('ESKIZ_API_URL').replace(/\/$/, '')}${path}`;
  }

  private signal() {
    return AbortSignal.timeout(this.config.get('SMS_HTTP_TIMEOUT_MS'));
  }

  async login(): Promise<string> {
    const form = new FormData();
    form.set('email', this.config.get('ESKIZ_EMAIL'));
    form.set('password', this.config.get('ESKIZ_PASSWORD'));
    const res = await this.fetchFn(this.url('/auth/login'), { method: 'POST', body: form, signal: this.signal() });
    const body = (await readBody(res)) as { data?: { token?: string } } | null;
    if (!res.ok || !body?.data?.token) throw new SmsProviderError(this.name, `login muvaffaqiyatsiz (${res.status})`, body);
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
    form.set('from', this.config.get('ESKIZ_FROM'));
    return this.fetchFn(this.url('/message/sms/send'), {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form,
      signal: this.signal(),
    });
  }

  async send(phone: string, text: string): Promise<SmsSendResult> {
    let token = this.token ?? (await this.login());
    let res = await this.doSend(token, phone, text);
    if (res.status === 401) {
      token = await this.refresh();
      res = await this.doSend(token, phone, text);
    }
    const body = (await readBody(res)) as { id?: string | number; status?: string } | null;
    if (!res.ok || body?.status === 'error') throw new SmsProviderError(this.name, `yuborilmadi (${res.status})`, body);
    return { providerMessageId: body?.id !== undefined ? String(body.id) : undefined, raw: body };
  }
}
