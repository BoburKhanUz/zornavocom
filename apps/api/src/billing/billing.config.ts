import { Injectable, Logger, Optional } from '@nestjs/common';
import type { BlockList } from 'node:net';
import { z } from 'zod';
import { parseCidrs } from '../config/env.schema';
import { IntegrationConfigService } from '../integrations/integration-config.service';
import { assertNoLocalUrls } from '../config/public-url';

const csv = z
  .string()
  .optional()
  .default('')
  .transform((v) =>
    v
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );
const bool = (def: boolean) =>
  z
    .string()
    .optional()
    .transform((v) =>
      v === undefined || v === '' ? def : ['1', 'true', 'yes', 'on'].includes(v.toLowerCase()),
    );
const str = z.string().optional().default('');

/**
 * Billing muhit o'zgaruvchilari. Provayder kalitlari (Payme, Click, Uzum, Octo) — integratsiyalar seyfidan
 * (admin → Integratsiyalar: `payments.*`), seyfda bo'lmasa shu env qiymatlari (zaxira, `.env.example`).
 * Har bir provayder kalitlari berilgandagina "sozlangan" hisoblanadi; checkout'da ko'rinishi uchun
 * `billing_enabled_providers` sozlamasida ham bo'lishi kerak.
 */
export const billingEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_ENV: z.enum(['local', 'test', 'staging', 'production']).default('local'),
  /** Sandbox: Payme test kassasi/test kaliti, Octo `test: true`, Click/Uzum test servislari. */
  BILLING_SANDBOX: z.string().optional(),
  BILLING_WEB_RETURN_URL: z.string().url().default('http://localhost:3000/premium/return'),
  BILLING_MOBILE_RETURN_URL: z.string().default('zornavo://premium/return'),
  BILLING_INVITE_URL: z.string().url().default('http://localhost:3000/premium/invite'),
  BILLING_HTTP_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),
  /** API ichidagi rejalashtiruvchi (worker bo'lmasa): har N soniyada `billing.sweep` va boshqalar. */
  BILLING_SCHEDULER_ENABLED: bool(false),
  BILLING_SCHEDULER_INTERVAL_SEC: z.coerce.number().int().min(30).default(300),

  PAYME_MERCHANT_ID: str,
  /** Merchant API kaliti (production kassa). */
  PAYME_KEY: str,
  /** Sandbox (test.paycom.uz) kaliti — BILLING_SANDBOX=true bo'lsa shu ishlatiladi. */
  PAYME_TEST_KEY: str,
  PAYME_CHECKOUT_URL: str,
  /** Subscribe API (cards/receipts) manzili. */
  PAYME_API_URL: str,
  /** Merchant kabinetida sozlangan hisob maydoni nomi (`account.order_id`). */
  PAYME_ACCOUNT_FIELD: z
    .string()
    .regex(/^[a-z_]{2,32}$/)
    .default('order_id'),
  PAYME_IP_ALLOWLIST: csv,

  CLICK_SERVICE_ID: str,
  CLICK_MERCHANT_ID: str,
  CLICK_MERCHANT_USER_ID: str,
  CLICK_SECRET_KEY: str,
  CLICK_CHECKOUT_URL: z.string().url().default('https://my.click.uz/services/pay'),
  CLICK_API_URL: z.string().url().default('https://api.click.uz/v2/merchant'),
  CLICK_IP_ALLOWLIST: csv,
  /** Click card token (karta raqami API orqali tranzit o'tadi) — PCI talablari tufayli standart o'chiq. */
  CLICK_CARD_TOKENS_ENABLED: bool(false),

  UZUM_SERVICE_ID: str,
  UZUM_WEBHOOK_LOGIN: str,
  UZUM_WEBHOOK_PASSWORD: str,
  /** Ixtiyoriy: berilsa `X-Signature` (HMAC-SHA256(raw body), hex) ham majburiy tekshiriladi. */
  UZUM_WEBHOOK_HMAC_SECRET: str,
  UZUM_CHECKOUT_URL: z.string().url().default('https://www.uzumbank.uz/open-service'),
  UZUM_CONFIRM_TIMEOUT_MIN: z.coerce.number().int().min(1).max(1440).default(30),
  UZUM_IP_ALLOWLIST: csv,

  /** Octo (octo.uz) — xalqaro Visa/Mastercard va mahalliy kartalar, O'zbekiston merchantlari uchun. */
  OCTO_SHOP_ID: str,
  OCTO_SECRET: str,
  /** Callback imzosi uchun kalit (Octo kabinetidagi "unique key"). */
  OCTO_UNIQUE_KEY: str,
  OCTO_API_URL: z.string().url().default('https://secure.octo.uz'),
  OCTO_IP_ALLOWLIST: csv,
});
export type BillingEnv = z.infer<typeof billingEnvSchema>;

