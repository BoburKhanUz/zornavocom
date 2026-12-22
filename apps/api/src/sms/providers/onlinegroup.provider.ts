import { Inject, Injectable } from '@nestjs/common';
import { AppConfig } from '../../config/app-config.service';
import { FetchFn, readBody, SMS_FETCH, SmsProviderAdapter, SmsProviderError, SmsSendResult, toMsisdn } from '../sms.types';

/**
 * sms.onlinegroup.uz — hujjatlari ochiq emas, shuning uchun so'rov formati alohida funksiyalarda:
 * haqiqiy API ma'lum bo'lganda faqat `buildRequest` va `parseResponse` ni o'zgartirish kifoya.
 * Hozirgi taxmin: POST {ONLINEGROUP_API_URL}{ONLINEGROUP_SEND_PATH}, `Authorization: Bearer <token>`,
 * JSON `{ phone, message, from }`; javobda `id` | `message_id` | `data.id`.
 */
@Injectable()
export class OnlineGroupSmsProvider implements SmsProviderAdapter {
  readonly name = 'onlinegroup';

  constructor(
    private readonly config: AppConfig,
    @Inject(SMS_FETCH) private readonly fetchFn: FetchFn,
  ) {}

  isConfigured(): boolean {
    return Boolean(this.config.get('ONLINEGROUP_TOKEN'));
  }

  buildRequest(phone: string, text: string): { url: string; init: RequestInit } {
    const base = this.config.get('ONLINEGROUP_API_URL').replace(/\/$/, '');
    return {
      url: `${base}${this.config.get('ONLINEGROUP_SEND_PATH')}`,
      init: {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.config.get('ONLINEGROUP_TOKEN')}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ phone: toMsisdn(phone), message: text, from: this.config.get('ONLINEGROUP_FROM') || undefined }),
      },
    };
  }

  parseResponse(status: number, body: unknown): SmsSendResult {
    const b = (body ?? {}) as { id?: unknown; message_id?: unknown; data?: { id?: unknown }; success?: boolean; status?: unknown };
    if (status < 200 || status >= 300 || b.success === false || b.status === 'error') {
      throw new SmsProviderError(this.name, `yuborilmadi (${status})`, body);
    }
    const id = b.id ?? b.message_id ?? b.data?.id;
    return { providerMessageId: id !== undefined ? String(id) : undefined, raw: body };
  }

  async send(phone: string, text: string): Promise<SmsSendResult> {
    const { url, init } = this.buildRequest(phone, text);
    const res = await this.fetchFn(url, { ...init, signal: AbortSignal.timeout(this.config.get('SMS_HTTP_TIMEOUT_MS')) });
    return this.parseResponse(res.status, await readBody(res));
  }
}
