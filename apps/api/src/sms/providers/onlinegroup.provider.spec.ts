import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { FakeRedis, fakeConfig, fakeSettings } from '../../test-utils/fakes';
import { MockSmsProvider } from './mock.provider';
import { SmsService } from '../sms.service';
import { SmsProviderError } from '../sms.types';
import { ONLINEGROUP_429_BACKOFF_MS, OnlineGroupSmsProvider } from './onlinegroup.provider';

/** Haqiqiy OnlineGroup'ga hech qachon murojaat qilinmaydi — lokal HTTP server gateway'ni taqlid qiladi. */
interface Recorded {
  method: string;
  url: string;
  headers: IncomingMessage['headers'];
  body: string;
}
type Handler = (req: Recorded, res: ServerResponse) => void;

let server: Server;
let baseUrl: string;
let handler: Handler;
let requests: Recorded[] = [];

const send = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};

const message = (over: Record<string, unknown> = {}) => ({
  id: '9c1e4d77-8f3a-4b10-bb2f-6d0c9e2a7f43',
  phone: '+998901234567',
  kind: 'transactional',
  status: 'queued',
  provider: 'device',
  segments: 2,
  attempts: 0,
  error_code: null,
  queued_at: '2026-08-06T18:20:41Z',
  sent_at: null,
  delivered_at: null,
  ...over,
});

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const rec = { method: req.method!, url: req.url!, headers: req.headers, body };
      requests.push(rec);
      handler(rec, res);
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  server.closeAllConnections();
  return new Promise<void>((r) => server.close(() => r()));
});
beforeEach(() => {
  requests = [];
});

function provider(over: Record<string, unknown> = {}) {
  const sleeps: number[] = [];
  const config = fakeConfig({
    ONLINEGROUP_BASE_URL: baseUrl + '/',
    ONLINEGROUP_API_KEY: 'sk_test_key',
    SMS_HTTP_TIMEOUT_MS: 2000,
    ...over,
  });
  const p = new OnlineGroupSmsProvider(
    config as never,
    ((...a: Parameters<typeof fetch>) => fetch(...a)) as never,
    async (ms: number) => {
      sleeps.push(ms);
    },
  );
  return { p, sleeps };
}

