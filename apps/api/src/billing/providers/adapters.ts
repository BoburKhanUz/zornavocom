import { Injectable, Logger } from '@nestjs/common';
import type { Payment } from '@prisma/client';
import { BILLING_ERROR_CODES } from '@zornavo/shared';
import { Errors } from '../../common/errors/app-exception';
import { BillingConfig } from '../billing.config';
import { tiyinToSum } from '../core/money';
import { readPaymentMeta } from '../core/payment-meta';
import { FiscalService } from '../fiscal.service';
import { ClickMerchantClient } from './click/click-merchant.client';
import { OctoClient } from './octo/octo.client';
import { PaymeApiError, PaymeSubscribeClient } from './payme/payme-subscribe.client';
import type {
  ChargeResult,
  PaymentProviderAdapter,
  RedirectContext,
  RefundResult,
} from './provider.types';

const langOf = (locale: string) =>
  locale.startsWith('ru') ? 'ru' : locale.startsWith('en') ? 'en' : 'uz';

/** Payme: checkout havolasi `checkout.paycom.uz/<base64(m=..;ac.order_id=..;a=..;c=..;l=..)>`, Subscribe API bilan rekurrent. */
@Injectable()
export class PaymeAdapter implements PaymentProviderAdapter {
  readonly provider = 'payme' as const;
  constructor(
    private readonly config: BillingConfig,
    private readonly api: PaymeSubscribeClient,
    private readonly fiscal: FiscalService,
  ) {}

  isConfigured() {
    return this.config.isConfigured('payme');
  }

  checkoutUrl(payment: Payment, returnUrl: string, locale: string): string {
    const parts = [
      `m=${this.config.env.PAYME_MERCHANT_ID}`,
      `ac.${this.config.env.PAYME_ACCOUNT_FIELD}=${payment.orderRef}`,
      `a=${payment.amountMinor.toString()}`,
      `l=${langOf(locale)}`,
      `c=${returnUrl}`,
      `ct=${15 * 60_000}`,
      'cr=UZS',
    ];
    return `${this.config.paymeCheckoutUrl}/${Buffer.from(parts.join(';')).toString('base64')}`;
  }

  async createRedirect(ctx: RedirectContext) {
    return this.checkoutUrl(ctx.payment, ctx.returnUrl, ctx.locale);
  }

  /** Rekurrent: receipts.create → receipts.pay. Faollashtirish Payme Merchant API callback'i (PerformTransaction) orqali. */
  async chargeSaved(payment: Payment, token: string): Promise<ChargeResult> {
    try {
      const detail = await this.fiscal.paymeDetail(payment.amountMinor);
      const receipt = await this.api.createReceipt(
        payment.amountMinor,
        { [this.config.env.PAYME_ACCOUNT_FIELD]: payment.orderRef },
        detail,
        'ZoʻrNavo Premium',
      );
      const paid = await this.api.payReceipt(receipt._id, token);
      return {
        status: paid.state === 4 ? 'succeeded' : 'pending',
        meta: { paymeReceiptId: receipt._id },
      };
    } catch (err) {
      if (err instanceof PaymeApiError)
        return { status: 'failed', failureCode: `payme_${err.code}`, failureMessage: err.message };
      return {
        status: 'failed',
        failureCode: 'payme_unreachable',
        failureMessage: (err as Error).message,
      };
    }
  }

  /**
   * Payme Merchant API'da merchant tomonidan qaytarish API'si yo'q: qaytarish merchant kabinetidan qilinadi va Payme
   * `CancelTransaction` (state 2 → -2) chaqiradi — shu yerda qayd etiladi. Subscribe API cheki bo'lsa `receipts.cancel`.
   */
  async refund(payment: Payment, amountMinor: bigint): Promise<RefundResult> {
    const receiptId = (payment.metadata as { paymeReceiptId?: string } | null)?.paymeReceiptId;
    if (!receiptId || amountMinor !== payment.amountMinor - payment.refundedMinor) {
      throw Errors.badRequest(
        BILLING_ERROR_CODES.refundUnsupported,
        'Payme: qaytarish merchant kabinetidan amalga oshiriladi (CancelTransaction callback bilan qayd etiladi)',
      );
    }
    const r = await this.api.cancelReceipt(receiptId);
    return { providerRefundId: `receipt:${receiptId}`, status: 'pending', raw: { state: r.state } };
  }
}

/** Click: `my.click.uz/services/pay?service_id&merchant_id&amount&transaction_param&return_url`, card token bilan rekurrent. */
@Injectable()
export class ClickAdapter implements PaymentProviderAdapter {
  readonly provider = 'click' as const;
  constructor(
    private readonly config: BillingConfig,
    private readonly api: ClickMerchantClient,
  ) {}

