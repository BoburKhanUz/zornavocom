import { Injectable, Logger } from '@nestjs/common';
import { createPrivateKey, createSign, verify as cryptoVerify, X509Certificate } from 'node:crypto';
import { BillingHttp } from '../../billing/core/http-client';
import { decodeSecret, PresaleConfig } from '../presale.config';

/** StoreKit 2 `JWSTransactionDecodedPayload` (kerakli maydonlar). */
export interface AppleTransaction {
  transactionId: string;
  originalTransactionId?: string;
  bundleId: string;
  productId: string;
  purchaseDate?: number;
  type?: string;
  appAccountToken?: string;
  environment?: 'Sandbox' | 'Production' | string;
  revocationDate?: number;
  /** 0 — boshqa sabab, 1 — ilovadagi muammo (Apple qaytargan). */
  revocationReason?: number;
  price?: number;
  currency?: string;
}

/** ASSN V2 `responseBodyV2DecodedPayload` (kerakli maydonlar). */
interface AppleNotificationPayload {
  notificationType?: string;
  subtype?: string;
  notificationUUID?: string;
  signedDate?: number;
  data?: { bundleId?: string; environment?: string; signedTransactionInfo?: string };
}

export interface AppleNotification {
  /** REFUND, REVOKE, REFUND_REVERSED, CONSUMPTION_REQUEST, TEST, ... */
  notificationType: string;
  subtype: string | null;
  notificationUUID: string;
  environment: string | null;
  signedDate: number | null;
  transaction: AppleTransaction | null;
}

export class AppleVerificationError extends Error {
  constructor(readonly reason: string) {
    super(`App Store tranzaksiyasi tasdiqlanmadi: ${reason}`);
  }
}

/** Apple sertifikat OID'lari (DER kodlangan): leaf 1.2.840.113635.100.6.11.1, oraliq 1.2.840.113635.100.6.2.1. */
export const APPLE_LEAF_OID_DER = Buffer.from('060a2a864886f76364060b01', 'hex');
export const APPLE_INTERMEDIATE_OID_DER = Buffer.from('060a2a864886f76364060201', 'hex');

const b64url = (s: string) => Buffer.from(s, 'base64url');
const b64urlJson = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');

/**
 * App Store xaridini server tomonda tekshirish:
 * 1) StoreKit 2 `jwsRepresentation` (JWS, ES256): `x5c` zanjiri → sozlangan Apple Root CA G3 (barmoq izi bo'yicha),
 *    sertifikat muddatlari, Apple OID'lari, ES256 imzo — hammasi lokal (tarmoqsiz).
 * 2) App Store Server API kalitlari berilgan bo'lsa — `GET /inApps/v1/transactions/{id}` (JWT, ES256) bilan qayta
 *    tasdiq (qaytarilgan/bekor qilingan tranzaksiyani ham ushlaydi).
 * Kalitlar faqat env'da (`APPLE_IAP_*`). Testlarda o'z root CA bilan zanjir yaratiladi (apple-app-store.client.spec.ts).
 */
@Injectable()
export class AppleAppStoreClient {
  private readonly logger = new Logger(AppleAppStoreClient.name);

  constructor(private readonly config: PresaleConfig) {}

  private rootCert(): X509Certificate {
    const raw = decodeSecret(this.config.env.APPLE_IAP_ROOT_CA);
    if (!raw) throw new AppleVerificationError('root_ca_missing');
    return raw.startsWith('-----BEGIN')
      ? new X509Certificate(raw)
      : new X509Certificate(Buffer.from(this.config.env.APPLE_IAP_ROOT_CA.trim(), 'base64'));
  }

  /**
   * Apple imzolagan istalgan JWS (tranzaksiya yoki App Store Server Notification V2): `x5c` zanjiri → sozlangan
   * Apple Root CA G3, muddatlar, Apple OID'lari, ES256 imzo. Payload'ni (tekshirilmagan maydonlar bilan) qaytaradi.
   */
  verifyJws<T>(jws: string, now = new Date()): T {
    const parts = jws.split('.');
    if (parts.length !== 3) throw new AppleVerificationError('malformed');
    let header: { alg?: string; x5c?: string[] };
    try {
      header = JSON.parse(b64url(parts[0]).toString('utf8')) as typeof header;
    } catch {
      throw new AppleVerificationError('malformed_header');
    }
    if (header.alg !== 'ES256' || !Array.isArray(header.x5c) || header.x5c.length < 2)
      throw new AppleVerificationError('bad_header');
    let chain: X509Certificate[];
    try {
      chain = header.x5c.map((c) => new X509Certificate(Buffer.from(c, 'base64')));
    } catch {
      throw new AppleVerificationError('bad_certificate');
    }
    // Apple: x5c = [leaf, oraliq, root]. Root — aynan sozlangan Apple Root CA G3 (barmoq izi), har bir bo'g'in imzosi.
    const root = this.rootCert();
    if (chain.length !== 3) throw new AppleVerificationError('bad_chain_length');
    const [leaf, intermediate, top] = chain;
    if (top.fingerprint256 !== root.fingerprint256)
      throw new AppleVerificationError('untrusted_root');
    for (let i = 0; i < chain.length - 1; i++) {
      if (!chain[i].checkIssued(chain[i + 1]) || !chain[i].verify(chain[i + 1].publicKey))
        throw new AppleVerificationError('chain_broken');
    }
    for (const c of chain) {
      if (new Date(c.validFrom) > now || new Date(c.validTo) < now)
        throw new AppleVerificationError('certificate_expired');
    }
    if (
      !leaf.raw.includes(APPLE_LEAF_OID_DER) ||
      !intermediate.raw.includes(APPLE_INTERMEDIATE_OID_DER)
    )
      throw new AppleVerificationError('missing_apple_oid');
    const ok = cryptoVerify(
      'sha256',
      Buffer.from(`${parts[0]}.${parts[1]}`),
      { key: leaf.publicKey, dsaEncoding: 'ieee-p1363' },
      b64url(parts[2]),
    );
    if (!ok) throw new AppleVerificationError('bad_signature');
    try {
      return JSON.parse(b64url(parts[1]).toString('utf8')) as T;
    } catch {
      throw new AppleVerificationError('malformed_payload');
    }
  }

