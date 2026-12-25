import { Injectable, Logger } from '@nestjs/common';
import { maskPhone } from '../../common/security/mask.util';
import type { SmsProviderAdapter, SmsSendResult } from '../sms.types';

/**
 * Dev/test provayder: SMS yubormaydi, matnni konsolga yozadi va xotirada saqlaydi (testlar kodni shu yerdan o'qiydi).
 * Productionda env validatsiyasi uni taqiqlaydi.
 */
@Injectable()
export class MockSmsProvider implements SmsProviderAdapter {
  readonly name = 'mock';
  private readonly logger = new Logger('MockSms');
  readonly outbox: { phone: string; text: string; at: Date }[] = [];
  /** Testlar uchun: true bo'lsa xato tashlaydi (failover sinovi). */
  failNext = false;

  isConfigured(): boolean {
    return true;
  }

  async send(phone: string, text: string): Promise<SmsSendResult> {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('mock failure');
    }
    this.outbox.push({ phone, text, at: new Date() });
    if (this.outbox.length > 100) this.outbox.shift();
    // Faqat dev: kodni ko'rish uchun to'liq matn. (Prod'da mock yoqilmaydi.)
    this.logger.warn(`[MOCK SMS] ${maskPhone(phone)}: ${text}`);
    return { providerMessageId: `mock-${Date.now()}` };
  }

  lastTo(phone: string): string | undefined {
    for (let i = this.outbox.length - 1; i >= 0; i--)
      if (this.outbox[i].phone === phone) return this.outbox[i].text;
    return undefined;
  }
}