  isConfigured() {
    return this.config.isConfigured('click');
  }

  async createRedirect(ctx: RedirectContext) {
    const u = new URL(this.config.env.CLICK_CHECKOUT_URL);
    u.searchParams.set('service_id', this.config.env.CLICK_SERVICE_ID);
    u.searchParams.set('merchant_id', this.config.env.CLICK_MERCHANT_ID);
    if (this.config.env.CLICK_MERCHANT_USER_ID)
      u.searchParams.set('merchant_user_id', this.config.env.CLICK_MERCHANT_USER_ID);
    u.searchParams.set('amount', tiyinToSum(ctx.payment.amountMinor));
    u.searchParams.set('transaction_param', ctx.payment.orderRef);
    u.searchParams.set('return_url', ctx.returnUrl);
    return u.toString();
  }

  async chargeSaved(payment: Payment, token: string): Promise<ChargeResult> {
    try {
      const r = await this.api.payWithToken(token, payment.amountMinor, payment.orderRef);
      if (r.error_code === 0 && r.payment_id) {
        // payment_status: 2 — muvaffaqiyatli, 1 — jarayonda.
        return {
          status:
            r.payment_status === 2 || r.payment_status === undefined ? 'succeeded' : 'pending',
          providerTransactionId: String(r.payment_id),
        };
      }
      return {
        status: 'failed',
        failureCode: `click_${r.error_code}`,
        failureMessage: r.error_note,
      };
    } catch (err) {
      return {
        status: 'failed',
        failureCode: 'click_unreachable',
        failureMessage: (err as Error).message,
      };
    }
  }

  async refund(payment: Payment, amountMinor: bigint): Promise<RefundResult> {
    if (!payment.providerTransactionId)
      throw Errors.badRequest(
        BILLING_ERROR_CODES.paymentNotRefundable,
        "Click to'lov ID topilmadi",
      );
    const full =
      amountMinor === payment.amountMinor - payment.refundedMinor && payment.refundedMinor === 0n;
    const r = full
      ? await this.api.reversePayment(payment.providerTransactionId)
      : await this.api.partialReversePayment(payment.providerTransactionId, amountMinor);
    if (r.error_code !== 0)
      throw Errors.badRequest(BILLING_ERROR_CODES.paymentNotRefundable, `Click: ${r.error_note}`, {
        providerCode: r.error_code,
      });
    return {
      providerRefundId: `click:${payment.providerTransactionId}:${full ? 'full' : amountMinor.toString()}`,
      status: 'succeeded',
      raw: r,
    };
  }
}

/** Uzum Bank: `uzumbank.uz/open-service?serviceId&orderId&amount` (ilova/sahifa). Rekurrent yo'q — qo'lda uzaytirish. */
@Injectable()
export class UzumAdapter implements PaymentProviderAdapter {
  readonly provider = 'uzum' as const;
  constructor(private readonly config: BillingConfig) {}

  isConfigured() {
    return this.config.isConfigured('uzum');
  }

  async createRedirect(ctx: RedirectContext) {
    const u = new URL(this.config.env.UZUM_CHECKOUT_URL);
    u.searchParams.set('serviceId', this.config.env.UZUM_SERVICE_ID);
    u.searchParams.set('orderId', ctx.payment.orderRef);
    u.searchParams.set('amount', ctx.payment.amountMinor.toString());
    u.searchParams.set('redirectUrl', ctx.returnUrl);
    return u.toString();
  }
}

/** Xalqaro kartalar (Visa/Mastercard) — Octo. */
@Injectable()
export class OctoAdapter implements PaymentProviderAdapter {
  readonly provider = 'card' as const;
  private readonly logger = new Logger(OctoAdapter.name);
  constructor(
    private readonly config: BillingConfig,
    private readonly api: OctoClient,
    private readonly fiscal: FiscalService,
  ) {}

  isConfigured() {
    return this.config.isConfigured('card');
  }

