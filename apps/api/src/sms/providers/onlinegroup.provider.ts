import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { AppConfig } from '../../config/app-config.service';
import { IntegrationConfigService } from '../../integrations/integration-config.service';
import {
  defaultSleep,
  FetchFn,
  readBody,
  SMS_FETCH,
  SMS_SLEEP,
  type SleepFn,
  type SmsProviderAdapter,
  type SmsProviderHealth,
  SmsProviderError,
  type SmsSendContext,
  type SmsSendResult,
} from '../sms.types';

/** Gateway xabar holatlari (hujjat: "Xabar holatlari"). Yakuniylari: delivered, failed, expired. */
export const ONLINEGROUP_STATUSES = [
  'queued',
  'claimed',
  'dispatched',
  'sent',
  'delivered',
  'failed',
  'expired',
] as const;
export type OnlineGroupStatus = (typeof ONLINEGROUP_STATUSES)[number];
export const ONLINEGROUP_FINAL_STATUSES: readonly OnlineGroupStatus[] = [
  'delivered',
  'failed',
  'expired',
];

/** `POST /v1/sms` va `GET /v1/sms/{id}` javobi. Noma'lum maydonlar saqlanadi (gateway kengaysa ham buzilmaydi). */
export const onlineGroupMessageSchema = z
  .object({
    id: z.string().min(1).max(128),
    phone: z.string().optional(),
    kind: z.string().optional(),
    status: z.string(),
    provider: z.string().nullish(),
    segments: z.number().int().nonnegative().nullish(),
    attempts: z.number().int().nonnegative().nullish(),
    error_code: z.string().nullish(),
    queued_at: z.string().nullish(),
    sent_at: z.string().nullish(),
    delivered_at: z.string().nullish(),
  })
  .passthrough();
export type OnlineGroupMessage = z.infer<typeof onlineGroupMessageSchema>;

const otpRequestResponseSchema = z.object({
  request_id: z.string().min(1),
  message_id: z.string().nullish(),
  expires_at: z.string(),
  resend_after: z.string(),
});
const otpVerifyResponseSchema = z.object({
  verified: z.unknown(),
  reason: z.string().nullish(),
  attempts_left: z.number().int().nullish(),
});

export type GatewayOtpReason =
  'invalid_code' | 'expired' | 'too_many_attempts' | 'already_used' | 'not_found' | 'unknown';

/** Hujjat: 429 da `Retry-After` qaytarilmaydi — eksponensial kutish 3s, 10s, 30s. */
export const ONLINEGROUP_429_BACKOFF_MS = [3_000, 10_000, 30_000] as const;
export const ONLINEGROUP_TEXT_MAX = 1000;
export const ONLINEGROUP_IDEMPOTENCY_KEY_MAX = 120;

/**
 * sms.onlinegroup.uz — Android SIM gateway (rasmiy hujjat: docs/SMS.md, manba — foydalanuvchi bergan PDF).
 *  - Auth: faqat `X-API-Key: sk_...` sarlavhasi (Bearer/query/cookie qabul qilinmaydi). Kalit hech qachon logga yozilmaydi.
 *  - `POST /v1/sms` {phone, text 1–1000, kind, ttl_seconds 10–86400} → 201; takroriy `Idempotency-Key` → 200 (o'sha xabar).
 *  - Xatolar: 401/403/422 — qayta urinish foydasiz; 429 {detail} — Retry-After yo'q, 3s/10s/30s; 60 so'rov/daqiqa kalit bo'yicha.
 *  - OTP: biz kodni O'ZIMIZ yaratamiz (OtpService), gateway — transport (`kind=transactional`). Gateway OTP
 *    (`/v1/otp/*`) mijoz metodlari pastda bor, lekin OtpService'ga ulanmagan (sababi docs/SMS.md da).
 */
@Injectable()
export class OnlineGroupSmsProvider implements SmsProviderAdapter {
  readonly name = 'onlinegroup';
  private readonly logger = new Logger('OnlineGroupSms');
  private readonly sleep: SleepFn;

