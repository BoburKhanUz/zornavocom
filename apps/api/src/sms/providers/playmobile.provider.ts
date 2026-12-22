import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { AppConfig } from '../../config/app-config.service';
import { FetchFn, readBody, SMS_FETCH, SmsProviderAdapter, SmsProviderError, SmsSendResult, toMsisdn } from '../sms.types';

/**
 * Playmobile (smsxabar.uz broker API): Basic auth, JSON `messages` massivi.
 */
@Injectable()
export class PlaymobileSmsProvider implements SmsProviderAdapter {
  readonly name = 'playmobile';

  constructor(
    private readonly config: AppConfig,
    @Inject(SMS_FETCH) private readonly fetchFn: FetchFn,
  ) {}

  isConfigured(): boolean {
    return Boolean(this.config.get('PLAYMOBILE_LOGIN') && this.config.get('PLAYMOBILE_PASSWORD'));
  }

  async send(phone: string, text: string): Promise<SmsSendResult> {
    const messageId = `zv${randomUUID().replace(/-/g, '').slice(0, 20)}`;
    const auth = Buffer.from(`${this.config.get('PLAYMOBILE_LOGIN')}:${this.config.get('PLAYMOBILE_PASSWORD')}`).toString('base64');
    const res = await this.fetchFn(this.config.get('PLAYMOBILE_API_URL'), {
      method: 'POST',
      headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({
        messages: [
          {
            recipient: toMsisdn(phone),
            'message-id': messageId,
            sms: { originator: this.config.get('PLAYMOBILE_ORIGINATOR'), content: { text } },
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
