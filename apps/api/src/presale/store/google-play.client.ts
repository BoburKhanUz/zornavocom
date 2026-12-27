import { Injectable, Logger } from '@nestjs/common';
import { createHash, createPrivateKey, createSign } from 'node:crypto';
import { BillingHttp, ProviderHttpError } from '../../billing/core/http-client';
import { decodeSecret, PresaleConfig } from '../presale.config';

/** `purchases.products.get` javobi (kerakli maydonlar). */
export interface GoogleProductPurchase {
  orderId?: string;
  /** 0 — sotib olingan, 1 — bekor, 2 — kutilmoqda. */
  purchaseState?: number;
  /** 0 — tasdiqlanmagan, 1 — tasdiqlangan. */
  acknowledgementState?: number;
  consumptionState?: number;
  purchaseTimeMillis?: string;
  /** 0 — test (litsenziyali tester), 1 — promo, 2 — mukofot. Yo'q bo'lsa — haqiqiy xarid. */
  purchaseType?: number;
  obfuscatedExternalAccountId?: string;
  regionCode?: string;
}

/** `voidedpurchases.list` elementi. */
export interface GoogleVoidedPurchase {
  purchaseToken?: string;
  orderId?: string;
  voidedTimeMillis?: string;
  /** 0 — foydalanuvchi, 1 — dasturchi, 2 — Google. */
  voidedSource?: number;
  /** 0 other, 1 remorse, 2 not_received, 3 defective, 4 accidental_purchase, 5 fraud, 6 friendly_fraud, 7 chargeback. */
  voidedReason?: number;
  /** 1 — to'liq qaytarish, 2 — qisman (miqdor bo'yicha). */
  refundType?: number;
}

export class GoogleVerificationError extends Error {
  constructor(readonly reason: string) {
    super(`Google Play xaridi tasdiqlanmadi: ${reason}`);
  }
}

/** Klient `obfuscatedAccountIdAndroid` sifatida shu qiymatni beradi: sha256(userId) hex (64 belgi). */
export const googleObfuscatedAccountId = (userId: string) =>
  createHash('sha256').update(`zornavo:${userId}`).digest('hex');

interface ServiceAccount {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

/**
 * Google Play Developer API: service account (JWT RS256) → OAuth token → `purchases.products.get` →
 * holat, hisob (obfuscatedExternalAccountId = foydalanuvchi), keyin `:acknowledge` (3 kun ichida tasdiqlanmasa Google
 * pulni qaytaradi). Mahsulotlar consumable — klient server tasdiqlagach `consume` qiladi (bir pog'ona qayta sotiladi).
 */
@Injectable()
export class GooglePlayClient {
  private readonly logger = new Logger(GooglePlayClient.name);
  private token: { value: string; exp: number } | null = null;

  constructor(private readonly config: PresaleConfig) {}

  private account(): ServiceAccount {
    try {
      const sa = JSON.parse(
        decodeSecret(this.config.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON),
      ) as ServiceAccount;
      if (!sa.client_email || !sa.private_key) throw new Error('fields');
      return sa;
    } catch {
      throw new GoogleVerificationError('service_account_invalid');
    }
  }

  private async accessToken(): Promise<string> {
    if (this.token && this.token.exp > Date.now() + 60_000) return this.token.value;
    const sa = this.account();
    const iat = Math.floor(Date.now() / 1000);
    const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
    const aud = this.config.env.GOOGLE_PLAY_TOKEN_URL;
    const unsigned = `${enc({ alg: 'RS256', typ: 'JWT' })}.${enc({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/androidpublisher', aud, iat, exp: iat + 3600 })}`;
    const sig = createSign('RSA-SHA256')
      .update(unsigned)
      .sign(createPrivateKey(sa.private_key))
      .toString('base64url');
    const res = await BillingHttp.json<{ access_token?: string; expires_in?: number }>(aud, {
      body: {
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: `${unsigned}.${sig}`,
      },
      timeoutMs: this.config.env.PRESALE_STORE_HTTP_TIMEOUT_MS,
    }).catch((err: Error) => {
      this.logger.warn({ err: err.message }, 'Google OAuth token olinmadi');
      throw new GoogleVerificationError('oauth_failed');
    });
    if (!res.access_token) throw new GoogleVerificationError('oauth_failed');
    this.token = { value: res.access_token, exp: Date.now() + (res.expires_in ?? 3600) * 1000 };
    return res.access_token;
  }