describe('OnlineGroupSmsProvider — POST /v1/sms', () => {
  it('201: X-API-Key, JSON tana, Idempotency-Key; segmentlar va ID qaytadi', async () => {
    handler = (_r, res) => send(res, 201, message());
    const { p } = provider();
    const r = await p.send('+998901234567', "Buyurtmangiz yo'lga chiqdi", {
      kind: 'transactional',
      ttlSeconds: 3600,
      idempotencyKey: 'order-1042-shipped',
    });
    expect(r).toMatchObject({
      providerMessageId: message().id,
      segments: 2,
      providerStatus: 'queued',
      duplicate: false,
    });
    const req = requests[0];
    expect(req.method).toBe('POST');
    expect(req.url).toBe('/v1/sms');
    expect(req.headers['x-api-key']).toBe('sk_test_key');
    expect(req.headers.authorization).toBeUndefined();
    expect(req.headers['content-type']).toBe('application/json');
    expect(req.headers['idempotency-key']).toBe('order-1042-shipped');
    expect(JSON.parse(req.body)).toEqual({
      phone: '+998901234567',
      text: "Buyurtmangiz yo'lga chiqdi",
      kind: 'transactional',
      ttl_seconds: 3600,
    });
  });

  it("takroriy Idempotency-Key → 200 (o'sha xabar, duplicate=true)", async () => {
    const seen = new Set<string>();
    handler = (r, res) => {
      const key = String(r.headers['idempotency-key']);
      const dup = seen.has(key);
      seen.add(key);
      send(res, dup ? 200 : 201, message());
    };
    const { p } = provider();
    const a = await p.send('+998901234567', 'x', { idempotencyKey: 'otp-abc-onlinegroup' });
    const b = await p.send('+998901234567', 'x', { idempotencyKey: 'otp-abc-onlinegroup' });
    expect(a.duplicate).toBe(false);
    expect(b.duplicate).toBe(true);
    expect(b.providerMessageId).toBe(a.providerMessageId);
  });

  it("ttl_seconds 10–86400 oralig'iga keltiriladi; uzun idempotency kaliti xeshlanadi (≤120)", async () => {
    handler = (_r, res) => send(res, 201, message());
    const { p } = provider();
    await p.send('+998901234567', 'x', { ttlSeconds: 1, idempotencyKey: 'k'.repeat(300) });
    await p.send('+998901234567', 'x', { ttlSeconds: 10_000_000 });
    expect(JSON.parse(requests[0].body).ttl_seconds).toBe(10);
    expect(JSON.parse(requests[1].body).ttl_seconds).toBe(86_400);
    const key = String(requests[0].headers['idempotency-key']);
    expect(key.length).toBeLessThanOrEqual(120);
    expect(key).toBe(OnlineGroupSmsProvider.normalizeIdempotencyKey('k'.repeat(300)));
    expect(requests[1].headers['idempotency-key']).toBeUndefined();
  });

  it("1000 belgidan uzun matn gateway'ga yuborilmaydi (permanent)", async () => {
    handler = (_r, res) => send(res, 201, message());
    const { p } = provider();
    await expect(p.send('+998901234567', 'a'.repeat(1001))).rejects.toMatchObject({
      errorClass: 'permanent',
    });
    expect(requests).toHaveLength(0);
  });

  it.each([
    [401, { detail: 'Invalid API key' }, 'permanent'],
    [403, { detail: "'sms:send' ruxsati yo'q" }, 'permanent'],
    [
      422,
      {
        detail: [
          {
            type: 'value_error',
            loc: ['body', 'phone'],
            msg: "Value error, O'zbekiston raqami emas: '12345'",
          },
        ],
      },
      'invalid_recipient',
    ],
    [
      422,
      { detail: [{ type: 'string_too_long', loc: ['body', 'text'], msg: 'too long' }] },
      'permanent',
    ],
    [429, { detail: "Bu raqamga soatiga 5 tadan ko'p kod yuborib bo'lmaydi" }, 'retryable'],
    [500, { detail: 'boom' }, 'retryable'],
    [503, 'Service Unavailable', 'retryable'],
  ])('HTTP %i → %s', async (status, body, errorClass) => {
    handler = (_r, res) => send(res, status, body);
    const { p, sleeps } = provider();
    const err = (await p.send('+998901234567', 'x').catch((e: unknown) => e)) as SmsProviderError;
    expect(err).toBeInstanceOf(SmsProviderError);
    expect(err.errorClass).toBe(errorClass);
    expect(err.httpStatus).toBe(status);
    expect(requests).toHaveLength(1); // allowBackoff yo'q — qayta urinilmaydi
    expect(sleeps).toEqual([]);
    expect(err.message).not.toContain('sk_test_key');
  });

  it("429: allowBackoff + idempotency kaliti bo'lsa 3s/10s/30s kutib bir xil kalit bilan qayta uradi", async () => {
    let n = 0;
    handler = (_r, res) =>
      ++n < 3 ? send(res, 429, { detail: 'limit' }) : send(res, 201, message());
    const { p, sleeps } = provider();
    const r = await p.send('+998901234567', 'x', { allowBackoff: true, idempotencyKey: 'notif-1' });
    expect(r.providerMessageId).toBe(message().id);
    expect(sleeps).toEqual([3_000, 10_000]);
    expect(new Set(requests.map((q) => q.headers['idempotency-key']))).toEqual(
      new Set(['notif-1']),
    );
  });

  it("429: backoff jadvali tugasa retryable xato (jami 4 so'rov)", async () => {
    handler = (_r, res) => send(res, 429, { detail: 'limit' });
    const { p, sleeps } = provider();
    await expect(
      p.send('+998901234567', 'x', { allowBackoff: true, idempotencyKey: 'notif-2' }),
    ).rejects.toMatchObject({ errorClass: 'retryable', httpStatus: 429 });
    expect(sleeps).toEqual([...ONLINEGROUP_429_BACKOFF_MS]);
    expect(requests).toHaveLength(4);
  });

  it('idempotency kalitisiz 429 da qayta urinilmaydi (ikki marta yuborish xavfi)', async () => {
    handler = (_r, res) => send(res, 429, { detail: 'limit' });
    const { p, sleeps } = provider();
    await expect(p.send('+998901234567', 'x', { allowBackoff: true })).rejects.toMatchObject({
      errorClass: 'retryable',
    });
    expect(sleeps).toEqual([]);
    expect(requests).toHaveLength(1);
  });

  it('tarmoq xatosi → retryable (NETWORK)', async () => {
    const { p } = provider({ ONLINEGROUP_BASE_URL: 'http://127.0.0.1:1' });
    await expect(p.send('+998901234567', 'x')).rejects.toMatchObject({ errorClass: 'retryable' });
  });

  it('timeout → retryable', async () => {
    handler = () => undefined; // javob bermaydi
    const { p } = provider({ SMS_HTTP_TIMEOUT_MS: 100 });
    await expect(p.send('+998901234567', 'x')).rejects.toMatchObject({ errorClass: 'retryable' });
  });

  it('200 lekin yakuniy failed holat (idempotent takror) → retryable', async () => {
    handler = (_r, res) =>
      send(res, 200, message({ status: 'failed', error_code: 'NOT_DELIVERED' }));
    const { p } = provider();
    await expect(p.send('+998901234567', 'x', { idempotencyKey: 'k' })).rejects.toMatchObject({
      errorClass: 'retryable',
    });
  });

  it("isConfigured faqat kalit bo'lsa", () => {
    expect(provider({ ONLINEGROUP_API_KEY: '' }).p.isConfigured()).toBe(false);
    expect(provider().p.isConfigured()).toBe(true);
  });
});

