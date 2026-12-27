import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { BillingConfig } from '../../billing.config';
import { BillingHttp } from '../../core/http-client';
import { tiyinToSum } from '../../core/money';

export interface ClickOfdItem {
  Name: string;
  /** IKPU (MXIK) kodi. */
  SPIC: string;
  PackageCode: string;
  /** Narx tiyinda (Click OFD hujjati bo'yicha). */
  Price: number;
  Amount: number;
  VAT: number;
  VATPercent: number;
  CommissionInfo?: { TIN?: string; PINFL?: string };
}

/**
 * Click Merchant API (https://docs.click.uz/merchant-api-request): `Auth: merchant_user_id:digest:timestamp`,
 * digest = sha1(timestamp + secret_key). Card token (rekurrent), to'lovni qaytarish (reversal), OFD fiskal ma'lumot.
 * Shop API (prepare/complete) kiruvchi callback'lari — ClickShopService.
 */
@Injectable()
export class ClickMerchantClient {
  constructor(private readonly config: BillingConfig) {}

  private headers(): Record<string, string> {
    const ts = Math.floor(Date.now() / 1000).toString();
    const digest = createHash('sha1')
      .update(ts + this.config.env.CLICK_SECRET_KEY)
      .digest('hex');
    return { Auth: `${this.config.env.CLICK_MERCHANT_USER_ID}:${digest}:${ts}` };
  }

  private req<T>(method: string, path: string, body?: unknown): Promise<T> {
    return BillingHttp.json<T>(`${this.config.env.CLICK_API_URL}${path}`, {
      method,
      headers: this.headers(),
      body,
      timeoutMs: this.config.env.BILLING_HTTP_TIMEOUT_MS,
    });
  }

  private get serviceId(): number {
    return Number(this.config.env.CLICK_SERVICE_ID);
  }

  /** Karta tokenini so'rash: Click foydalanuvchiga SMS yuboradi. `temporary: 0` — doimiy (rekurrent) token. */
  requestCardToken(cardNumber: string, expireDate: string) {
    return this.req<{
      error_code: number;
      error_note: string;
      card_token?: string;
      phone_number?: string;
      temporary?: number;
    }>('POST', '/card_token/request', {
      service_id: this.serviceId,
      card_number: cardNumber,
      expire_date: expireDate,
      temporary: 0,
    });
  }

  verifyCardToken(cardToken: string, smsCode: string) {
    return this.req<{ error_code: number; error_note: string; card_number?: string }>(
      'POST',
      '/card_token/verify',
      {
        service_id: this.serviceId,
        card_token: cardToken,
        sms_code: Number(smsCode),
      },
    );
  }

  /** Token bilan to'lov. `transaction_parameter` = order_ref (Shop API callback'larida merchant_trans_id). */
  payWithToken(cardToken: string, amountMinor: bigint, orderRef: string) {
    return this.req<{
      error_code: number;
      error_note: string;
      payment_id?: number;
      payment_status?: number;
    }>('POST', '/card_token/payment', {
      service_id: this.serviceId,
      card_token: cardToken,
      amount: Number(tiyinToSum(amountMinor)),
      transaction_parameter: orderRef,
    });
  }

  deleteCardToken(cardToken: string) {
    return this.req<{ error_code: number; error_note: string }>(
      'DELETE',
      `/card_token/${this.serviceId}/${encodeURIComponent(cardToken)}`,
    );
  }

  /** To'liq qaytarish (reversal). */
  reversePayment(paymentId: string) {
    return this.req<{ error_code: number; error_note: string; payment_id?: number }>(
      'DELETE',
      `/payment/reversal/${this.serviceId}/${encodeURIComponent(paymentId)}`,
    );
  }

  /** Qisman qaytarish. */
  partialReversePayment(paymentId: string, amountMinor: bigint) {
    return this.req<{ error_code: number; error_note: string; payment_id?: number }>(
      'DELETE',
      `/payment/partial_reversal/${this.serviceId}/${encodeURIComponent(paymentId)}/${tiyinToSum(amountMinor)}`,
    );
  }

  /** Fiskal ma'lumot (OFD) yuborish. */
  submitOfdItems(paymentId: string, items: ClickOfdItem[], receivedCardMinor: bigint) {
    return this.req<{ error_code: number; error_note: string }>(
      'POST',
      '/payment/ofd_data/submit_items',
      {
        service_id: this.serviceId,
        payment_id: Number(paymentId),
        items,
        received_ecash: 0,
        received_cash: 0,
        received_card: Number(receivedCardMinor),
      },
    );
  }

  /** Fiskal chek QR havolasi. */
  getOfdQr(paymentId: string) {
    return this.req<{
      error_code: number;
      error_note?: string;
      qrCodeURL?: string;
      fiscal_sign?: string;
      terminal_id?: string;
    }>('GET', `/payment/ofd_data/${this.serviceId}/${encodeURIComponent(paymentId)}`);
  }
}
