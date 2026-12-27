import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { BillingConfig } from '../../billing.config';
import { BillingHttp } from '../../core/http-client';

export interface OctoPrepareResponse {
  error: number;
  errMessage?: string;
  status?: string;
  data?: {
    shop_transaction_id: string;
    octo_payment_UUID: string;
    status: string;
    octo_pay_url?: string;
    total_sum?: number | string;
    refunded_sum?: number;
    currency?: string;
  };
  /** Ba'zi javoblarda maydonlar ildizda keladi. */
  shop_transaction_id?: string;
  octo_payment_UUID?: string;
  octo_pay_url?: string;
  total_sum?: number | string;
  currency?: string;
}

export interface OctoBindResponse {
  error: number;
  errMessage?: string;
  data?: {
    bind_url?: string;
    octo_bind_url?: string;
    url?: string;
    redirect_url?: string;
    status?: string;
  };
  bind_url?: string;
  octo_bind_url?: string;
  url?: string;
  redirect_url?: string;
}

/** `bind_card` javobidan hosted sahifa havolasini ajratish (Octo javob maydonlari versiyaga qarab farq qiladi). */
export function octoBindUrl(r: OctoBindResponse): string | null {
  const d = r.data ?? {};
  return (
    d.bind_url ??
    d.octo_bind_url ??
    d.redirect_url ??
    d.url ??
    r.bind_url ??
    r.octo_bind_url ??
    r.redirect_url ??
    r.url ??
    null
  );
}

/** Octo holatlari: created, wait_user_action, waiting_for_capture, succeeded, canceled, (refunded). */
export type OctoStatus =
  | 'created'
  | 'wait_user_action'
  | 'waiting_for_capture'
  | 'succeeded'
  | 'canceled'
  | 'refunded'
  | string;

/**
 * Octo (https://help.octo.uz) — O'zbekiston merchantlari uchun xalqaro Visa/Mastercard (3-D Secure) va
 * Uzcard/Humo ekvayringi bitta API'da. Tanlov sababi: Stripe O'zbekiston yuridik shaxslarini qo'llamaydi,
 * Payze/CloudPayments rezident bo'lmagan merchant talab qiladi; Octo esa so'mda hisob-kitob, `test: true` sandbox,
 * bir bosqichli to'lov (auto_capture), callback (`notify_url`), qaytarish (`refund`) va fiskal savat (`basket`) beradi.
 */
@Injectable()
export class OctoClient {
  constructor(private readonly config: BillingConfig) {}

  private post<T>(method: string, body: Record<string, unknown>): Promise<T> {
    return BillingHttp.json<T>(`${this.config.env.OCTO_API_URL}/${method}`, {
      body: {
        octo_shop_id: Number(this.config.env.OCTO_SHOP_ID),
        octo_secret: this.config.env.OCTO_SECRET,
        ...body,
      },
      timeoutMs: this.config.env.BILLING_HTTP_TIMEOUT_MS,
    });
  }

  preparePayment(body: Record<string, unknown>): Promise<OctoPrepareResponse> {
    return this.post('prepare_payment', { ...body, test: this.config.sandbox });
  }

  /** Holatni so'rash: `prepare_payment` faqat shop_transaction_id bilan (server-server, callback'ni tasdiqlash uchun). */
  checkStatus(shopTransactionId: string): Promise<OctoPrepareResponse> {
    return this.post('prepare_payment', { shop_transaction_id: shopTransactionId });
  }

  refund(octoPaymentUuid: string, shopRefundId: string, amountSum: number) {
    return this.post<{
      error: number;
      errMessage?: string;
      data?: { refund_id?: string; status?: string };
    }>('refund', {
      shop_refund_id: shopRefundId,
      octo_payment_UUID: octoPaymentUuid,
      amount: amountSum,
    });
  }

  /**
   * Karta tokenizatsiyasi (Octo `bind_card`): Octo hosted sahifasini qaytaradi — karta raqami bizning serverdan
   * o'tmaydi (PCI SAQ-A). Yakuniy natija (token) `bind_notify_url` ga POST qilinadi.
   */
  bindCard(body: Record<string, unknown>): Promise<OctoBindResponse> {
    return this.post('bind_card', { ...body, test: this.config.sandbox });
  }

  /** Saqlangan token bilan to'lovni tasdiqlash (`prepare_payment` dan keyin `pay/{octo_payment_UUID}`). */
  payWithToken(octoPaymentUuid: string, cardToken: string): Promise<OctoPrepareResponse> {
    return this.post(`pay/${encodeURIComponent(octoPaymentUuid)}`, { card_token: cardToken });
  }

  /** Tokenni bekor qilish (karta o'chirilganda). */
  blockCardToken(cardToken: string): Promise<{ error: number; errMessage?: string }> {
    return this.post('block_card_token', { card_token: cardToken });
  }

  /** Callback imzosi: sha1(unique_key + octo_payment_UUID + status), katta harf (Octo hujjati). */
  signature(uuid: string, status: string): string {
    return createHash('sha1')
      .update(`${this.config.env.OCTO_UNIQUE_KEY}${uuid}${status}`)
      .digest('hex')
      .toUpperCase();
  }
}
