import { Injectable } from '@nestjs/common';
import { BillingConfig } from '../../billing.config';
import { BillingHttp, ProviderHttpError } from '../../core/http-client';

export interface PaymeCard {
  number: string;
  expire: string;
  token: string;
  recurrent: boolean;
  verify: boolean;
  type?: string;
}

export interface PaymeReceipt {
  _id: string;
  state: number;
  amount: number;
  create_time: number;
  pay_time?: number;
}

export class PaymeApiError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Payme Subscribe API (https://developer.help.paycom.uz/protokol-subscribe-api): kartalar va cheklar.
 * Server metodlari `X-Auth: <merchant_id>:<key>` bilan. `cards.create`/`cards.get_verify_code`/`cards.verify` —
 * faqat klientda (`X-Auth: <merchant_id>`), karta raqami serverimizga kelmaydi.
 *
 * Rekurrent to'lov: `receipts.create` (account = order_ref, detail = fiskal) → `receipts.pay` (token).
 * Payme to'lovni Merchant API orqali o'tkazadi — bizning `CheckPerform/Create/PerformTransaction` endpointimiz chaqiriladi,
 * shuning uchun obuna faollashtirish bitta joyda (PaymeMerchantService).
 * Chek holatlari: 0 yaratilgan, 4 to'langan, 50 bekor qilingan, 21/30 jarayonda...
 */
@Injectable()
export class PaymeSubscribeClient {
  constructor(private readonly config: BillingConfig) {}

  private async call<T>(method: string, params: Record<string, unknown>): Promise<T> {
    const res = await BillingHttp.json<{
      result?: T;
      error?: { code: number; message: string | Record<string, string> };
    }>(this.config.paymeApiUrl, {
      headers: { 'X-Auth': `${this.config.env.PAYME_MERCHANT_ID}:${this.config.paymeKey}` },
      body: { id: Date.now(), method, params },
      timeoutMs: this.config.env.BILLING_HTTP_TIMEOUT_MS,
    });
    if (res.error) {
      const msg =
        typeof res.error.message === 'string'
          ? res.error.message
          : (res.error.message.en ?? res.error.message.ru ?? 'Payme error');
      throw new PaymeApiError(res.error.code, msg);
    }
    if (res.result === undefined) throw new ProviderHttpError("Payme bo'sh javob", 200);
    return res.result;
  }

  /** Token tekshiruvi: karta verifikatsiyadan o'tgan va rekurrentmi. */
  async checkCard(token: string): Promise<PaymeCard> {
    const r = await this.call<{ card: PaymeCard }>('cards.check', { token });
    return r.card;
  }

  async removeCard(token: string): Promise<void> {
    await this.call('cards.remove', { token });
  }

  async createReceipt(
    amountMinor: bigint,
    account: Record<string, string>,
    detail?: unknown,
    description?: string,
  ): Promise<PaymeReceipt> {
    const r = await this.call<{ receipt: PaymeReceipt }>('receipts.create', {
      amount: Number(amountMinor),
      account,
      ...(description ? { description } : {}),
      ...(detail ? { detail } : {}),
    });
    return r.receipt;
  }

  async payReceipt(receiptId: string, token: string): Promise<PaymeReceipt> {
    const r = await this.call<{ receipt: PaymeReceipt }>('receipts.pay', { id: receiptId, token });
    return r.receipt;
  }

  async cancelReceipt(receiptId: string): Promise<PaymeReceipt> {
    const r = await this.call<{ receipt: PaymeReceipt }>('receipts.cancel', { id: receiptId });
    return r.receipt;
  }
}