export type WebhookProvider = 'payme' | 'click' | 'uzum' | 'card';

const PAYME_SANDBOX_CHECKOUT = 'https://checkout.test.paycom.uz';
const PAYME_PROD_CHECKOUT = 'https://checkout.paycom.uz';

/** Tiplangan billing konfiguratsiyasi. Productionda noto'g'ri sozlama bilan ishga tushmaydi. */
@Injectable()
export class BillingConfig {
  private readonly logger = new Logger(BillingConfig.name);
  private readonly baseEnv: BillingEnv;
  readonly sandbox: boolean;
  private readonly allowlists = new Map<WebhookProvider, BlockList | 'any'>();

  constructor(@Optional() private readonly integrations?: IntegrationConfigService) {
    this.baseEnv = billingEnvSchema.parse(process.env);
    assertNoLocalUrls(this.baseEnv, ['BILLING_WEB_RETURN_URL', 'BILLING_INVITE_URL']);
    const prod = this.env.NODE_ENV === 'production' && this.env.APP_ENV === 'production';
    this.sandbox =
      this.env.BILLING_SANDBOX === undefined || this.env.BILLING_SANDBOX === ''
        ? !prod
        : ['1', 'true', 'yes', 'on'].includes(this.env.BILLING_SANDBOX.toLowerCase());
    if (prod && this.sandbox)
      throw new Error('BILLING_SANDBOX=true production muhitida taqiqlangan');

    const lists: Record<WebhookProvider, string[]> = {
      payme: this.env.PAYME_IP_ALLOWLIST,
      click: this.env.CLICK_IP_ALLOWLIST,
      uzum: this.env.UZUM_IP_ALLOWLIST,
      card: this.env.OCTO_IP_ALLOWLIST,
    };
    for (const [p, list] of Object.entries(lists) as [WebhookProvider, string[]][]) {
      if (list.length === 1 && list[0] === '*') this.allowlists.set(p, 'any');
      else if (list.length) this.allowlists.set(p, parseCidrs(list));
      else if (this.env.NODE_ENV === 'production') {
        // Fail-closed: productionda allowlist berilmasa webhook'lar rad etiladi (aniq `*` bilan ochish mumkin).
        // Kalitlar keyinroq seyfga kiritilishi mumkin — shuning uchun sozlanmagan provayder uchun ham yopiq.
        if (this.isConfigured(p))
          this.logger.error(
            `${p.toUpperCase()}_IP_ALLOWLIST bo'sh — productionda ${p} webhook'lari rad etiladi`,
          );
      } else this.allowlists.set(p, 'any');
    }
  }

