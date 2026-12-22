import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { BillingConfig } from '../../billing.config';
import { BillingHttp } from '../../core/http-client';

export interface OctoPrepareResponse {
  error: number;
  errMessage?: string;
  status?: string;
  data?: { shop_transaction_id: string; octo_payment_UUID: string; status: string; octo_pay_url?: string; total_sum?: number | string; refunded_sum?: number; currency?: string };
  /** Ba'zi javoblarda maydonlar ildizda keladi. */
  shop_transaction_id?: string;
  octo_payment_UUID?: string;
  octo_pay_url?: string;
  total_sum?: number | string;
  currency?: string;
}

/** Octo holatlari: created, wait_user_action, waiting_for_capture, succeeded, canceled, (refunded). */
export type OctoStatus = 'created' | 'wait_user_action' | 'waiting_for_capture' | 'succeeded' | 'canceled' | 'refunded' | string;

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
      body: { octo_shop_id: Number(this.config.env.OCTO_SHOP_ID), octo_secret: this.config.env.OCTO_SECRET, ...body },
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
    return this.post<{ error: number; errMessage?: string; data?: { refund_id?: string; status?: string } }>('refund', {
      shop_refund_id: shopRefundId,
      octo_payment_UUID: octoPaymentUuid,
      amount: amountSum,
    });
  }

  /** Callback imzosi: sha1(unique_key + octo_payment_UUID + status), katta harf (Octo hujjati). */
  signature(uuid: string, status: string): string {
    return createHash('sha1').update(`${this.config.env.OCTO_UNIQUE_KEY}${uuid}${status}`).digest('hex').toUpperCase();
  }
}
