import { Inject, Injectable } from '@nestjs/common';
import {
  integrationDef,
  type IntegrationConfig,
  type IntegrationId,
  type IntegrationTestCode,
} from '@zornavo/shared';
import { createPrivateKey, createSign } from 'node:crypto';
import { isComplete } from './integration-config.core';
import type { SmtpProbe } from './smtp-probe';

export type FetchFn = typeof fetch;
export const INTEGRATIONS_FETCH = Symbol('INTEGRATIONS_FETCH');
export const INTEGRATIONS_SMTP_PROBE = Symbol('INTEGRATIONS_SMTP_PROBE');

/** Har bir tashqi tekshiruv uchun vaqt chegarasi (texnik qiymat, biznes sozlamasi emas). */
export const TEST_TIMEOUT_MS = 8_000;

export interface TestOutcome {
  ok: boolean;
  code: IntegrationTestCode;
  /** Sirsiz qisqa izoh. Provayder javobi tanasi, URL (Telegram tokeni URL'da!) va xato matni hech qachon kiritilmaydi. */
  detail: string | null;
  latencyMs: number | null;
}

const outcome = (
  code: IntegrationTestCode,
  detail: string | null = null,
  latencyMs: number | null = null,
): TestOutcome => ({
  ok: code === 'OK',
  code,
  detail: detail?.slice(0, 200) ?? null,
  latencyMs,
});

const GOOGLE_CLIENT_ID = /^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/;
const APPLE_ID10 = /^[A-Z0-9]{10}$/;

/**
 * "Ulanishni tekshirish": provayder API'siga xavfsiz (pul yechmaydigan, xabar yubormaydigan) so'rov yoki lokal tekshiruv.
 * Natija faqat kod + sirsiz izoh; xatolar ushlanadi va umumlashtiriladi (TIMEOUT / NETWORK_ERROR / HTTP status).
 */
@Injectable()
export class IntegrationTesterService {
  constructor(
    @Inject(INTEGRATIONS_FETCH) private readonly fetchFn: FetchFn,
    @Inject(INTEGRATIONS_SMTP_PROBE) private readonly smtp: SmtpProbe,
  ) {}

  async test<I extends IntegrationId>(id: I, cfg: IntegrationConfig<I>): Promise<TestOutcome> {
    const def = integrationDef(id);
    if (def.test === 'none') return outcome('NOT_SUPPORTED');
    const c = cfg as Record<string, string | undefined>;
    if (!isComplete(def, c)) return outcome('NOT_CONFIGURED');
    const started = Date.now();
    try {
      const r = await this.run(id, c);
      return { ...r, latencyMs: def.test === 'remote' ? Date.now() - started : null };
    } catch (err) {
      const name = (err as Error)?.name;
      if (name === 'TimeoutError' || name === 'AbortError')
        return outcome('TIMEOUT', null, Date.now() - started);
      return outcome('NETWORK_ERROR', null, Date.now() - started);
    }
  }

