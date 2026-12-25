/**
 * Karta biriktirish E2E (W30): Octo hosted `bind_card` oqimi — sessiya, IDOR, callback (IP, bir martalik ID,
 * idempotentlik), token shifrlanishi, kartani o'chirishda tokenni bloklash va saqlangan token bilan rekurrent to'lov.
 * Karta raqami (PAN) hech qachon bizning API'ga kelmaydi.
 */
Object.assign(process.env, {
  BILLING_SANDBOX: 'true',
  OCTO_SHOP_ID: '42',
  OCTO_SECRET: 'octo-secret',
  OCTO_UNIQUE_KEY: 'octo-unique-key',
  OCTO_IP_ALLOWLIST: '10.53.0.0/16',
});

import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Payment } from '@prisma/client';
import { BillingHttp } from '../src/billing/core/http-client';
import { parseBindCallback } from '../src/billing/payment-methods.service';
import { ProviderRegistry } from '../src/billing/providers/provider.registry';
import { PrismaService } from '../src/prisma/prisma.service';
import { bootApp, flushRedis, injector, lastOtp, resetDb, type Inject } from './utils';

const bearer = (t: string) => ({ authorization: `Bearer ${t}` });
const OCTO_IP = '10.53.0.9';

interface OctoCall {
  url: string;
  body: Record<string, unknown>;
}

