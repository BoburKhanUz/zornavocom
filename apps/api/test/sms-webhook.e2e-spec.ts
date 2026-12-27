/**
 * OnlineGroup SMS gateway webhook: `POST /webhooks/sms/onlinegroup`.
 * Imzo (HMAC-SHA256, xom tana), IP allowlist, CSRF'siz ochiq marshrut, idempotentlik, tana hajmi chegarasi.
 * Haqiqiy gateway chaqirilmaydi — so'rovlar test ichida imzolanadi.
 */
import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import { createHmac } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { PrismaClient } from '@prisma/client';
import type { Inject } from './utils';

const SECRET = 'whsec_e2e_0123456789abcdef0123';
process.env.ONLINEGROUP_WEBHOOK_SECRET = SECRET;
process.env.ONLINEGROUP_WEBHOOK_IPS = '127.0.0.1,10.9.9.9';

const URL = '/webhooks/sms/onlinegroup';
const sign = (raw: string) => createHmac('sha256', SECRET).update(raw).digest('hex');
const body = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    event: 'message.status',
    message_id: 'og-msg-1',
    phone: '+998901234567',
    kind: 'transactional',
    status: 'delivered',
    provider: 'device',
    error_code: null,
    sent_at: '2026-08-06T18:20:44Z',
    delivered_at: '2026-08-06T18:20:49Z',
    ...over,
  });