  /**
   * Amaldagi qiymatlar: provayder kalitlari seyfdan (`IntegrationConfigService.peek` — xotira keshi, fonda yangilanadi;
   * seyfda bo'lmasa env), qolganlari (URL, allowlist, timeout) env'dan.
   */
  get env(): BillingEnv {
    const i = this.integrations;
    if (!i) return this.baseEnv;
    const payme = i.peek('payments.payme');
    const click = i.peek('payments.click');
    const uzum = i.peek('payments.uzum');
    const card = i.peek('payments.card');
    const b = this.baseEnv;
    return {
      ...b,
      PAYME_MERCHANT_ID: payme.merchantId ?? b.PAYME_MERCHANT_ID,
      PAYME_KEY: payme.key ?? b.PAYME_KEY,
      PAYME_TEST_KEY: payme.testKey ?? b.PAYME_TEST_KEY,
      CLICK_SERVICE_ID: click.serviceId ?? b.CLICK_SERVICE_ID,
      CLICK_MERCHANT_ID: click.merchantId ?? b.CLICK_MERCHANT_ID,
      CLICK_MERCHANT_USER_ID: click.merchantUserId ?? b.CLICK_MERCHANT_USER_ID,
      CLICK_SECRET_KEY: click.secretKey ?? b.CLICK_SECRET_KEY,
      UZUM_SERVICE_ID: uzum.serviceId ?? b.UZUM_SERVICE_ID,
      UZUM_WEBHOOK_LOGIN: uzum.webhookLogin ?? b.UZUM_WEBHOOK_LOGIN,
      UZUM_WEBHOOK_PASSWORD: uzum.webhookPassword ?? b.UZUM_WEBHOOK_PASSWORD,
      UZUM_WEBHOOK_HMAC_SECRET: uzum.hmacSecret ?? b.UZUM_WEBHOOK_HMAC_SECRET,
      OCTO_SHOP_ID: card.shopId ?? b.OCTO_SHOP_ID,
      OCTO_SECRET: card.secret ?? b.OCTO_SECRET,
      OCTO_UNIQUE_KEY: card.uniqueKey ?? b.OCTO_UNIQUE_KEY,
      OCTO_API_URL: card.apiUrl ?? b.OCTO_API_URL,
    };
  }

  /** Provayder kalitlari berilganmi. */
  isConfigured(p: WebhookProvider): boolean {
    const e = this.env;
    switch (p) {
      case 'payme':
        return Boolean(e.PAYME_MERCHANT_ID && this.paymeKey);
      case 'click':
        return Boolean(e.CLICK_SERVICE_ID && e.CLICK_MERCHANT_ID && e.CLICK_SECRET_KEY);
      case 'uzum':
        return Boolean(e.UZUM_SERVICE_ID && e.UZUM_WEBHOOK_LOGIN && e.UZUM_WEBHOOK_PASSWORD);
      case 'card':
        return Boolean(e.OCTO_SHOP_ID && e.OCTO_SECRET);
    }
  }

  /** IP allowlist tekshiruvi (`null` IP — rad). */
  ipAllowed(p: WebhookProvider, ip: string | null): boolean {
    const list = this.allowlists.get(p);
    if (!list) return false;
    if (list === 'any') return true;
    if (!ip) return false;
    const v4 = ip.startsWith('::ffff:') ? ip.slice(7) : ip;
    return list.check(v4, v4.includes(':') ? 'ipv6' : 'ipv4');
  }

  get paymeKey(): string {
    return this.sandbox ? this.env.PAYME_TEST_KEY || this.env.PAYME_KEY : this.env.PAYME_KEY;
  }
  get paymeCheckoutUrl(): string {
    return (
      this.env.PAYME_CHECKOUT_URL || (this.sandbox ? PAYME_SANDBOX_CHECKOUT : PAYME_PROD_CHECKOUT)
    );
  }
  get paymeApiUrl(): string {
    return (
      this.env.PAYME_API_URL || `${this.sandbox ? PAYME_SANDBOX_CHECKOUT : PAYME_PROD_CHECKOUT}/api`
    );
  }

  returnUrl(target: 'web' | 'mobile', paymentId: string): string {
    const base =
      target === 'mobile' ? this.env.BILLING_MOBILE_RETURN_URL : this.env.BILLING_WEB_RETURN_URL;
    return `${base}${base.includes('?') ? '&' : '?'}paymentId=${encodeURIComponent(paymentId)}`;
  }
}