  constructor(
    private readonly config: AppConfig,
    @Inject(SMS_FETCH) private readonly fetchFn: FetchFn,
    @Optional() @Inject(SMS_SLEEP) sleep?: SleepFn,
    @Optional() private readonly integrations?: IntegrationConfigService,
  ) {
    this.sleep = sleep ?? defaultSleep;
  }

  /** Kalitlar: seyf (`sms.onlinegroup`) > env > default; seyf servisi bo'lmasa (unit test) — AppConfig. */
  private cfg(): { apiKey: string; baseUrl: string } {
    const c = this.integrations?.peek('sms.onlinegroup');
    if (c)
      return {
        apiKey: c.apiKey ?? '',
        baseUrl: c.baseUrl ?? this.config.get('ONLINEGROUP_BASE_URL'),
      };
    return {
      apiKey: this.config.get('ONLINEGROUP_API_KEY'),
      baseUrl: this.config.get('ONLINEGROUP_BASE_URL'),
    };
  }

  isConfigured(): boolean {
    return Boolean(this.cfg().apiKey);
  }

  private url(path: string): string {
    return `${this.cfg().baseUrl.replace(/\/+$/, '')}${path}`;
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return {
      'X-API-Key': this.cfg().apiKey,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...extra,
    };
  }

  private signal(): AbortSignal {
    return AbortSignal.timeout(this.config.get('SMS_HTTP_TIMEOUT_MS'));
  }

  /** Kalit ≤120 belgi va faqat xavfsiz belgilar; uzun/g'alati kalit barqaror xeshga aylantiriladi. */
  static normalizeIdempotencyKey(key: string): string {
    if (key.length <= ONLINEGROUP_IDEMPOTENCY_KEY_MAX && /^[\w.:-]+$/.test(key)) return key;
    return `h-${createHash('sha256').update(key).digest('hex')}`;
  }

  buildSendRequest(
    phone: string,
    text: string,
    ctx: SmsSendContext = {},
  ): { url: string; init: RequestInit } {
    const body: Record<string, unknown> = { phone, text, kind: ctx.kind ?? 'transactional' };
    if (ctx.ttlSeconds !== undefined)
      body.ttl_seconds = Math.min(86_400, Math.max(10, Math.round(ctx.ttlSeconds)));
    const extra: Record<string, string> = {};
    if (ctx.idempotencyKey)
      extra['Idempotency-Key'] = OnlineGroupSmsProvider.normalizeIdempotencyKey(ctx.idempotencyKey);
    return {
      url: this.url('/v1/sms'),
      init: { method: 'POST', headers: this.headers(extra), body: JSON.stringify(body) },
    };
  }

  /** HTTP javobini natijaga yoki tasniflangan xatoga aylantiradi. */
  parseSendResponse(status: number, body: unknown): SmsSendResult {
    if (status === 200 || status === 201) {
      const parsed = onlineGroupMessageSchema.safeParse(body);
      if (!parsed.success)
        throw new SmsProviderError(
          this.name,
          `kutilmagan javob (${status})`,
          body,
          'retryable',
          status,
        );
      const m = parsed.data;
      if (m.status === 'failed' || m.status === 'expired') {
        // Idempotent takrorda avvalgi xabar allaqachon yakuniy xato holatida bo'lishi mumkin.
        throw new SmsProviderError(
          this.name,
          `xabar ${m.status} (${m.error_code ?? 'UNKNOWN'})`,
          body,
          'retryable',
          status,
        );
      }
      return {
        providerMessageId: m.id,
        segments: m.segments ?? undefined,
        providerStatus: m.status,
        duplicate: status === 200,
        raw: body,
      };
    }
    throw this.classifyError(status, body);
  }