describe('OnlineGroupSmsProvider — GET endpointlar va health', () => {
  it('GET /v1/sms/{id}: 200 → xabar, 404 → null', async () => {
    handler = (r, res) =>
      r.url.endsWith('/missing')
        ? send(res, 404, { detail: 'not found' })
        : send(res, 200, message({ status: 'delivered' }));
    const { p } = provider();
    await expect(p.getMessage('9c1e')).resolves.toMatchObject({ status: 'delivered' });
    await expect(p.getMessage('missing')).resolves.toBeNull();
    expect(requests[0]).toMatchObject({ method: 'GET', url: '/v1/sms/9c1e' });
    expect(requests[0].headers['x-api-key']).toBe('sk_test_key');
  });

  it('GET /v1/sms: limit 200 ga qisiladi', async () => {
    handler = (_r, res) => send(res, 200, [message(), { bad: true }]);
    const { p } = provider();
    const list = await p.listMessages(1000, 5);
    expect(list).toHaveLength(1);
    expect(requests[0].url).toBe('/v1/sms?limit=200&offset=5');
  });

  it('GET /health — kalitsiz; ok/down', async () => {
    handler = (_r, res) => send(res, 200, { status: 'ok' });
    const { p } = provider();
    await expect(p.health()).resolves.toMatchObject({
      provider: 'onlinegroup',
      configured: true,
      ok: true,
    });
    expect(requests[0].url).toBe('/health');
    expect(requests[0].headers['x-api-key']).toBeUndefined();
    handler = (_r, res) => send(res, 503, {});
    await expect(p.health()).resolves.toMatchObject({ ok: false, detail: 'HTTP 503' });
    const down = provider({ ONLINEGROUP_BASE_URL: 'http://127.0.0.1:1' }).p;
    await expect(down.health()).resolves.toMatchObject({ ok: false });
  });
});

