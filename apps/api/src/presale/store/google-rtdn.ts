import { Injectable, Logger } from '@nestjs/common';
import {
  createPublicKey,
  verify as cryptoVerify,
  type JsonWebKey,
  type KeyObject,
} from 'node:crypto';
import { z } from 'zod';
import { BillingHttp } from '../../billing/core/http-client';
import { PresaleConfig } from '../presale.config';

export class GooglePushAuthError extends Error {
  constructor(readonly reason: string) {
    super(`Pub/Sub push so'rovi tasdiqlanmadi: ${reason}`);
  }
}

const GOOGLE_ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);
/** Soat farqi uchun zaxira (soniya). */
const SKEW_S = 300;
const JWKS_TTL_MS = 60 * 60_000;

interface PushClaims {
  iss?: string;
  aud?: string;
  email?: string;
  email_verified?: boolean;
  exp?: number;
  iat?: number;
}

/**
 * Pub/Sub "authenticated push" tekshiruvi: `Authorization: Bearer <Google OIDC ID token>` (RS256).
 * Imzo — Google JWKS (`GOOGLE_OIDC_JWKS_URL`, `kid` bo'yicha, 1 soat kesh; noma'lum `kid` kelsa bir marta yangilanadi),
 * `iss` (accounts.google.com), `aud` = `GOOGLE_PLAY_RTDN_AUDIENCE`, `email` = `GOOGLE_PLAY_RTDN_PUSH_SERVICE_ACCOUNT`
 * (`email_verified`), `exp`/`iat`. Tarmoq — faqat JWKS uchun (`BillingHttp.fetchImpl` testda almashtiriladi).
 */
@Injectable()
export class GooglePushAuthVerifier {
  private readonly logger = new Logger(GooglePushAuthVerifier.name);
  private keys: { at: number; byKid: Map<string, KeyObject> } | null = null;

  constructor(private readonly config: PresaleConfig) {}

  private async loadKeys(force: boolean): Promise<Map<string, KeyObject>> {
    if (!force && this.keys && Date.now() - this.keys.at < JWKS_TTL_MS) return this.keys.byKid;
    const res = await BillingHttp.json<{ keys?: (JsonWebKey & { kid?: string })[] }>(
      this.config.env.GOOGLE_OIDC_JWKS_URL,
      {
        method: 'GET',
        timeoutMs: this.config.env.PRESALE_STORE_HTTP_TIMEOUT_MS,
      },
    ).catch((err: Error) => {
      this.logger.warn({ err: err.message }, 'Google JWKS olinmadi');
      throw new GooglePushAuthError('jwks_unavailable');
    });
    const byKid = new Map<string, KeyObject>();
    for (const k of res.keys ?? []) {
      if (!k.kid || k.kty !== 'RSA') continue;
      try {
        byKid.set(k.kid, createPublicKey({ key: k, format: 'jwk' }));
      } catch {
        /* yaroqsiz kalit — o'tkazib yuboriladi */
      }
    }
    this.keys = { at: Date.now(), byKid };
    return byKid;
  }

  async verify(authorization: string | undefined, now = new Date()): Promise<PushClaims> {
    const m = /^Bearer\s+(\S+)$/i.exec(authorization ?? '');
    if (!m) throw new GooglePushAuthError('missing_token');
    const parts = m[1].split('.');
    if (parts.length !== 3) throw new GooglePushAuthError('malformed');
    let header: { alg?: string; kid?: string };
    let claims: PushClaims;
    try {
      header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as typeof header;
      claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as PushClaims;
    } catch {
      throw new GooglePushAuthError('malformed');
    }
    if (header.alg !== 'RS256' || !header.kid) throw new GooglePushAuthError('bad_header');
    let key = (await this.loadKeys(false)).get(header.kid);
    if (!key) key = (await this.loadKeys(true)).get(header.kid);
    if (!key) throw new GooglePushAuthError('unknown_kid');
    const ok = cryptoVerify(
      'RSA-SHA256',
      Buffer.from(`${parts[0]}.${parts[1]}`),
      key,
      Buffer.from(parts[2], 'base64url'),
    );
    if (!ok) throw new GooglePushAuthError('bad_signature');
    const nowS = Math.floor(now.getTime() / 1000);
    if (!claims.iss || !GOOGLE_ISSUERS.has(claims.iss)) throw new GooglePushAuthError('bad_issuer');
    if (claims.aud !== this.config.env.GOOGLE_PLAY_RTDN_AUDIENCE)
      throw new GooglePushAuthError('bad_audience');
    if (typeof claims.exp !== 'number' || claims.exp < nowS - SKEW_S)
      throw new GooglePushAuthError('expired');
    if (typeof claims.iat === 'number' && claims.iat > nowS + SKEW_S)
      throw new GooglePushAuthError('not_yet_valid');
    if (
      !claims.email ||
      claims.email.toLowerCase() !==
        this.config.env.GOOGLE_PLAY_RTDN_PUSH_SERVICE_ACCOUNT.toLowerCase() ||
      claims.email_verified !== true
    ) {
      throw new GooglePushAuthError('bad_service_account');
    }
    return claims;
  }
}

/** Pub/Sub push tanasi: `{ message: { data: base64(JSON), messageId, ... }, subscription }`. */
export const pubsubPushSchema = z.object({
  message: z
    .object({
      data: z.string().max(64_000),
      messageId: z.string().max(200).optional(),
      message_id: z.string().max(200).optional(),
    })
    .passthrough(),
  subscription: z.string().max(500).optional(),
});

/** Google Play RTDN `DeveloperNotification` (kerakli qismlar). */
const developerNotificationSchema = z
  .object({
    version: z.string().optional(),
    packageName: z.string(),
    eventTimeMillis: z.string().optional(),
    voidedPurchaseNotification: z
      .object({
        purchaseToken: z.string(),
        orderId: z.string(),
        productType: z.number().int().optional(),
        refundType: z.number().int().optional(),
      })
      .optional(),
    oneTimeProductNotification: z
      .object({
        notificationType: z.number().int(),
        purchaseToken: z.string(),
        sku: z.string().optional(),
      })
      .optional(),
    subscriptionNotification: z
      .object({ notificationType: z.number().int() })
      .passthrough()
      .optional(),
    testNotification: z.object({ version: z.string().optional() }).optional(),
  })
  .passthrough();
export type GoogleDeveloperNotification = z.infer<typeof developerNotificationSchema>;

/** `message.data` (base64 JSON) → DeveloperNotification. Yaroqsiz bo'lsa `null`. */
export function parseDeveloperNotification(
  body: unknown,
): { messageId: string | null; notification: GoogleDeveloperNotification } | null {
  const push = pubsubPushSchema.safeParse(body);
  if (!push.success) return null;
  let json: unknown;
  try {
    json = JSON.parse(Buffer.from(push.data.message.data, 'base64').toString('utf8'));
  } catch {
    return null;
  }
  const n = developerNotificationSchema.safeParse(json);
  if (!n.success) return null;
  return {
    messageId: push.data.message.messageId ?? push.data.message.message_id ?? null,
    notification: n.data,
  };
}