  private url(productId: string, token: string, suffix = ''): string {
    const e = this.config.env;
    return `${e.GOOGLE_PLAY_API_URL.replace(/\/$/, '')}/androidpublisher/v3/applications/${encodeURIComponent(e.GOOGLE_PLAY_PACKAGE_NAME)}/purchases/products/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(token)}${suffix}`;
  }

  /** Xaridni tekshiradi va (kerak bo'lsa) tasdiqlaydi. `userId` — xaridga bog'langan hisob. */
  async verifyAndAcknowledge(
    productId: string,
    purchaseToken: string,
    userId: string,
  ): Promise<GoogleProductPurchase & { orderId: string }> {
    const auth = { Authorization: `Bearer ${await this.accessToken()}` };
    const timeoutMs = this.config.env.PRESALE_STORE_HTTP_TIMEOUT_MS;
    let p: GoogleProductPurchase;
    try {
      p = await BillingHttp.json<GoogleProductPurchase>(this.url(productId, purchaseToken), {
        method: 'GET',
        headers: auth,
        timeoutMs,
      });
    } catch (err) {
      if (
        err instanceof ProviderHttpError &&
        (err.status === 400 || err.status === 404 || err.status === 410)
      )
        throw new GoogleVerificationError('purchase_not_found');
      throw new GoogleVerificationError('api_unavailable');
    }
    if (p.purchaseState !== 0)
      throw new GoogleVerificationError(p.purchaseState === 2 ? 'pending' : 'not_purchased');
    if (!p.orderId) throw new GoogleVerificationError('no_order_id');
    if (p.obfuscatedExternalAccountId !== googleObfuscatedAccountId(userId))
      throw new GoogleVerificationError('account_mismatch');
    if (p.acknowledgementState !== 1) {
      await BillingHttp.json(this.url(productId, purchaseToken, ':acknowledge'), {
        method: 'POST',
        headers: auth,
        body: {},
        timeoutMs,
      }).catch((err: Error) => {
        // Tasdiqlash keyinroq ham mumkin (3 kun) — xaridni rad etmaymiz, faqat ogohlantiramiz.
        this.logger.warn(
          { err: err.message },
          'Google Play acknowledge muvaffaqiyatsiz — qayta urinish kerak',
        );
      });
    }
    return p as GoogleProductPurchase & { orderId: string };
  }

  /**
   * `purchases.voidedpurchases.list` — qaytarilgan/bekor qilingan/chargeback xaridlar (`type=0` — faqat bir martalik
   * mahsulotlar). Sahifalab hammasini qaytaradi (`maxPages` himoya chegarasi).
   */
  async listVoided(
    startTimeMs: number,
    endTimeMs: number,
    maxPages = 20,
  ): Promise<GoogleVoidedPurchase[]> {
    const e = this.config.env;
    const auth = { Authorization: `Bearer ${await this.accessToken()}` };
    const out: GoogleVoidedPurchase[] = [];
    let token: string | undefined;
    for (let page = 0; page < maxPages; page++) {
      const q = new URLSearchParams({
        startTime: String(startTimeMs),
        endTime: String(endTimeMs),
        type: '0',
        maxResults: '1000',
      });
      if (token) q.set('token', token);
      const url = `${e.GOOGLE_PLAY_API_URL.replace(/\/$/, '')}/androidpublisher/v3/applications/${encodeURIComponent(e.GOOGLE_PLAY_PACKAGE_NAME)}/purchases/voidedpurchases?${q.toString()}`;
      const res = await BillingHttp.json<{
        voidedPurchases?: GoogleVoidedPurchase[];
        tokenPagination?: { nextPageToken?: string };
      }>(url, {
        method: 'GET',
        headers: auth,
        timeoutMs: e.PRESALE_STORE_HTTP_TIMEOUT_MS,
      });
      out.push(...(res.voidedPurchases ?? []));
      token = res.tokenPagination?.nextPageToken;
      if (!token) break;
    }
    return out;
  }
}