describe('OnlineGroupSmsProvider — gateway OTP (muqobil rejim)', () => {
  it('/v1/otp/request: Idempotency-Key YUBORILMAYDI; parametrlar oraliqqa keltiriladi', async () => {
    handler = (_r, res) =>
      send(res, 201, {
        request_id: 'f007385e',
        message_id: '9c1e',
        expires_at: '2026-08-06T18:22:41Z',
        resend_after: '2026-08-06T18:21:41Z',
      });
    const { p } = provider();
    const r = await p.requestGatewayOtp('901234567', {
      template: "Zo'rNavo kodi: {code}",
      codeLength: 20,
      ttlSeconds: 5,
    });
    expect(r.requestId).toBe('f007385e');
    expect(r.resendAfter.toISOString()).toBe('2026-08-06T18:21:41.000Z');
    expect(requests[0].url).toBe('/v1/otp/request');
    expect(requests[0].headers['idempotency-key']).toBeUndefined();
    expect(JSON.parse(requests[0].body)).toEqual({
      phone: '901234567',
      template: "Zo'rNavo kodi: {code}",
      code_length: 8,
      ttl_seconds: 30,
    });
    await expect(p.requestGatewayOtp('901234567', { template: 'kodsiz' })).rejects.toMatchObject({
      errorClass: 'permanent',
    });
  });

  it.each([
    [{ verified: true, reason: null, attempts_left: 0 }, true, null, 0],
    [{ verified: false, reason: 'invalid_code', attempts_left: 2 }, false, 'invalid_code', 2],
    [{ verified: false, reason: 'expired', attempts_left: 0 }, false, 'expired', 0],
    [
      { verified: false, reason: 'too_many_attempts', attempts_left: 0 },
      false,
      'too_many_attempts',
      0,
    ],
    [{ verified: false, reason: 'already_used', attempts_left: 0 }, false, 'already_used', 0],
    [{ verified: false, reason: 'not_found', attempts_left: 0 }, false, 'not_found', 0],
    [{ verified: 'true', reason: null }, false, 'unknown', 0],
    [{ verified: 1 }, false, 'unknown', 0],
    [{}, false, 'unknown', 0],
  ])(
    '/v1/otp/verify har doim 200 — faqat verified === true muvaffaqiyat (%j)',
    async (body, verified, reason, left) => {
      handler = (_r, res) => send(res, 200, body);
      const { p } = provider();
      await expect(p.verifyGatewayOtp('req', '48 29-13')).resolves.toEqual({
        verified,
        reason,
        attemptsLeft: left,
      });
      expect(JSON.parse(requests[0].body)).toEqual({ request_id: 'req', code: '482913' });
    },
  );
});