describe('Billing cards: Octo bind (E2E)', () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let prisma: PrismaService;
  let n = 0;
  const calls: OctoCall[] = [];
  let bindResponse: Record<string, unknown> = {
    error: 0,
    data: { bind_url: 'https://secure.octo.uz/bind/abc' },
  };
  const original = BillingHttp.fetchImpl;

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    BillingHttp.fetchImpl = (async (url: string, init: { body?: string }) => {
      const body = JSON.parse(init.body ?? '{}') as Record<string, unknown>;
      calls.push({ url: String(url), body });
      const u = String(url);
      let res: unknown = { error: 0 };
      if (u.endsWith('/bind_card')) res = bindResponse;
      else if (u.endsWith('/prepare_payment'))
        res = {
          error: 0,
          data: {
            shop_transaction_id: body.shop_transaction_id,
            octo_payment_UUID: 'octo-rec-1',
            status: 'created',
          },
        };
      else if (u.includes('/pay/')) res = { error: 0, data: { status: 'waiting_for_capture' } };
      return new Response(JSON.stringify(res), { status: 200 });
    }) as typeof fetch;
  });

  after(async () => {
    BillingHttp.fetchImpl = original;
    await app.close();
  });

  async function login(): Promise<{ id: string; at: string; ip: string }> {
    const phone = `+9989060${String(++n).padStart(5, '0')}`;
    const ip = `10.89.0.${n}`;
    const r = await http({
      method: 'POST',
      url: '/auth/phone/request',
      payload: { phone },
      remoteAddress: ip,
    });
    expect(r.statusCode).toBe(200);
    const v = await http({
      method: 'POST',
      url: '/auth/phone/verify',
      payload: { phone, code: lastOtp(app, phone) },
      remoteAddress: ip,
    });
    expect(v.statusCode).toBe(200);
    return { id: v.json().user.id, at: v.json().tokens.accessToken, ip };
  }

  async function start(u: { at: string; ip: string }, payload: Record<string, unknown> = {}) {
    return http({
      method: 'POST',
      url: '/billing/payment-methods/octo/bind',
      headers: bearer(u.at),
      payload,
      remoteAddress: u.ip,
    });
  }

  const hook = (bindId: string, payload: unknown, remoteAddress = OCTO_IP) =>
    http({
      method: 'POST',
      url: `/billing/webhooks/octo/bind/${bindId}`,
      payload: payload as Record<string, unknown>,
      remoteAddress,
    });

  it("auth va validatsiya: anonim 401, noto'g'ri returnTo 400", async () => {
    const anon = await http({
      method: 'POST',
      url: '/billing/payment-methods/octo/bind',
      payload: {},
    });
    expect(anon.statusCode).toBe(401);
    const u = await login();
    const bad = await start(u, { returnTo: 'evil' });
    expect(bad.statusCode).toBe(400);
    const badId = await http({
      method: 'GET',
      url: '/billing/payment-methods/octo/bind/short',
      headers: bearer(u.at),
      remoteAddress: u.ip,
    });
    expect(badId.statusCode).toBe(400);
  });

  it('sessiya → hosted sahifa, IDOR 404, IP/ID himoyasi, muvaffaqiyatli callback va idempotentlik', async () => {
    const u = await login();
    const other = await login();
    calls.length = 0;
    const r = await start(u, { returnTo: 'mobile' });
    expect(r.statusCode).toBe(200);
    const { bindId, redirectUrl } = r.json() as { bindId: string; redirectUrl: string };
    expect(bindId).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(redirectUrl).toBe('https://secure.octo.uz/bind/abc');
    const bindCall = calls.find((c) => c.url.endsWith('/bind_card'))!;
    expect(bindCall.body).toMatchObject({
      octo_shop_id: 42,
      octo_secret: 'octo-secret',
      test: true,
    });
    expect(String(bindCall.body.bind_notify_url)).toMatch(
      new RegExp(`/billing/webhooks/octo/bind/${bindId}$`),
    );
    expect(String(bindCall.body.return_url)).toBe(`zornavo://premium/return?bind=${bindId}`);
    // Karta ma'lumoti so'ralmaydi/yuborilmaydi
    expect(JSON.stringify(bindCall.body)).not.toMatch(/card_number|pan|expire/i);

    const st = await http({
      method: 'GET',
      url: `/billing/payment-methods/octo/bind/${bindId}`,
      headers: bearer(u.at),
      remoteAddress: u.ip,
    });
    expect(st.json()).toMatchObject({ bindId, status: 'pending', method: null });
    const idor = await http({
      method: 'GET',
      url: `/billing/payment-methods/octo/bind/${bindId}`,
      headers: bearer(other.at),
      remoteAddress: other.ip,
    });
    expect(idor.statusCode).toBe(404);
    expect(idor.json().code).toBe('CARD_BIND_NOT_FOUND');

    const payload = {
      status: 'succeeded',
      card_token: 'octo-card-token-123456',
      masked_pan: '418783******1234',
      expire: '07/29',
    };
    expect((await hook(bindId, payload, '10.99.0.1')).statusCode).toBe(403);
    expect((await hook('A'.repeat(32), payload)).statusCode).toBe(404);
    const ok = await hook(bindId, payload);
    expect(ok.statusCode).toBe(200);
    const again = await hook(bindId, payload);
    expect(again.statusCode).toBe(200);

    const rows = await prisma.paymentMethod.findMany({ where: { userId: u.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      provider: 'card',
      brand: 'visa',
      last4: '1234',
      expMonth: 7,
      expYear: 2029,
      isDefault: true,
      status: 'active',
    });
    expect(rows[0]!.providerTokenEnc).not.toContain('octo-card-token');
    // Xom payload'da token saqlanmaydi
    const ev = await prisma.paymentEvent.findFirst({
      where: { eventType: { startsWith: 'octo.bind' } },
      orderBy: { createdAt: 'desc' },
    });
    expect(JSON.stringify(ev?.payload)).not.toContain('octo-card-token');

    const done = await http({
      method: 'GET',
      url: `/billing/payment-methods/octo/bind/${bindId}`,
      headers: bearer(u.at),
      remoteAddress: u.ip,
    });
    expect(done.json()).toMatchObject({
      status: 'succeeded',
      method: { id: rows[0]!.id, last4: '1234', provider: 'card' },
    });
    const list = await http({
      method: 'GET',
      url: '/billing/payment-methods',
      headers: bearer(u.at),
      remoteAddress: u.ip,
    });
    expect(list.json().map((m: { last4: string }) => m.last4)).toEqual(['1234']);
    expect(
      (
        await http({
          method: 'GET',
          url: '/billing/payment-methods',
          headers: bearer(other.at),
          remoteAddress: other.ip,
        })
      ).json(),
    ).toEqual([]);

    // Boshqa foydalanuvchi kartani o'chira olmaydi; egasi o'chirganda Octo tokeni bloklanadi.
    const foreign = await http({
      method: 'DELETE',
      url: `/billing/payment-methods/${rows[0]!.id}`,
      headers: bearer(other.at),
      remoteAddress: other.ip,
    });
    expect(foreign.statusCode).toBe(404);
    calls.length = 0;
    const del = await http({
      method: 'DELETE',
      url: `/billing/payment-methods/${rows[0]!.id}`,
      headers: bearer(u.at),
      remoteAddress: u.ip,
    });
    expect(del.statusCode).toBe(204);
    const block = calls.find((c) => c.url.endsWith('/block_card_token'));
    expect(block?.body.card_token).toBe('octo-card-token-123456');
  });

  it('muvaffaqiyatsiz callback → failed; provayder xatosi → 503 va sessiya yaratilmaydi', async () => {
    const u = await login();
    const { bindId } = (await start(u)).json() as { bindId: string };
    expect((await hook(bindId, { status: 'canceled' })).statusCode).toBe(200);
    const st = await http({
      method: 'GET',
      url: `/billing/payment-methods/octo/bind/${bindId}`,
      headers: bearer(u.at),
      remoteAddress: u.ip,
    });
    expect(st.json()).toMatchObject({ status: 'failed', failureCode: 'canceled', method: null });
    expect(await prisma.paymentMethod.count({ where: { userId: u.id } })).toBe(0);

    bindResponse = { error: 3, errMessage: 'shop disabled' };
    try {
      const r = await start(u);
      expect(r.statusCode).toBe(503);
      expect(r.json().code).toBe('PROVIDER_UNAVAILABLE');
      bindResponse = { error: 0, data: { bind_url: 'javascript:alert(1)' } };
      expect((await start(u)).statusCode).toBe(503);
    } finally {
      bindResponse = { error: 0, data: { bind_url: 'https://secure.octo.uz/bind/abc' } };
    }
  });

  it('rekurrent: saqlangan Octo tokeni bilan prepare_payment → pay (natija callback orqali)', async () => {
    calls.length = 0;
    const adapter = app.get(ProviderRegistry).get('card')!;
    const payment = {
      orderRef: 'ZRN-TEST-REC-1',
      amountMinor: 2_500_000n,
      currency: 'UZS',
      userId: null,
    } as unknown as Payment;
    const r = await adapter.chargeSaved!(payment, 'octo-card-token-xyz');
    expect(r).toMatchObject({ status: 'pending', meta: { octoPaymentUuid: 'octo-rec-1' } });
    expect(calls.map((c) => c.url.replace(/^.*octo\.uz\//, ''))).toEqual([
      'prepare_payment',
      'pay/octo-rec-1',
    ]);
    expect(calls[0]!.body).toMatchObject({
      shop_transaction_id: 'ZRN-TEST-REC-1',
      total_sum: 25000,
      auto_capture: true,
    });
    expect(calls[1]!.body.card_token).toBe('octo-card-token-xyz');
  });

  it("callback tanasini normallashtirish: PAN to'liq kelsa ham faqat BIN + oxirgi 4 raqam", () => {
    expect(
      parseBindCallback({
        data: { card_token: 'tok-12345678', card_mask: '8600 12** **** 9876', status: 'success' },
      }),
    ).toMatchObject({ ok: true, token: 'tok-12345678', masked: '860012******9876' });
    expect(
      parseBindCallback({ card_token: 'tok-12345678', masked_pan: '4187831234561111' })?.masked,
    ).toBe('418783******1111');
    expect(parseBindCallback({ card_token: 'tok-12345678', masked_pan: '****1111' })?.masked).toBe(
      '******1111',
    );
    expect(parseBindCallback({ status: 'failed', error: 5 })).toMatchObject({
      ok: false,
      token: null,
    });
    expect(parseBindCallback({ card_token: 'x' })).toBeNull();
    expect(parseBindCallback('nope')).toBeNull();
  });
});