  /**
   * Tranzaksiya JWS'ini tekshirib, payload'ni qaytaradi. Xato bo'lsa AppleVerificationError.
   * `allowRevoked` — qaytarish bildirishnomasi uchun (unda `revocationDate` bo'lishi kutiladi).
   */
  verifySignedTransaction(
    jws: string,
    now = new Date(),
    opts: { allowRevoked?: boolean } = {},
  ): AppleTransaction {
    const payload = this.verifyJws<AppleTransaction>(jws, now);
    if (!payload.transactionId || !payload.productId)
      throw new AppleVerificationError('incomplete_payload');
    if (payload.bundleId !== this.config.env.APPLE_IAP_BUNDLE_ID)
      throw new AppleVerificationError('bundle_mismatch');
    if (payload.environment === 'Sandbox' && !this.config.env.APPLE_IAP_ALLOW_SANDBOX)
      throw new AppleVerificationError('sandbox_not_allowed');
    if (payload.revocationDate && !opts.allowRevoked) throw new AppleVerificationError('revoked');
    return payload;
  }

  /**
   * App Store Server Notifications V2 (`{ signedPayload }`): butun bildirishnoma JWS — zanjir va imzo tekshiriladi,
   * `data.bundleId`, muhit (sandbox ruxsati) va ichki `signedTransactionInfo` (u ham alohida JWS) tekshiriladi.
   */
  verifyNotification(signedPayload: string, now = new Date()): AppleNotification {
    const n = this.verifyJws<AppleNotificationPayload>(signedPayload, now);
    if (!n.notificationType || !n.notificationUUID)
      throw new AppleVerificationError('incomplete_notification');
    const data = n.data ?? {};
    if (data.bundleId !== this.config.env.APPLE_IAP_BUNDLE_ID)
      throw new AppleVerificationError('bundle_mismatch');
    if (data.environment === 'Sandbox' && !this.config.env.APPLE_IAP_ALLOW_SANDBOX)
      throw new AppleVerificationError('sandbox_not_allowed');
    const transaction = data.signedTransactionInfo
      ? this.verifySignedTransaction(data.signedTransactionInfo, now, { allowRevoked: true })
      : null;
    return {
      notificationType: n.notificationType,
      subtype: n.subtype ?? null,
      notificationUUID: n.notificationUUID,
      environment: data.environment ?? null,
      signedDate: n.signedDate ?? null,
      transaction,
    };
  }

  /** App Store Server API JWT (ES256, 5 daqiqa). */
  private apiToken(): string {
    const e = this.config.env;
    const key = createPrivateKey(decodeSecret(e.APPLE_IAP_PRIVATE_KEY));
    const iat = Math.floor(Date.now() / 1000);
    const head = b64urlJson({ alg: 'ES256', kid: e.APPLE_IAP_KEY_ID, typ: 'JWT' });
    const body = b64urlJson({
      iss: e.APPLE_IAP_ISSUER_ID,
      iat,
      exp: iat + 300,
      aud: 'appstoreconnect-v1',
      bid: e.APPLE_IAP_BUNDLE_ID,
    });
    const sig = createSign('sha256')
      .update(`${head}.${body}`)
      .sign({ key, dsaEncoding: 'ieee-p1363' })
      .toString('base64url');
    return `${head}.${body}.${sig}`;
  }

  /**
   * To'liq tekshiruv: lokal JWS + (kalitlar bo'lsa) server API orqali joriy holat. Server javobi ham JWS —
   * xuddi shu zanjir tekshiruvidan o'tadi.
   */
  async verify(jws: string): Promise<AppleTransaction> {
    const local = this.verifySignedTransaction(jws);
    if (!this.config.appleApiConfigured) return local;
    const base =
      local.environment === 'Sandbox'
        ? this.config.env.APPLE_IAP_SANDBOX_API_URL
        : this.config.env.APPLE_IAP_API_URL;
    const res = await BillingHttp.json<{ signedTransactionInfo?: string }>(
      `${base.replace(/\/$/, '')}/inApps/v1/transactions/${encodeURIComponent(local.transactionId)}`,
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${this.apiToken()}` },
        timeoutMs: this.config.env.PRESALE_STORE_HTTP_TIMEOUT_MS,
      },
    ).catch((err: Error) => {
      this.logger.warn({ err: err.message }, 'App Store Server API javob bermadi');
      throw new AppleVerificationError('server_api_unavailable');
    });
    if (!res.signedTransactionInfo) throw new AppleVerificationError('server_api_empty');
    const remote = this.verifySignedTransaction(res.signedTransactionInfo);
    if (remote.transactionId !== local.transactionId || remote.productId !== local.productId)
      throw new AppleVerificationError('server_mismatch');
    return remote;
  }
}
