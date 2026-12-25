import { Inject, Injectable, Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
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
 * Playmobile (smsxabar.uz broker API): Basic auth, JSON `messages` massivi.
 */
@Injectable()
export class PlaymobileSmsProvider implements SmsProviderAdapter {
  readonly name = 'playmobile';

  constructor(
    private readonly config: AppConfig,
    @Inject(SMS_FETCH) private readonly fetchFn: FetchFn,
    @Optional() private readonly integrations?: IntegrationConfigService,
  ) {}

  /** Kalitlar: seyf (`sms.playmobile`) > env > default; seyf servisi bo'lmasa (unit test) — AppConfig. */
  private cfg(): { login: string; password: string; originator: string; apiUrl: string } {
    const c = this.integrations?.peek('sms.playmobile');
    if (c)
      return {
        login: c.login ?? '',
        password: c.password ?? '',
        originator: c.originator ?? '',
        apiUrl: c.apiUrl ?? this.config.get('PLAYMOBILE_API_URL'),
      };
    return {
      login: this.config.get('PLAYMOBILE_LOGIN'),
      password: this.config.get('PLAYMOBILE_PASSWORD'),
      originator: this.config.get('PLAYMOBILE_ORIGINATOR'),
      apiUrl: this.config.get('PLAYMOBILE_API_URL'),
    };
  }

  isConfigured(): boolean {
    const c = this.cfg();
    return Boolean(c.login && c.password);
  }

  async send(phone: string, text: string): Promise<SmsSendResult> {
    const messageId = `zv${randomUUID().replace(/-/g, '').slice(0, 20)}`;
    const c = this.cfg();
    const auth = Buffer.from(`${c.login}:${c.password}`).toString('base64');
    const res = await this.fetchFn(c.apiUrl, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/json; charset=utf-8',
      },
      body: JSON.stringify({
        messages: [
          {
            recipient: toMsisdn(phone),
            'message-id': messageId,
            sms: { originator: c.originator, content: { text } },
          },
        ],
      }),
      signal: AbortSignal.timeout(this.config.get('SMS_HTTP_TIMEOUT_MS')),
    });
    const body = await readBody(res);
    if (!res.ok) throw new SmsProviderError(this.name, `yuborilmadi (${res.status})`, body);
    return { providerMessageId: messageId, raw: body };
  }
}