  private async run(
    id: IntegrationId,
    c: Record<string, string | undefined>,
  ): Promise<TestOutcome> {
    switch (id) {
      case 'sms.eskiz': {
        const form = new FormData();
        form.set('email', c.email!);
        form.set('password', c.password!);
        const res = await this.http(`${trimSlash(c.apiUrl!)}/auth/login`, {
          method: 'POST',
          body: form,
        });
        const body = (await safeJson(res)) as { data?: { token?: string } } | null;
        if (res.ok && body?.data?.token) return outcome('OK');
        return byStatus(res.status);
      }
      case 'sms.onlinegroup': {
        const res = await this.http(`${trimSlash(c.baseUrl!)}/v1/sms?limit=1`, {
          method: 'GET',
          headers: { 'X-API-Key': c.apiKey!, Accept: 'application/json' },
        });
        await res.body?.cancel().catch(() => undefined);
        return res.ok ? outcome('OK') : byStatus(res.status);
      }
      case 'payments.payme':
        if (!/^[0-9a-f]{24}$/i.test(c.merchantId!)) return outcome('INVALID_CONFIG', 'merchantId');
        if (c.key!.length < 16 || (c.testKey !== undefined && c.testKey.length < 16))
          return outcome('INVALID_CONFIG', 'key');
        return outcome('OK', 'format');
      case 'payments.click':
        for (const k of ['serviceId', 'merchantId', 'merchantUserId'] as const)
          if (!/^\d+$/.test(c[k]!)) return outcome('INVALID_CONFIG', k);
        if (c.secretKey!.length < 8) return outcome('INVALID_CONFIG', 'secretKey');
        return outcome('OK', 'format');
      case 'payments.uzum':
        if (!/^[\w-]{1,64}$/.test(c.serviceId!)) return outcome('INVALID_CONFIG', 'serviceId');
        if (c.webhookPassword!.length < 8) return outcome('INVALID_CONFIG', 'webhookPassword');
        return outcome('OK', 'format');
      case 'payments.card':
        // Octo: so'rov faqat haqiqiy to'lov bilan (test endpoint yo'q) — format tekshiruvi.
        if (!/^\d+$/.test(c.shopId!)) return outcome('INVALID_CONFIG', 'shopId');
        if (c.secret!.length < 8) return outcome('INVALID_CONFIG', 'secret');
        return outcome('OK', 'format');
      case 'auth.google':
        for (const k of ['webClientId', 'iosClientId', 'androidClientId'] as const) {
          if (c[k] !== undefined && !GOOGLE_CLIENT_ID.test(c[k]!))
            return outcome('INVALID_CONFIG', k);
        }
        return outcome('OK', 'format');
      case 'auth.apple': {
        if (!APPLE_ID10.test(c.teamId!)) return outcome('INVALID_CONFIG', 'teamId');
        if (!APPLE_ID10.test(c.keyId!)) return outcome('INVALID_CONFIG', 'keyId');
        try {
          const key = createPrivateKey({ key: c.privateKey!.replace(/\\n/g, '\n'), format: 'pem' });
          if (
            key.asymmetricKeyType !== 'ec' ||
            key.asymmetricKeyDetails?.namedCurve !== 'prime256v1'
          )
            return outcome('INVALID_CONFIG', 'privateKey (ES256 P-256)');
          createSign('SHA256').update('zornavo').sign({ key, dsaEncoding: 'ieee-p1363' });
        } catch {
          return outcome('INVALID_CONFIG', 'privateKey');
        }
        return outcome('OK', 'ES256');
      }
      case 'messaging.telegram': {
        // Token URL ichida — xato/URL hech qachon tashqariga chiqmaydi.
        const res = await this.http(`https://api.telegram.org/bot${c.botToken}/getMe`, {
          method: 'GET',
        });
        const body = (await safeJson(res)) as {
          ok?: boolean;
          result?: { username?: string };
        } | null;
        if (!res.ok || !body?.ok) return byStatus(res.status === 404 ? 401 : res.status);
        const username = body.result?.username ?? '';
        if (
          c.botName &&
          username &&
          c.botName.replace(/^@/, '').toLowerCase() !== username.toLowerCase()
        )
          return outcome('INVALID_CONFIG', `botName ≠ @${username}`);
        return outcome('OK', username ? `@${username}` : null);
      }
      case 'email.smtp': {
        const r = await this.smtp({
          host: c.host!,
          port: Number(c.port),
          user: c.user!,
          password: c.password!,
          timeoutMs: TEST_TIMEOUT_MS,
        });
        return outcome(r.code, 'detail' in r ? (r.detail ?? null) : null);
      }
      case 'push.expo': {
        const res = await this.http('https://api.expo.dev/graphql', {
          method: 'POST',
          headers: { Authorization: `Bearer ${c.accessToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: '{ meActor { __typename } }' }),
        });
        const body = (await safeJson(res)) as {
          data?: { meActor?: unknown };
          errors?: unknown[];
        } | null;
        if (res.ok && body?.data?.meActor) return outcome('OK');
        if (res.ok || res.status === 401 || res.status === 403) return outcome('AUTH_FAILED');
        return byStatus(res.status);
      }
      case 'security.turnstile': {
        if (!/^[0-3]x[\w-]{10,}$/.test(c.siteKey!)) return outcome('INVALID_CONFIG', 'siteKey');
        const form = new URLSearchParams({
          secret: c.secretKey!,
          response: 'zornavo-connection-test',
        });
        const res = await this.http('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
          method: 'POST',
          body: form,
        });
        const body = (await safeJson(res)) as { 'error-codes'?: string[] } | null;
        if (!res.ok) return byStatus(res.status);
        if (body?.['error-codes']?.includes('invalid-input-secret')) return outcome('AUTH_FAILED');
        return outcome('OK');
      }
      default:
        return outcome('NOT_SUPPORTED');
    }
  }

  private http(url: string, init: RequestInit): Promise<Response> {
    return this.fetchFn(url, {
      ...init,
      redirect: 'manual',
      signal: AbortSignal.timeout(TEST_TIMEOUT_MS),
    });
  }
}

function byStatus(status: number): TestOutcome {
  if (status === 401 || status === 403) return outcome('AUTH_FAILED', `HTTP ${status}`);
  return outcome('UPSTREAM_ERROR', `HTTP ${status}`);
}

const trimSlash = (u: string) => u.replace(/\/+$/, '');

async function safeJson(res: Response): Promise<unknown> {
  try {
    const text = await res.text();
    return text.length > 65_536 ? null : JSON.parse(text);
  } catch {
    return null;
  }
}