  async createRedirect(ctx: RedirectContext) {
    const sum = Number(tiyinToSum(ctx.payment.amountMinor));
    const items = await this.fiscal.items(ctx.payment.amountMinor, ctx.locale, ctx.payment.purpose);
    const tashkent = new Date(Date.now() + 5 * 3_600_000)
      .toISOString()
      .replace('T', ' ')
      .slice(0, 19);
    const meta = readPaymentMeta(ctx.payment.metadata);
    const ttlMin = meta?.expiresAt
      ? Math.max(15, Math.min(1440, Math.floor((Date.parse(meta.expiresAt) - Date.now()) / 60_000)))
      : 60;
    const res = await this.api.preparePayment({
      shop_transaction_id: ctx.payment.orderRef,
      auto_capture: true,
      init_time: tashkent,
      user_data: { user_id: ctx.userId },
      total_sum: sum,
      currency: ctx.payment.currency,
      description: ctx.description.slice(0, 255),
      basket: [
        {
          position_desc: items?.[0]?.title ?? ctx.description,
          count: 1,
          price: sum,
          ...(items
            ? {
                spic: items[0].ikpuCode,
                package_code: items[0].packageCode,
                vat_percent: items[0].vatPercent,
              }
            : {}),
        },
      ],
      payment_methods: [{ method: 'bank_card' }, { method: 'uzcard' }, { method: 'humo' }],
      return_url: ctx.returnUrl,
      notify_url: `${process.env.API_PUBLIC_URL ?? 'http://localhost:4000'}/billing/webhooks/octo`,
      language: langOf(ctx.locale),
      ttl: ttlMin,
    });
    const url = res.data?.octo_pay_url ?? res.octo_pay_url;
    if (res.error !== 0 || !url) {
      this.logger.warn({ error: res.error, msg: res.errMessage }, 'Octo prepare_payment xatosi');
      throw Errors.serviceUnavailable(
        'PROVIDER_UNAVAILABLE',
        "To'lov tizimi vaqtincha ishlamayapti",
      );
    }
    return url;
  }

  /**
   * Rekurrent: `prepare_payment` (auto_capture) → `pay/{uuid}` saqlangan `card_token` bilan. Yakuniy holat
   * `notify_url` callback'i (server-server tasdiqlanadi) orqali `markSucceeded` ga yetadi — shu sababli `pending`.
   */
  async chargeSaved(payment: Payment, token: string): Promise<ChargeResult> {
    try {
      const sum = Number(tiyinToSum(payment.amountMinor));
      const items = await this.fiscal.items(payment.amountMinor, 'uz-Latn');
      const tashkent = new Date(Date.now() + 5 * 3_600_000)
        .toISOString()
        .replace('T', ' ')
        .slice(0, 19);
      const prep = await this.api.preparePayment({
        shop_transaction_id: payment.orderRef,
        auto_capture: true,
        init_time: tashkent,
        user_data: { user_id: payment.userId },
        total_sum: sum,
        currency: payment.currency,
        description: 'ZoʻrNavo Premium',
        basket: [
          {
            position_desc: items?.[0]?.title ?? 'ZoʻrNavo Premium',
            count: 1,
            price: sum,
            ...(items
              ? {
                  spic: items[0].ikpuCode,
                  package_code: items[0].packageCode,
                  vat_percent: items[0].vatPercent,
                }
              : {}),
          },
        ],
        payment_methods: [{ method: 'bank_card' }, { method: 'uzcard' }, { method: 'humo' }],
        return_url: this.config.env.BILLING_WEB_RETURN_URL,
        notify_url: `${process.env.API_PUBLIC_URL ?? 'http://localhost:4000'}/billing/webhooks/octo`,
        language: 'uz',
        ttl: 15,
      });
      const uuid = prep.data?.octo_payment_UUID ?? prep.octo_payment_UUID;
      if (prep.error !== 0 || !uuid)
        return {
          status: 'failed',
          failureCode: `octo_${prep.error}`,
          failureMessage: prep.errMessage,
        };
      const paid = await this.api.payWithToken(uuid, token);
      if (paid.error !== 0)
        return {
          status: 'failed',
          failureCode: `octo_${paid.error}`,
          failureMessage: paid.errMessage,
          meta: { octoPaymentUuid: uuid },
        };
      // Muvaffaqiyat faqat callback + server-server tekshiruvdan keyin qayd etiladi (callback'siz ishonmaymiz).
      return { status: 'pending', meta: { octoPaymentUuid: uuid } };
    } catch (err) {
      return {
        status: 'failed',
        failureCode: 'octo_unreachable',
        failureMessage: (err as Error).message,
      };
    }
  }

  async refund(payment: Payment, amountMinor: bigint): Promise<RefundResult> {
    if (!payment.providerTransactionId)
      throw Errors.badRequest(BILLING_ERROR_CODES.paymentNotRefundable, "Octo to'lov ID topilmadi");
    const refundRef = `${payment.orderRef}-r${Date.now().toString(36)}`;
    const r = await this.api.refund(
      payment.providerTransactionId,
      refundRef,
      Number(tiyinToSum(amountMinor)),
    );
    if (r.error !== 0)
      throw Errors.badRequest(
        BILLING_ERROR_CODES.paymentNotRefundable,
        `Octo: ${r.errMessage ?? r.error}`,
      );
    return { providerRefundId: `octo:${refundRef}`, status: 'succeeded', raw: r };
  }
}