describe('SmsService + OnlineGroup (failover qoidalari)', () => {
  function service(order: string[]) {
    const logs: Record<string, unknown>[] = [];
    const prisma = {
      smsLog: {
        create: async ({ data }: { data: Record<string, unknown> }) => {
          const row = { id: `log-${logs.length + 1}`, status: 'pending', ...data };
          logs.push(row);
          return row;
        },
        update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) =>
          Object.assign(
            logs.find((l) => l.id === where.id)!,
            data,
          ),
      },
    };
    const config = fakeConfig({
      ONLINEGROUP_BASE_URL: baseUrl,
      ONLINEGROUP_API_KEY: 'sk_test_key',
      SMS_HTTP_TIMEOUT_MS: 2000,
      SMS_PROVIDERS: order,
    });
    const og = new OnlineGroupSmsProvider(
      config as never,
      ((...a: Parameters<typeof fetch>) => fetch(...a)) as never,
      async () => undefined,
    );
    const mock = new MockSmsProvider();
    const svc = new SmsService(
      [og, mock],
      prisma as never,
      fakeSettings() as never,
      config as never,
      new FakeRedis() as never,
    );
    return { svc, logs, mock };
  }

  it('OTP: kind=transactional, ttl=min(OTP TTL,120), Idempotency-Key = otp-<id>-onlinegroup; apostroflar normallashadi', async () => {
    handler = (_r, res) => send(res, 201, message({ segments: 1 }));
    const { svc, logs } = service(['onlinegroup', 'mock']);
    await svc.send('+998901234567', 'Kodni hech kimga bermangʻ: 123456', {
      purpose: 'login',
      otpCodeId: 'otp-uuid-1',
      logText: 'Kodni hech kimga bermangʻ: ******',
    });
    const req = requests[0];
    expect(req.headers['idempotency-key']).toBe('otp-otp-uuid-1-onlinegroup');
    expect(JSON.parse(req.body)).toEqual({
      phone: '+998901234567',
      text: "Kodni hech kimga bermang': 123456",
      kind: 'transactional',
      ttl_seconds: 120,
    });
    expect(logs[0]).toMatchObject({
      status: 'sent',
      providerMessageId: message().id,
      messagePreview: "Kodni hech kimga bermang': ******",
    });
  });

  it("429 → OTP darhol keyingi provayderga o'tadi (kutmaydi)", async () => {
    handler = (_r, res) => send(res, 429, { detail: 'limit' });
    const { svc, logs, mock } = service(['onlinegroup', 'mock']);
    await expect(
      svc.send('+998901234567', 'kod 123456', { purpose: 'login', otpCodeId: 'o2' }),
    ).resolves.toMatchObject({ provider: 'mock' });
    expect(requests).toHaveLength(1);
    expect(logs.map((l) => [l.provider, l.status])).toEqual([
      ['onlinegroup', 'failed'],
      ['mock', 'sent'],
    ]);
    expect(String(logs[0].errorMessage)).toContain('retryable');
    expect(mock.outbox).toHaveLength(1);
  });

  it("401/403 → shu provayder permanent, keyingisiga o'tiladi", async () => {
    for (const status of [401, 403]) {
      handler = (_r, res) => send(res, status, { detail: 'no' });
      const { svc, logs } = service(['onlinegroup', 'mock']);
      await expect(svc.send('+998901234567', 'x', { purpose: 'notify' })).resolves.toMatchObject({
        provider: 'mock',
      });
      expect(String(logs[0].errorMessage)).toContain('permanent');
    }
  });

  it("422 phone → failover TO'XTAYDI (SMS_INVALID_PHONE), keyingi provayderga urinilmaydi", async () => {
    handler = (_r, res) =>
      send(res, 422, { detail: [{ type: 'value_error', loc: ['body', 'phone'], msg: 'bad' }] });
    const { svc, logs, mock } = service(['onlinegroup', 'mock']);
    await expect(svc.send('+998901234567', 'x', { purpose: 'login' })).rejects.toMatchObject({
      code: 'SMS_INVALID_PHONE',
    });
    expect(logs).toHaveLength(1);
    expect(mock.outbox).toHaveLength(0);
  });

  it('tarmoq xatosi → failover', async () => {
    const logs: Record<string, unknown>[] = [];
    const config = fakeConfig({
      ONLINEGROUP_BASE_URL: 'http://127.0.0.1:1',
      ONLINEGROUP_API_KEY: 'sk_x',
      SMS_HTTP_TIMEOUT_MS: 500,
      SMS_PROVIDERS: ['onlinegroup', 'mock'],
    });
    const og = new OnlineGroupSmsProvider(
      config as never,
      ((...a: Parameters<typeof fetch>) => fetch(...a)) as never,
    );
    const prisma = {
      smsLog: {
        create: async ({ data }: { data: Record<string, unknown> }) => (
          logs.push({ id: `l${logs.length}`, ...data }),
          logs[logs.length - 1]
        ),
        update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) =>
          Object.assign(
            logs.find((l) => l.id === where.id)!,
            data,
          ),
      },
    };
    const svc = new SmsService(
      [og, new MockSmsProvider()],
      prisma as never,
      fakeSettings() as never,
      config as never,
      new FakeRedis() as never,
    );
    await expect(svc.send('+998901234567', 'x', { purpose: 'login' })).resolves.toMatchObject({
      provider: 'mock',
    });
    expect(logs.map((l) => l.status)).toEqual(['failed', 'sent']);
  });

  it('sendOtp: lokal shablon (uz-Cyrl → lotin, forceLatinOtp), logda kod yashirilgan', async () => {
    handler = (_r, res) => send(res, 201, message({ segments: 1 }));
    const { svc, logs } = service(['onlinegroup']);
    await svc.sendOtp('+998901234567', '482913', {
      otpCodeId: 'o9',
      purpose: 'login',
      locale: 'uz-Cyrl',
    });
    expect(JSON.parse(requests[0].body).text).toBe(
      "Zo'rNavo tasdiqlash kodi: 482913. Kodni hech kimga bermang.",
    );
    expect(String(logs[0].messagePreview)).not.toContain('482913');
  });

  it('providerHealth: OnlineGroup /health va mock', async () => {
    handler = (_r, res) => send(res, 200, { ok: true });
    const { svc } = service(['onlinegroup', 'mock']);
    const h = await svc.providerHealth();
    expect(h).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          provider: 'onlinegroup',
          ok: true,
          configured: true,
          active: true,
        }),
        expect.objectContaining({ provider: 'mock', ok: true, active: true }),
      ]),
    );
  });
});
