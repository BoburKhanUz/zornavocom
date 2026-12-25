import { Injectable, Optional } from '@nestjs/common';
import { createPublicKey, createVerify, type JsonWebKey, type KeyObject } from 'node:crypto';
import { AppConfig } from '../../config/app-config.service';
import { IntegrationConfigService } from '../../integrations/integration-config.service';
import { Errors } from '../../common/errors/app-exception';
import { safeEqual, sha256Hex } from '../../common/security/crypto.util';

export interface AppleProfile {
  sub: string;
  email: string | null;
  emailVerified: boolean;
  /** Apple "Hide My Email" relay manzili. */
  isPrivateEmail: boolean;
}

interface AppleJwk extends JsonWebKey {
  kid: string;
  alg?: string;
}

export const APPLE_ISSUER = 'https://appleid.apple.com';
export const APPLE_JWKS_URL = 'https://appleid.apple.com/auth/keys';
/** JWKS keshi: kalitlar kamdan-kam almashadi; noma'lum `kid` kelsa (rotatsiya) bir marta qayta yuklanadi. */
const JWKS_TTL_MS = 6 * 3600 * 1000;
const JWKS_MIN_REFETCH_MS = 60_000;
const CLOCK_SKEW_SEC = 60;

const b64urlJson = (part: string): Record<string, unknown> =>
  JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as Record<string, unknown>;
const truthy = (v: unknown) => v === true || v === 'true';

/**
 * Sign in with Apple `identityToken` tekshiruvi: RS256 imzo (Apple JWKS), `iss`, `aud` ∈ APPLE_CLIENT_IDS, `exp`/`iat`,
 * va berilgan bo'lsa `nonce` (xom yoki sha256 hex — iOS Apple'ga xeshni yuboradi).
 */
@Injectable()
export class AppleVerifier {
  /** Testlarda almashtirish uchun. */
  fetchFn: typeof fetch = (...args) => fetch(...args);
  private keys = new Map<string, KeyObject>();
  private fetchedAt = 0;

  constructor(
    private readonly config: AppConfig,
    @Optional() private readonly integrations?: IntegrationConfigService,
  ) {}

  /** Ruxsat etilgan `aud`: APPLE_CLIENT_IDS (iOS bundle ID'lar) ∪ seyf `auth.apple.serviceId` (web Services ID). */
  async audiences(): Promise<string[]> {
    const c = this.integrations ? await this.integrations.get('auth.apple') : {};
    return [
      ...new Set(
        [...this.config.get('APPLE_CLIENT_IDS'), c.serviceId].filter((x): x is string =>
          Boolean(x),
        ),
      ),
    ];
  }

  async verify(identityToken: string, nonce?: string): Promise<AppleProfile> {
    const audiences = await this.audiences();
    if (!audiences.length)
      throw Errors.serviceUnavailable('APPLE_NOT_CONFIGURED', 'Apple orqali kirish sozlanmagan');
    const invalid = () => Errors.unauthorized("Apple tokeni noto'g'ri", 'INVALID_APPLE_TOKEN');
    const parts = identityToken.split('.');
    if (parts.length !== 3) throw invalid();
    let header: Record<string, unknown>;
    let payload: Record<string, unknown>;
    try {
      header = b64urlJson(parts[0]);
      payload = b64urlJson(parts[1]);
    } catch {
      throw invalid();
    }
    if (header.alg !== 'RS256' || typeof header.kid !== 'string') throw invalid();
    const key = await this.key(header.kid);
    if (!key) throw invalid();
    const ok = createVerify('RSA-SHA256')
      .update(`${parts[0]}.${parts[1]}`)
      .verify(key, Buffer.from(parts[2], 'base64url'));
    if (!ok) throw invalid();

    const now = Math.floor(Date.now() / 1000);
    const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
    if (payload.iss !== APPLE_ISSUER) throw invalid();
    if (!aud.some((a) => typeof a === 'string' && audiences.includes(a))) throw invalid();
    if (typeof payload.exp !== 'number' || payload.exp + CLOCK_SKEW_SEC < now) throw invalid();
    if (typeof payload.iat === 'number' && payload.iat - CLOCK_SKEW_SEC > now) throw invalid();
    if (typeof payload.sub !== 'string' || !payload.sub) throw invalid();
    if (nonce !== undefined) {
      const claimed = typeof payload.nonce === 'string' ? payload.nonce : '';
      if (!claimed || !(safeEqual(claimed, nonce) || safeEqual(claimed, sha256Hex(nonce))))
        throw invalid();
    }
    const email = typeof payload.email === 'string' ? payload.email.toLowerCase() : null;
    return {
      sub: payload.sub,
      email,
      emailVerified: Boolean(email) && truthy(payload.email_verified),
      isPrivateEmail: truthy(payload.is_private_email),
    };
  }

  private async key(kid: string): Promise<KeyObject | undefined> {
    const stale = Date.now() - this.fetchedAt > JWKS_TTL_MS;
    if (stale || (!this.keys.has(kid) && Date.now() - this.fetchedAt > JWKS_MIN_REFETCH_MS))
      await this.loadKeys();
    return this.keys.get(kid);
  }

  private async loadKeys(): Promise<void> {
    try {
      const res = await this.fetchFn(APPLE_JWKS_URL, { signal: AbortSignal.timeout(5000) });
      if (!res.ok) throw new Error(`status ${res.status}`);
      const body = (await res.json()) as { keys?: AppleJwk[] };
      const next = new Map<string, KeyObject>();
      for (const jwk of body.keys ?? []) {
        if (jwk.kty !== 'RSA' || !jwk.kid) continue;
        next.set(jwk.kid, createPublicKey({ key: jwk, format: 'jwk' }));
      }
      this.keys = next;
      this.fetchedAt = Date.now();
    } catch {
      if (!this.keys.size)
        throw Errors.serviceUnavailable(
          'APPLE_UNAVAILABLE',
          'Apple orqali kirish vaqtincha mavjud emas',
        );
      // Eski kalitlar bilan davom etamiz; keyingi urinish JWKS_MIN_REFETCH_MS dan keyin.
      this.fetchedAt = Date.now() - JWKS_TTL_MS + JWKS_MIN_REFETCH_MS;
    }
  }
}