describe('SMS webhook (OnlineGroup)', () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let prisma: PrismaClient;

  const post = (raw: string, headers: Record<string, string> = {}, remoteAddress?: string) =>
    http({
      method: 'POST',
      url: URL,
      payload: raw,
      headers: { 'content-type': 'application/json', 'x-signature': sign(raw), ...headers },
      remoteAddress,
    });

  before(async () => {
    const utils = await import('./utils');
    await utils.flushRedis();
    app = await utils.bootApp();
    http = utils.injector(app);
    const { PrismaService } = await import('../src/prisma/prisma.service');
    prisma = app.get(PrismaService);
    await utils.resetDb(prisma);
    await prisma.smsLog.createMany({
      data: [
        {
          phone: '+998901234567',
          provider: 'onlinegroup',
          purpose: 'login',
          status: 'sent',
          providerMessageId: 'og-msg-1',
          responsePayload: { segments: 1 },
        },
        {
          phone: '+998901234568',
          provider: 'onlinegroup',
          purpose: 'notify',
          status: 'sent',
          providerMessageId: 'og-msg-2',
        },
      ],
    });
  });

  after(async () => {
    await app?.close();
  });

  it("to'g'ri imzo → 200, holat delivered (CSRF/avtorizatsiyasiz)", async () => {
    const res = await post(body());
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true, result: 'applied' });
    const log = await prisma.smsLog.findFirstOrThrow({ where: { providerMessageId: 'og-msg-1' } });
    expect(log.status).toBe('delivered');
    expect(log.responsePayload).toMatchObject({
      segments: 1,
      delivery: { status: 'delivered', deliveredAt: '2026-08-06T18:20:49Z' },
    });
  });

  it("takroriy hodisa (gateway qayta urishi) → 200 duplicate, holat o'zgarmaydi", async () => {
    const res = await post(body());
    expect(res.statusCode).toBe(200);
    expect(res.json().result).toBe('duplicate');
    const late = await post(body({ status: 'sent', delivered_at: null }));
    expect(late.json().result).toBe('stale');
    expect(
      (await prisma.smsLog.findFirstOrThrow({ where: { providerMessageId: 'og-msg-1' } })).status,
    ).toBe('delivered');
  });

  it('failed + error_code yoziladi', async () => {
    const res = await post(
      body({
        message_id: 'og-msg-2',
        status: 'failed',
        error_code: 'NOT_DELIVERED',
        delivered_at: null,
      }),
    );
    expect(res.statusCode).toBe(200);
    const log = await prisma.smsLog.findFirstOrThrow({ where: { providerMessageId: 'og-msg-2' } });
    expect(log.status).toBe('failed');
    expect(log.errorMessage).toBe('failed: NOT_DELIVERED');
  });

  it("o'zgartirilgan tana / imzosiz / qayta serializatsiya → 401 INVALID_SIGNATURE (apiError shakli)", async () => {
    const raw = body({ message_id: 'og-msg-2', status: 'delivered' });
    const tampered = await http({
      method: 'POST',
      url: URL,
      payload: raw.replace('delivered', 'expired'),
      headers: { 'content-type': 'application/json', 'x-signature': sign(raw) },
    });
    expect(tampered.statusCode).toBe(401);
    expect(tampered.json()).toMatchObject({ statusCode: 401, code: 'INVALID_SIGNATURE' });

    const unsigned = await http({
      method: 'POST',
      url: URL,
      payload: raw,
      headers: { 'content-type': 'application/json' },
    });
    expect(unsigned.statusCode).toBe(401);

    const pretty = JSON.stringify(JSON.parse(raw), null, 2);
    const reser = await http({
      method: 'POST',
      url: URL,
      payload: pretty,
      headers: { 'content-type': 'application/json', 'x-signature': sign(raw) },
    });
    expect(reser.statusCode).toBe(401);

    const short = await post(raw, { 'x-signature': sign(raw).slice(0, 40) });
    expect(short.statusCode).toBe(401);
    expect(
      (await prisma.smsLog.findFirstOrThrow({ where: { providerMessageId: 'og-msg-2' } })).status,
    ).toBe('failed');
  });

  it("noma'lum message_id → 404 (gateway qayta uradi), noto'g'ri tana → 400", async () => {
    const unknown = await post(body({ message_id: 'nope' }));
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json()).toMatchObject({ statusCode: 404, code: 'SMS_MESSAGE_NOT_FOUND' });

    const bad = await post(body({ status: 'bogus' }));
    expect(bad.statusCode).toBe(400);
    expect(bad.json()).toMatchObject({ statusCode: 400, code: 'VALIDATION_ERROR' });

    const other = await post(
      JSON.stringify({ event: 'app.ping', message_id: 'x', status: 'queued' }),
    );
    expect(other.statusCode).toBe(200);
    expect(other.json().result).toBe('ignored');
  });

  it("IP allowlist: ro'yxatda yo'q IP → 403, ro'yxatdagi → o'tadi", async () => {
    const raw = body({ message_id: 'nope-ip' });
    const denied = await post(raw, {}, '10.0.0.5');
    expect(denied.statusCode).toBe(403);
    expect(denied.json()).toMatchObject({ code: 'WEBHOOK_IP_FORBIDDEN' });
    const allowed = await post(raw, {}, '10.9.9.9');
    expect(allowed.statusCode).toBe(404); // IP o'tdi, imzo o'tdi, xabar noma'lum
  });

  it("SEC2-N04: vaqt tamg'asi ±5 daqiqa, hodisa ID / imzo bo'yicha dedup, 404 belgilanmaydi", async () => {
    await prisma.smsLog.create({
      data: {
        phone: '+998901234569',
        provider: 'onlinegroup',
        purpose: 'notify',
        status: 'sent',
        providerMessageId: 'og-msg-3',
      },
    });
    const old = Math.floor(Date.now() / 1000) - 10 * 60;
    const stale = await post(body({ message_id: 'og-msg-3', status: 'sent' }), {
      'x-timestamp': String(old),
    });
    expect(stale.statusCode).toBe(401);
    expect(stale.json()).toMatchObject({ statusCode: 401, code: 'WEBHOOK_TIMESTAMP_INVALID' });
    const future = await post(
      body({
        message_id: 'og-msg-3',
        status: 'sent',
        timestamp: new Date(Date.now() + 6 * 60_000).toISOString(),
      }),
    );
    expect(future.json().code).toBe('WEBHOOK_TIMESTAMP_INVALID');
    const garbage = await post(body({ message_id: 'og-msg-3', status: 'sent' }), {
      'x-webhook-timestamp': 'yesterday',
    });
    expect(garbage.statusCode).toBe(401);

    // Oyna ichida + hodisa ID'si: birinchisi qo'llanadi, xuddi shu ID qayta (boshqa tana bilan ham) — duplicate
    const fresh = await post(
      body({
        message_id: 'og-msg-3',
        status: 'delivered',
        event_id: 'evt-1',
        timestamp: Math.floor(Date.now() / 1000),
      }),
    );
    expect(fresh.json()).toEqual({ ok: true, result: 'applied' });
    const replay = await post(
      body({ message_id: 'og-msg-3', status: 'failed', event_id: 'evt-1' }),
    );
    expect(replay.json()).toEqual({ ok: true, result: 'duplicate' });
    expect(
      (await prisma.smsLog.findFirstOrThrow({ where: { providerMessageId: 'og-msg-3' } })).status,
    ).toBe('delivered');
    const hdr = await post(body({ message_id: 'og-msg-3', status: 'expired' }), {
      'x-event-id': 'evt-1',
    });
    expect(hdr.json().result).toBe('duplicate');

    // Noma'lum xabar (404) belgilanmaydi — gateway qayta urganda xabar saqlangan bo'lsa qo'llanadi
    const raw = body({ message_id: 'og-msg-4', status: 'delivered' });
    expect((await post(raw)).statusCode).toBe(404);
    await prisma.smsLog.create({
      data: {
        phone: '+998901234560',
        provider: 'onlinegroup',
        purpose: 'notify',
        status: 'sent',
        providerMessageId: 'og-msg-4',
      },
    });
    expect((await post(raw)).json()).toEqual({ ok: true, result: 'applied' });
    // Aynan shu tana/imzo qayta → imzo xeshi bo'yicha duplicate
    expect((await post(raw)).json()).toEqual({ ok: true, result: 'duplicate' });
  });

  it('16 KB dan katta tana → 413', async () => {
    const raw = body({ provider: 'x'.repeat(20_000) });
    const res = await post(raw);
    expect(res.statusCode).toBe(413);
  });

  it("boshqa JSON marshrutlar xom tana hookidan ta'sirlanmaydi", async () => {
    // Oddiy JSON marshrut: tana parse qilinadi (Zod validatsiya xatosi — demak tana yetib keldi).
    const res = await http({
      method: 'POST',
      url: '/auth/email/login',
      payload: { email: 'not-an-email' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ statusCode: 400 });
  });
});
