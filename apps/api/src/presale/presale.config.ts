import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { assertNoLocalUrls } from '../config/public-url';

const str = z.string().optional().default('');
const bool = (def: boolean) =>
  z
    .string()
    .optional()
    .transform((v) =>
      v === undefined || v === '' ? def : ['1', 'true', 'yes', 'on'].includes(v.toLowerCase()),
    );

/** Ko'p qatorli PEM/JSON kalitlar env'da base64 yoki `\n` bilan berilishi mumkin. */
export function decodeSecret(v: string): string {
  if (!v) return '';
  const t = v.trim();
  if (t.startsWith('-----BEGIN') || t.startsWith('{')) return t.replace(/\\n/g, '\n');
  try {
    const d = Buffer.from(t, 'base64').toString('utf8');
    if (d.startsWith('-----BEGIN') || d.startsWith('{')) return d;
  } catch {
    /* base64 emas */
  }
  return t.replace(/\\n/g, '\n');
}

/**
 * Presale muhit o'zgaruvchilari (maxfiy kalitlar faqat env'da — `.env.example`, `infra/prod/.env.prod.example`).
 * Do'kon kalitlari berilmasa tegishli kanal "sozlanmagan" (`PRESALE_STORE_NOT_CONFIGURED`).
 */
export const presaleEnvSchema = z.object({
  APP_ENV: z.string().optional(),
  PRESALE_WEB_RETURN_URL: z.string().url().default('http://localhost:3000/presale/return'),
  PRESALE_MOBILE_RETURN_URL: z.string().default('zornavo://presale/return'),
  /** HMAC kaliti: kalit tokenlari (oqim himoyasi). Bo'lmasa CDN_SIGNING_SECRET'dan hosil qilinadi. */
  STREAM_KEY_TOKEN_SECRET: str,

  // ----- Apple App Store (StoreKit 2 / App Store Server API) -----
  APPLE_IAP_BUNDLE_ID: str,
  /** App Store Connect → Users and Access → Integrations → In-App Purchase kaliti. */
  APPLE_IAP_ISSUER_ID: str,
  APPLE_IAP_KEY_ID: str,
  /** .p8 (PEM) — base64 yoki `\n` bilan. */
  APPLE_IAP_PRIVATE_KEY: str,
  /** Apple Root CA - G3 (PEM yoki base64 DER): https://www.apple.com/certificateauthority/AppleRootCA-G3.cer */
  APPLE_IAP_ROOT_CA: str,
  /** Sandbox tranzaksiyalarini qabul qilish (App Review va TestFlight sandbox'da ishlaydi). Sandbox xaridlar tushum hisoblanmaydi. */
  APPLE_IAP_ALLOW_SANDBOX: bool(true),
  APPLE_IAP_API_URL: z.string().url().default('https://api.storekit.itunes.apple.com'),
  APPLE_IAP_SANDBOX_API_URL: z
    .string()
    .url()
    .default('https://api.storekit-sandbox.itunes.apple.com'),

  // ----- Google Play Developer API -----
  GOOGLE_PLAY_PACKAGE_NAME: str,
  /** Service account JSON (androidpublisher huquqi bilan) — base64 yoki xom JSON. */
  GOOGLE_PLAY_SERVICE_ACCOUNT_JSON: str,
  GOOGLE_PLAY_API_URL: z.string().url().default('https://androidpublisher.googleapis.com'),
  GOOGLE_PLAY_TOKEN_URL: z.string().url().default('https://oauth2.googleapis.com/token'),
  // ----- Google Play RTDN (Pub/Sub push) va voidedpurchases -----
  /**
   * Pub/Sub push obunasining "authentication" auditoriyasi (odatda endpoint URL'i:
   * https://api.zornavo.com/presales/store/google/rtdn). Bo'sh bo'lsa RTDN endpoint'i yopiq (503).
   */
  GOOGLE_PLAY_RTDN_AUDIENCE: str,
  /** Push so'rovini imzolaydigan service account email'i (obuna sozlamasidagi "Service account"). */
  GOOGLE_PLAY_RTDN_PUSH_SERVICE_ACCOUNT: str,
  /** Google OIDC ochiq kalitlari (JWKS). Testda almashtiriladi. */
  GOOGLE_OIDC_JWKS_URL: z.string().url().default('https://www.googleapis.com/oauth2/v3/certs'),
  /** voidedpurchases so'rovi qancha orqaga qaraydi (soat; Google maksimal 30 kun). Worker har soat so'raydi. */
  GOOGLE_PLAY_VOIDED_LOOKBACK_HOURS: z.coerce.number().int().min(1).max(720).default(72),
  PRESALE_STORE_HTTP_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),
});
export type PresaleEnv = z.infer<typeof presaleEnvSchema>;

@Injectable()
export class PresaleConfig {
  readonly env: PresaleEnv = presaleEnvSchema.parse(process.env);

  constructor() {
    assertNoLocalUrls({ NODE_ENV: process.env.NODE_ENV, ...this.env }, ['PRESALE_WEB_RETURN_URL']);
  }

  returnUrl(target: 'web' | 'mobile', purchaseId: string, paymentId: string): string {
    const base =
      target === 'mobile' ? this.env.PRESALE_MOBILE_RETURN_URL : this.env.PRESALE_WEB_RETURN_URL;
    return `${base}${base.includes('?') ? '&' : '?'}purchaseId=${encodeURIComponent(purchaseId)}&paymentId=${encodeURIComponent(paymentId)}`;
  }

  get appleConfigured(): boolean {
    return Boolean(this.env.APPLE_IAP_BUNDLE_ID && this.env.APPLE_IAP_ROOT_CA);
  }
  get appleApiConfigured(): boolean {
    return Boolean(
      this.appleConfigured &&
      this.env.APPLE_IAP_ISSUER_ID &&
      this.env.APPLE_IAP_KEY_ID &&
      this.env.APPLE_IAP_PRIVATE_KEY,
    );
  }
  get googleConfigured(): boolean {
    return Boolean(this.env.GOOGLE_PLAY_PACKAGE_NAME && this.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON);
  }
  /** RTDN push'ini qabul qilish uchun: paket nomi + push auditoriyasi + service account (JWT tekshiruvi majburiy). */
  get googleRtdnConfigured(): boolean {
    return Boolean(
      this.env.GOOGLE_PLAY_PACKAGE_NAME &&
      this.env.GOOGLE_PLAY_RTDN_AUDIENCE &&
      this.env.GOOGLE_PLAY_RTDN_PUSH_SERVICE_ACCOUNT,
    );
  }
}