  classifyError(status: number, body: unknown): SmsProviderError {
    if (status === 401) {
      this.logger.error(
        { alert: 'onlinegroup_auth', status },
        "ALERT: OnlineGroup API kaliti noto'g'ri yoki yo'q (401)",
      );
      return new SmsProviderError(this.name, "kalit noto'g'ri (401)", body, 'permanent', status);
    }
    if (status === 403) {
      this.logger.error(
        { alert: 'onlinegroup_forbidden', status },
        "ALERT: OnlineGroup kaliti o'chirilgan yoki ruxsat (scope) yo'q (403)",
      );
      return new SmsProviderError(this.name, "ruxsat yo'q (403)", body, 'permanent', status);
    }
    if (status === 422) {
      const detail = (body as { detail?: unknown } | null)?.detail;
      const phoneIssue =
        Array.isArray(detail) &&
        detail.some(
          (d) =>
            Array.isArray((d as { loc?: unknown }).loc) &&
            (d as { loc: unknown[] }).loc.includes('phone'),
        );
      return new SmsProviderError(
        this.name,
        phoneIssue ? "raqam noto'g'ri (422)" : "so'rov noto'g'ri (422)",
        body,
        phoneIssue ? 'invalid_recipient' : 'permanent',
        status,
      );
    }
    if (status === 429)
      return new SmsProviderError(this.name, 'limitdan oshdi (429)', body, 'retryable', status);
    return new SmsProviderError(this.name, `yuborilmadi (${status})`, body, 'retryable', status);
  }

  async send(phone: string, text: string, ctx: SmsSendContext = {}): Promise<SmsSendResult> {
    if (text.length < 1 || text.length > ONLINEGROUP_TEXT_MAX) {
      throw new SmsProviderError(
        this.name,
        `matn uzunligi 1–${ONLINEGROUP_TEXT_MAX} bo'lishi kerak`,
        undefined,
        'permanent',
      );
    }
    const { url, init } = this.buildSendRequest(phone, text, ctx);
    // Idempotency-Key bo'lsa bir xil so'rovni qayta yuborish xavfsiz (ikkinchi SMS yaratilmaydi).
    const canRetry = Boolean(ctx.allowBackoff && ctx.idempotencyKey);
    let backoffIdx = 0;
    let networkRetried = false;
    for (;;) {
      let res: Response;
      try {
        res = await this.fetchFn(url, { ...init, signal: this.signal() });
      } catch (err) {
        if (canRetry && !networkRetried) {
          networkRetried = true;
          await this.sleep(ONLINEGROUP_429_BACKOFF_MS[0]);
          continue;
        }
        throw new SmsProviderError(
          this.name,
          `tarmoq xatosi: ${(err as Error).name}`,
          undefined,
          'retryable',
        );
      }
      const body = await readBody(res);
      if (res.status === 429 && canRetry && backoffIdx < ONLINEGROUP_429_BACKOFF_MS.length) {
        await this.sleep(ONLINEGROUP_429_BACKOFF_MS[backoffIdx++]);
        continue;
      }
      return this.parseSendResponse(res.status, body);
    }
  }

  /** `GET /v1/sms/{id}` — holatni so'rash (webhook kelmay qolganda solishtirish uchun). 404 → null. */
  async getMessage(id: string): Promise<OnlineGroupMessage | null> {
    const res = await this.fetchFn(this.url(`/v1/sms/${encodeURIComponent(id)}`), {
      method: 'GET',
      headers: this.headers(),
      signal: this.signal(),
    });
    const body = await readBody(res);
    if (res.status === 404) return null;
    if (!res.ok) throw this.classifyError(res.status, body);
    const parsed = onlineGroupMessageSchema.safeParse(body);
    if (!parsed.success) throw new SmsProviderError(this.name, 'kutilmagan javob', body);
    return parsed.data;
  }

  /** `GET /v1/sms?limit&offset` — faqat shu kalitning xabarlari, limit ≤ 200. */
  async listMessages(limit = 50, offset = 0): Promise<OnlineGroupMessage[]> {
    const qs = new URLSearchParams({
      limit: String(Math.min(200, Math.max(1, limit))),
      offset: String(Math.max(0, offset)),
    });
    const res = await this.fetchFn(this.url(`/v1/sms?${qs}`), {
      method: 'GET',
      headers: this.headers(),
      signal: this.signal(),
    });
    const body = await readBody(res);
    if (!res.ok) throw this.classifyError(res.status, body);
    const list = Array.isArray(body) ? body : ((body as { items?: unknown[] } | null)?.items ?? []);
    return list.flatMap((m) => {
      const p = onlineGroupMessageSchema.safeParse(m);
      return p.success ? [p.data] : [];
    });
  }

  /** `GET /health` — kalitsiz tiriklik tekshiruvi (kalit yuborilmaydi va daqiqalik limitdan yemaydi). */
  async health(): Promise<SmsProviderHealth> {
    const configured = this.isConfigured();
    const started = Date.now();
    try {
      const res = await this.fetchFn(this.url('/health'), {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: this.signal(),
      });
      await res.text();
      return {
        provider: this.name,
        configured,
        ok: res.ok,
        latencyMs: Date.now() - started,
        detail: res.ok ? undefined : `HTTP ${res.status}`,
      };
    } catch (err) {
      return {
        provider: this.name,
        configured,
        ok: false,
        latencyMs: Date.now() - started,
        detail: (err as Error).name,
      };
    }
  }

  // ---- Gateway OTP (muqobil rejim; OtpService'ga ulanmagan — docs/SMS.md) ----

  /**
   * `POST /v1/otp/request`. Idempotency-Key ATAYIN yuborilmaydi (hujjat: takroriy kalitda gateway yangi kod
   * yaratadi, lekin SMS yubormaydi → foydalanuvchi kodi doim invalid_code). `request_id` faqat serverda saqlanadi.
   */
  async requestGatewayOtp(
    phone: string,
    opts: { template: string; codeLength?: number; ttlSeconds?: number },
  ) {
    if (!opts.template.includes('{code}'))
      throw new SmsProviderError(this.name, "shablonda {code} yo'q", undefined, 'permanent');
    const body: Record<string, unknown> = { phone, template: opts.template };
    if (opts.codeLength !== undefined) body.code_length = Math.min(8, Math.max(4, opts.codeLength));
    if (opts.ttlSeconds !== undefined)
      body.ttl_seconds = Math.min(900, Math.max(30, opts.ttlSeconds));
    const res = await this.fetchFn(this.url('/v1/otp/request'), {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(body),
      signal: this.signal(),
    });
    const raw = await readBody(res);
    if (res.status !== 201 && res.status !== 200) throw this.classifyError(res.status, raw);
    const p = otpRequestResponseSchema.safeParse(raw);
    if (!p.success) throw new SmsProviderError(this.name, 'kutilmagan OTP javobi', raw);
    return {
      requestId: p.data.request_id,
      messageId: p.data.message_id ?? undefined,
      expiresAt: new Date(p.data.expires_at),
      resendAfter: new Date(p.data.resend_after),
    };
  }

  /**
   * `POST /v1/otp/verify` — noto'g'ri kod ham HTTP 200 qaytaradi! Faqat `verified === true` (qat'iy boolean)
   * muvaffaqiyat hisoblanadi; `"true"`, `1` va h.k. — muvaffaqiyatsiz.
   */
  async verifyGatewayOtp(
    requestId: string,
    code: string,
  ): Promise<{ verified: boolean; reason: GatewayOtpReason | null; attemptsLeft: number }> {
    const clean = code.replace(/[\s-]/g, '');
    if (!/^\d{4,8}$/.test(clean))
      return { verified: false, reason: 'invalid_code', attemptsLeft: 0 };
    const res = await this.fetchFn(this.url('/v1/otp/verify'), {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ request_id: requestId, code: clean }),
      signal: this.signal(),
    });
    const raw = await readBody(res);
    if (res.status !== 200) throw this.classifyError(res.status, raw);
    const p = otpVerifyResponseSchema.safeParse(raw);
    if (!p.success) return { verified: false, reason: 'unknown', attemptsLeft: 0 };
    const verified = p.data.verified === true;
    const known: GatewayOtpReason[] = [
      'invalid_code',
      'expired',
      'too_many_attempts',
      'already_used',
      'not_found',
    ];
    const reason = verified
      ? null
      : known.includes(p.data.reason as GatewayOtpReason)
        ? (p.data.reason as GatewayOtpReason)
        : 'unknown';
    return {
      verified,
      reason,
      attemptsLeft: reason === 'invalid_code' ? Math.max(0, p.data.attempts_left ?? 0) : 0,
    };
  }
}
