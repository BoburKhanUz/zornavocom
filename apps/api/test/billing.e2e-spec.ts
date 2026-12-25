/**
 * Billing E2E: har bir provayderning callback ketma-ketligi (Payme JSON-RPC to'liq oqim, perform'dan keyin cancel,
 * timeout; Click prepare/complete va noto'g'ri imzo; Uzum check/create/confirm/reverse; Octo callback), uzaytirish,
 * imtiyoz davri tugashi, oila taklifi, promo poygasi, idempotentlik, IDOR va admin qaytarish.
 */
// Provayder sandbox sozlamalari — ilova yaratilishidan OLDIN (BillingConfig process.env'ni o'qiydi).
Object.assign(process.env, {
  BILLING_SANDBOX: 'true',
  PAYME_MERCHANT_ID: 'test-merchant-id',
  PAYME_TEST_KEY: 'payme-test-key-0123456789',
  PAYME_IP_ALLOWLIST: '10.50.0.0/16',
  CLICK_SERVICE_ID: '12345',
  CLICK_MERCHANT_ID: '54321',
  CLICK_MERCHANT_USER_ID: '999',
  CLICK_SECRET_KEY: 'click-secret-key',
  CLICK_IP_ALLOWLIST: '10.51.0.0/16',
  UZUM_SERVICE_ID: '777',
  UZUM_WEBHOOK_LOGIN: 'uzum-login',
  UZUM_WEBHOOK_PASSWORD: 'uzum-password',
  UZUM_WEBHOOK_HMAC_SECRET: 'uzum-hmac-secret',
  UZUM_IP_ALLOWLIST: '10.52.0.0/16',
  OCTO_SHOP_ID: '42',
  OCTO_SECRET: 'octo-secret',
  OCTO_UNIQUE_KEY: 'octo-unique-key',
  OCTO_IP_ALLOWLIST: '10.53.0.0/16',
});

import { after, before, describe, it } from 'node:test';
import { createHash, createHmac } from 'node:crypto';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Prisma } from '@prisma/client';
import { authenticator } from 'otplib';
import { BillingEntitlementService } from '../src/billing/entitlement.service';
import { BillingJobsService } from '../src/billing/billing-jobs.service';
import { BillingHttp } from '../src/billing/core/http-client';
import { ProviderRegistry } from '../src/billing/providers/provider.registry';
import type { PaymentProviderAdapter } from '../src/billing/providers/provider.types';
import { RenewalService } from '../src/billing/renewal.service';
import { FieldEncryptionService } from '../src/common/security/field-encryption.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { SettingsService } from '../src/settings/settings.service';
import { bootApp, flushRedis, injector, lastOtp, resetDb, type Inject } from './utils';

const bearer = (t: string) => ({ authorization: `Bearer ${t}` });
const ipFor = (phone: string) => `10.88.${Number(phone.slice(-4, -2))}.${Number(phone.slice(-2))}`;
const PAYME_IP = '10.50.0.7';
const CLICK_IP = '10.51.0.7';
const UZUM_IP = '10.52.0.7';
const OCTO_IP = '10.53.0.7';
const paymeAuth = {
  authorization: `Basic ${Buffer.from('Paycom:payme-test-key-0123456789').toString('base64')}`,
};
const uzumAuth = {
  authorization: `Basic ${Buffer.from('uzum-login:uzum-password').toString('base64')}`,
};
const DAY = 86_400_000;

describe('Billing (E2E)', () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let prisma: PrismaService;
  let settings: SettingsService;
  let entitlements: BillingEntitlementService;
  let renewal: RenewalService;
  let registry: ProviderRegistry;
  const prices: Record<string, string> = {};
  let n = 0;
  const tokenIp = new Map<string, string>();

  before(async () => {
    await flushRedis();
    app = await bootApp();
    const raw = injector(app);
    // Throttle IP bo'yicha: har bir foydalanuvchi so'rovlari o'z IP'sidan (token → IP).
    http = ((opts: Parameters<Inject>[0]) => {
      const auth = (opts.headers as Record<string, string> | undefined)?.authorization;
      const ip = auth ? tokenIp.get(auth.replace(/^Bearer /, '')) : undefined;
      return raw(ip && !opts.remoteAddress ? { ...opts, remoteAddress: ip } : opts);
    }) as Inject;
    prisma = app.get(PrismaService);
    settings = app.get(SettingsService);
    entitlements = app.get(BillingEntitlementService);
    renewal = app.get(RenewalService);
    registry = app.get(ProviderRegistry);
    await resetDb(prisma);
    await settings.set('all_free_mode', false);
    const features = {
      adFree: true,
      offline: true,
      maxQuality: 'high',
      unlimitedSkips: true,
      earlyAccess: true,
    };
    const mk = async (
      code: string,
      maxMembers: number,
      month: bigint,
      trialDays = 0,
      sortOrder = 0,
    ) => {
      const plan = await prisma.plan.create({
        data: { code, nameI18n: { 'uz-Latn': code, en: code }, features, maxMembers, sortOrder },
      });
      const m = await prisma.planPrice.create({
        data: { planId: plan.id, period: 'month', amountMinor: month, trialDays },
      });
      const y = await prisma.planPrice.create({
        data: { planId: plan.id, period: 'year', amountMinor: month * 10n, trialDays },
      });
      prices[`${code}.month`] = m.id;
      prices[`${code}.year`] = y.id;
    };
    await mk('individual', 1, 2_500_000n, 0, 0);
    await mk('duo', 2, 3_500_000n, 7, 1);
    await mk('family', 6, 4_500_000n, 0, 2);
  });

  after(async () => {
    await app.close();
  });

  async function login(): Promise<{ id: string; at: string; phone: string }> {
    const phone = `+9989050${String(++n).padStart(5, '0')}`;
    const remoteAddress = ipFor(phone);
    const r = await http({
      method: 'POST',
      url: '/auth/phone/request',
      payload: { phone },
      remoteAddress,
    });
    expect(r.statusCode).toBe(200);
    const v = await http({
      method: 'POST',
      url: '/auth/phone/verify',
      payload: { phone, code: lastOtp(app, phone) },
      remoteAddress,
    });
    expect(v.statusCode).toBe(200);
    tokenIp.set(v.json().tokens.accessToken, remoteAddress);
    return { id: v.json().user.id, at: v.json().tokens.accessToken, phone };
  }

  const payme = (
    method: string,
    params: Record<string, unknown>,
    headers: Record<string, string> = paymeAuth,
    remoteAddress = PAYME_IP,
  ) =>
    http({
      method: 'POST',
      url: '/billing/webhooks/payme',
      payload: { id: 1, method, params },
      headers,
      remoteAddress,
    });

  async function checkout(
    at: string,
    body: Record<string, unknown>,
    headers: Record<string, string> = {},
  ) {
    return http({
      method: 'POST',
      url: '/billing/checkout',
      headers: { ...bearer(at), ...headers },
      payload: body,
    });
  }

  async function orderRefOf(paymentId: string) {
    return (await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } })).orderRef;
  }

  // ------------------------------------------------------------------ Tariflar, rejim, validatsiya
  it('tariflar ochiq, all_free_mode: checkout 409 va hammaga Premium', async () => {
    const plans = await http({ method: 'GET', url: '/billing/plans' });
    expect(plans.statusCode).toBe(200);
    expect(plans.json().plans.map((p: { code: string }) => p.code)).toEqual([
      'individual',
      'duo',
      'family',
    ]);
    expect(plans.json().providers.sort()).toEqual(['card', 'click', 'payme', 'uzum']);
    expect(plans.json().plans[0].prices[0].amountMinor).toBe(2_500_000);

    const u = await login();
    await settings.set('all_free_mode', true);
    try {
      const r = await checkout(u.at, {
        planPriceId: prices['individual.month'],
        provider: 'payme',
      });
      expect(r.statusCode).toBe(409);
      expect(r.json().code).toBe('BILLING_FREE_MODE');
      const ent = await http({ method: 'GET', url: '/billing/entitlement', headers: bearer(u.at) });
      expect(ent.json()).toMatchObject({
        premium: true,
        source: 'all_free',
        adFree: true,
        maxQuality: 'high',
      });
    } finally {
      await settings.set('all_free_mode', false);
    }
    const ent = await http({ method: 'GET', url: '/billing/entitlement', headers: bearer(u.at) });
    expect(ent.json()).toMatchObject({ premium: false, source: 'none', adFree: false });
  });

  it('autentifikatsiya va validatsiya', async () => {
    expect((await http({ method: 'GET', url: '/billing/me' })).statusCode).toBe(401);
    const u = await login();
    const bad = await checkout(u.at, { planPriceId: 'nope', provider: 'paypal' });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().code).toBe('VALIDATION_ERROR');
    const missing = await checkout(u.at, {
      planPriceId: '00000000-0000-7000-8000-000000000000',
      provider: 'payme',
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().code).toBe('PLAN_NOT_FOUND');
  });

  // ------------------------------------------------------------------ Payme
  it("Payme: to'liq JSON-RPC oqimi, SetFiscalData, GetStatement, perform'dan keyin cancel", async () => {
    const u = await login();
    const co = await checkout(u.at, { planPriceId: prices['individual.month'], provider: 'payme' });
    expect(co.statusCode).toBe(200);
    const { paymentId, redirectUrl } = co.json();
    expect(co.json().kind).toBe('redirect');
    const ref = await orderRefOf(paymentId);
    const decoded = Buffer.from(
      redirectUrl.slice('https://checkout.test.paycom.uz/'.length),
      'base64',
    ).toString();
    expect(decoded).toContain('m=test-merchant-id');
    expect(decoded).toContain(`ac.order_id=${ref}`);
    expect(decoded).toContain('a=2500000');
    expect(redirectUrl.startsWith('https://checkout.test.paycom.uz/')).toBe(true);

    // Auth, IP, JSON
    expect(
      (
        await payme(
          'CheckPerformTransaction',
          {},
          { authorization: 'Basic ' + Buffer.from('Paycom:wrong').toString('base64') },
        )
      ).json().error.code,
    ).toBe(-32504);
    expect(
      (await payme('CheckPerformTransaction', {}, paymeAuth, '192.0.2.1')).json().error.code,
    ).toBe(-32504);
    const badJson = await http({
      method: 'POST',
      url: '/billing/webhooks/payme',
      payload: '{not json',
      headers: { ...paymeAuth, 'content-type': 'application/json' },
      remoteAddress: PAYME_IP,
    });
    expect(badJson.statusCode).toBe(200);
    expect(badJson.json().error.code).toBe(-32700);
    expect((await payme('Unknown', {})).json().error.code).toBe(-32601);

    const account = { order_id: ref };
    expect(
      (await payme('CheckPerformTransaction', { amount: 100, account })).json().error.code,
    ).toBe(-31001);
    expect(
      (
        await payme('CheckPerformTransaction', {
          amount: 2_500_000,
          account: { order_id: '1234567890123456' },
        })
      ).json().error.code,
    ).toBe(-31050);
    expect(
      (await payme('CheckPerformTransaction', { amount: 2_500_000, account })).json().result.allow,
    ).toBe(true);

    const t0 = Date.now();
    const created = (
      await payme('CreateTransaction', { id: 'payme-tx-1', time: t0, amount: 2_500_000, account })
    ).json();
    expect(created.result.state).toBe(1);
    const again = (
      await payme('CreateTransaction', { id: 'payme-tx-1', time: t0, amount: 2_500_000, account })
    ).json();
    expect(again.result).toEqual(created.result);
    expect(
      (
        await payme('CreateTransaction', { id: 'payme-tx-2', time: t0, amount: 2_500_000, account })
      ).json().error.code,
    ).toBe(-31052);
    expect((await payme('CheckTransaction', { id: 'payme-tx-1' })).json().result).toMatchObject({
      state: 1,
      perform_time: 0,
      cancel_time: 0,
      reason: null,
    });

    const perf = (await payme('PerformTransaction', { id: 'payme-tx-1' })).json();
    expect(perf.result.state).toBe(2);
    expect(perf.result.perform_time).toBeGreaterThan(0);
    expect((await payme('PerformTransaction', { id: 'payme-tx-1' })).json().result).toEqual(
      perf.result,
    );

    const payment = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
    expect(payment.status).toBe('succeeded');
    const sub = await prisma.subscription.findUniqueOrThrow({
      where: { id: payment.subscriptionId! },
    });
    expect(sub.status).toBe('active');
    expect(sub.currentPeriodEnd!.getTime()).toBeGreaterThan(Date.now() + 27 * DAY);
    expect(
      await prisma.subscriptionMember.count({
        where: { subscriptionId: sub.id, userId: u.id, role: 'owner', status: 'active' },
      }),
    ).toBe(1);
    expect(
      (await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).premiumUntil,
    ).not.toBeNull();
    expect(await prisma.revenueRecognition.count({ where: { paymentId } })).toBeGreaterThanOrEqual(
      1,
    );
    const rr = await prisma.revenueRecognition.aggregate({
      where: { paymentId },
      _sum: { grossMinor: true },
    });
    expect(rr._sum.grossMinor).toBe(2_500_000n);
    const ent = (
      await http({ method: 'GET', url: '/billing/entitlement', headers: bearer(u.at) })
    ).json();
    expect(ent).toMatchObject({
      premium: true,
      source: 'subscription',
      planCode: 'individual',
      adFree: true,
    });
    const status = (
      await http({ method: 'GET', url: `/billing/payments/${paymentId}`, headers: bearer(u.at) })
    ).json();
    expect(status).toMatchObject({ status: 'succeeded', kind: 'new', planCode: 'individual' });

    // Fiskal chek: Payme SetFiscalData
    const fiscal = await payme('SetFiscalData', {
      id: 'payme-tx-1',
      type: 'PERFORM',
      fiscal_data: {
        receipt_id: 101,
        status_code: 0,
        terminal_id: 'EP000000000025',
        fiscal_sign: '123456789012',
        qr_code_url: 'https://ofd.soliq.uz/check?t=EP000000000025&r=101',
        date: '20261222143000',
      },
    });
    expect(fiscal.json().result.success).toBe(true);
    const receipt = await prisma.fiscalReceipt.findFirstOrThrow({
      where: { paymentId, type: 'sale' },
    });
    expect(receipt).toMatchObject({ status: 'issued', fiscalSign: '123456789012' });

    const st = (await payme('GetStatement', { from: t0 - 1000, to: Date.now() + 1000 })).json();
    expect(st.result.transactions).toHaveLength(1);
    expect(st.result.transactions[0]).toMatchObject({
      id: 'payme-tx-1',
      amount: 2_500_000,
      account: { order_id: ref },
      state: 2,
    });

    // Perform'dan keyin bekor (qaytarish): obuna darhol tugaydi
    const cancel = (await payme('CancelTransaction', { id: 'payme-tx-1', reason: 5 })).json();
    expect(cancel.result.state).toBe(-2);
    expect(
      (await payme('CancelTransaction', { id: 'payme-tx-1', reason: 5 })).json().result,
    ).toEqual(cancel.result);
    expect((await payme('PerformTransaction', { id: 'payme-tx-1' })).json().error.code).toBe(
      -31008,
    );
    expect((await payme('CheckTransaction', { id: 'payme-tx-1' })).json().result).toMatchObject({
      state: -2,
      reason: 5,
    });
    const refunded = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
    expect(refunded).toMatchObject({ status: 'refunded', refundedMinor: 2_500_000n });
    expect(
      await prisma.refund.count({ where: { paymentId, status: 'succeeded', provider: 'payme' } }),
    ).toBe(1);
    expect(await prisma.fiscalReceipt.count({ where: { paymentId, type: 'refund' } })).toBe(1);
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id: sub.id } })).status).toBe(
      'canceled',
    );
    expect(
      (await http({ method: 'GET', url: '/billing/entitlement', headers: bearer(u.at) })).json()
        .premium,
    ).toBe(false);
    expect(await prisma.paymentEvent.count({ where: { provider: 'payme' } })).toBeGreaterThan(5);
  });

  it('Payme: 12 soatlik timeout — perform -31008, tranzaksiya sabab 4 bilan bekor', async () => {
    const u = await login();
    const { paymentId } = (
      await checkout(u.at, { planPriceId: prices['individual.month'], provider: 'payme' })
    ).json();
    const account = { order_id: await orderRefOf(paymentId) };
    expect(
      (
        await payme('CreateTransaction', {
          id: 'payme-tx-timeout',
          time: Date.now(),
          amount: 2_500_000,
          account,
        })
      ).json().result.state,
    ).toBe(1);
    await prisma.paymentProviderTransaction.update({
      where: {
        provider_providerTransactionId: {
          provider: 'payme',
          providerTransactionId: 'payme-tx-timeout',
        },
      },
      data: { createTime: new Date(Date.now() - 13 * 3_600_000) },
    });
    expect((await payme('PerformTransaction', { id: 'payme-tx-timeout' })).json().error.code).toBe(
      -31008,
    );
    expect(
      (await payme('CheckTransaction', { id: 'payme-tx-timeout' })).json().result,
    ).toMatchObject({ state: -1, reason: 4 });
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } })).status).toBe(
      'canceled',
    );
    // Eski `time` bilan yangi tranzaksiya ham rad etiladi
    expect(
      (
        await payme('CreateTransaction', {
          id: 'payme-tx-old',
          time: Date.now() - 13 * 3_600_000,
          amount: 2_500_000,
          account,
        })
      ).json().error.code,
    ).toBe(-31008);
  });

  // ------------------------------------------------------------------ Click
  const clickSign = (p: Record<string, string>, action: 0 | 1) =>
    createHash('md5')
      .update(
        [
          p.click_trans_id,
          p.service_id,
          'click-secret-key',
          p.merchant_trans_id,
          ...(action === 1 ? [p.merchant_prepare_id] : []),
          p.amount,
          p.action,
          p.sign_time,
        ].join(''),
      )
      .digest('hex');
  const form = (p: Record<string, string>) => new URLSearchParams(p).toString();
  const clickCall = (
    step: 'prepare' | 'complete',
    p: Record<string, string>,
    remoteAddress = CLICK_IP,
  ) =>
    http({
      method: 'POST',
      url: `/billing/webhooks/click/${step}`,
      payload: form(p),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      remoteAddress,
    });

  function clickParams(
    ref: string,
    transId: string,
    action: 0 | 1,
    extra: Record<string, string> = {},
  ) {
    const p: Record<string, string> = {
      click_trans_id: transId,
      service_id: '12345',
      click_paydoc_id: `9${transId}`,
      merchant_trans_id: ref,
      amount: '25000.00',
      action: String(action),
      error: '0',
      error_note: 'Success',
      sign_time: '2026-12-22 14:30:00',
      ...extra,
    };
    p.sign_string = clickSign(p, action);
    return p;
  }

  it("Click: prepare/complete, noto'g'ri imzo, takroriy complete, IP ro'yxati", async () => {
    const u = await login();
    const co = (
      await checkout(u.at, { planPriceId: prices['individual.month'], provider: 'click' })
    ).json();
    const ref = await orderRefOf(co.paymentId);
    const url = new URL(co.redirectUrl);
    expect(url.host).toBe('my.click.uz');
    expect(url.searchParams.get('transaction_param')).toBe(ref);
    expect(url.searchParams.get('amount')).toBe('25000.00');

    const bad = clickParams(ref, '7001', 0);
    bad.sign_string = 'deadbeef'.repeat(4);
    expect((await clickCall('prepare', bad)).json().error).toBe(-1);
    expect(
      (await clickCall('prepare', clickParams(ref, '7001', 0), '192.0.2.5')).json().error,
    ).toBe(-8);
    expect(
      (await clickCall('prepare', clickParams(ref, '7001', 0, { amount: '100.00' }))).json().error,
    ).toBe(-2);
    expect(
      (await clickCall('prepare', clickParams('1111111111111111', '7001', 0))).json().error,
    ).toBe(-5);
    expect(
      (await clickCall('prepare', clickParams(ref, '7001', 0, { action: '1' }))).json().error,
    ).toBe(-3);

    const prep = (await clickCall('prepare', clickParams(ref, '7001', 0))).json();
    expect(prep.error).toBe(0);
    expect(prep.merchant_prepare_id).toBeGreaterThan(0);
    const mpid = String(prep.merchant_prepare_id);
    expect(
      (await clickCall('prepare', clickParams(ref, '7001', 0))).json().merchant_prepare_id,
    ).toBe(prep.merchant_prepare_id);

    const badComplete = clickParams(ref, '7001', 1, { merchant_prepare_id: mpid });
    badComplete.sign_string = '0'.repeat(32);
    expect((await clickCall('complete', badComplete)).json().error).toBe(-1);
    expect(
      (
        await clickCall('complete', clickParams(ref, '7001', 1, { merchant_prepare_id: '999' }))
      ).json().error,
    ).toBe(-6);

    const done = (
      await clickCall('complete', clickParams(ref, '7001', 1, { merchant_prepare_id: mpid }))
    ).json();
    expect(done).toMatchObject({ error: 0, merchant_confirm_id: prep.merchant_prepare_id });
    expect(
      (
        await clickCall('complete', clickParams(ref, '7001', 1, { merchant_prepare_id: mpid }))
      ).json().error,
    ).toBe(-4);
    const p = await prisma.payment.findUniqueOrThrow({ where: { id: co.paymentId } });
    expect(p).toMatchObject({ status: 'succeeded', providerTransactionId: '7001' });
    expect(
      (await http({ method: 'GET', url: '/billing/entitlement', headers: bearer(u.at) })).json()
        .premium,
    ).toBe(true);
    expect(
      await prisma.paymentEvent.count({ where: { provider: 'click', signatureValid: false } }),
    ).toBeGreaterThanOrEqual(2);

    // Ikkinchi checkout — allaqachon Premium
    const second = await checkout(u.at, { planPriceId: prices['family.month'], provider: 'click' });
    expect(second.statusCode).toBe(409);
    expect(second.json().code).toBe('ALREADY_PREMIUM');
  });

  it("Click: complete xato bilan (mablag' yetarli emas) — to'lov failed, obuna yopiladi", async () => {
    const u = await login();
    const co = (
      await checkout(u.at, { planPriceId: prices['individual.month'], provider: 'click' })
    ).json();
    const ref = await orderRefOf(co.paymentId);
    const prep = (await clickCall('prepare', clickParams(ref, '7002', 0))).json();
    const r = (
      await clickCall(
        'complete',
        clickParams(ref, '7002', 1, {
          merchant_prepare_id: String(prep.merchant_prepare_id),
          error: '-5017',
          error_note: 'Insufficient funds',
        }),
      )
    ).json();
    expect(r.error).toBe(-9);
    const p = await prisma.payment.findUniqueOrThrow({ where: { id: co.paymentId } });
    expect(p).toMatchObject({ status: 'failed', failureCode: 'click_-5017' });
    expect(
      (await prisma.subscription.findUniqueOrThrow({ where: { id: p.subscriptionId! } })).status,
    ).toBe('canceled');
    // Endi qayta checkout qilish mumkin
    expect(
      (await checkout(u.at, { planPriceId: prices['individual.month'], provider: 'click' }))
        .statusCode,
    ).toBe(200);
  });

  // ------------------------------------------------------------------ Uzum
  it('Uzum: auth/HMAC, check → create → confirm → status → reverse', async () => {
    const u = await login();
    const co = (
      await checkout(u.at, { planPriceId: prices['individual.month'], provider: 'uzum' })
    ).json();
    const ref = await orderRefOf(co.paymentId);
    expect(new URL(co.redirectUrl).searchParams.get('orderId')).toBe(ref);
    const call = (
      method: string,
      body: Record<string, unknown>,
      headers: Record<string, string> = uzumAuth,
      sign = true,
    ) => {
      const raw = JSON.stringify(body);
      const sig = createHmac('sha256', 'uzum-hmac-secret').update(raw).digest('hex');
      return http({
        method: 'POST',
        url: `/billing/webhooks/uzum/${method}`,
        payload: raw,
        headers: {
          'content-type': 'application/json',
          ...headers,
          ...(sign ? { 'x-signature': sig } : {}),
        },
        remoteAddress: UZUM_IP,
      });
    };
    const base = { serviceId: 777, timestamp: Date.now() };
    const noAuth = await call('check', { ...base, params: { orderId: ref } }, {});
    expect(noAuth.statusCode).toBe(401);
    expect(noAuth.json().errorCode).toBe(10001);
    expect(
      (await call('check', { ...base, params: { orderId: ref } }, uzumAuth, false)).statusCode,
    ).toBe(401);
    expect(
      (await call('check', { ...base, serviceId: 1, params: { orderId: ref } })).json().errorCode,
    ).toBe(10006);

    const check = await call('check', { ...base, params: { orderId: ref } });
    expect(check.statusCode).toBe(200);
    expect(check.json().status).toBe('OK');
    expect(
      (
        await call('create', { ...base, transId: 'uz-1', amount: 1, params: { orderId: ref } })
      ).json().errorCode,
    ).toBe(10011);
    const create = await call('create', {
      ...base,
      transId: 'uz-1',
      amount: 2_500_000,
      params: { orderId: ref },
    });
    expect(create.json()).toMatchObject({ status: 'CREATED', transId: 'uz-1' });
    expect(
      (
        await call('create', {
          ...base,
          transId: 'uz-1',
          amount: 2_500_000,
          params: { orderId: ref },
        })
      ).json().errorCode,
    ).toBe(10010);
    const confirm = await call('confirm', { ...base, transId: 'uz-1', paymentSource: 'UZCARD' });
    expect(confirm.json().status).toBe('CONFIRMED');
    expect((await call('confirm', { ...base, transId: 'uz-1' })).json().errorCode).toBe(10016);
    expect((await call('status', { ...base, transId: 'uz-1' })).json().status).toBe('CONFIRMED');
    expect(
      (await http({ method: 'GET', url: '/billing/entitlement', headers: bearer(u.at) })).json()
        .premium,
    ).toBe(true);

    const reverse = await call('reverse', { ...base, transId: 'uz-1' });
    expect(reverse.json().status).toBe('REVERSED');
    expect((await call('reverse', { ...base, transId: 'uz-1' })).json().errorCode).toBe(10018);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: co.paymentId } })).status).toBe(
      'refunded',
    );
    expect(
      (await http({ method: 'GET', url: '/billing/entitlement', headers: bearer(u.at) })).json()
        .premium,
    ).toBe(false);
  });

  // ------------------------------------------------------------------ Octo (xalqaro kartalar)
  it('Octo: prepare_payment, callback imzosi va server-server holat tekshiruvi', async () => {
    const original = BillingHttp.fetchImpl;
    let octoStatus = 'created';
    let statusExtra: Record<string, unknown> = { total_sum: 25000 };
    let uuid = '';
    BillingHttp.fetchImpl = (async (url: string, init: { body?: string }) => {
      const body = JSON.parse(init.body ?? '{}');
      expect(body.octo_secret).toBe('octo-secret');
      uuid ||= `octo-uuid-${body.shop_transaction_id}`;
      const res = body.total_sum
        ? {
            error: 0,
            data: {
              shop_transaction_id: body.shop_transaction_id,
              octo_payment_UUID: uuid,
              status: 'created',
              octo_pay_url: `https://pay2.octo.uz/pay/${uuid}`,
            },
          }
        : {
            error: 0,
            data: {
              shop_transaction_id: body.shop_transaction_id,
              octo_payment_UUID: uuid,
              status: octoStatus,
              ...statusExtra,
            },
          };
      expect(String(url)).toMatch(/secure\.octo\.uz\/prepare_payment$/);
      return new Response(JSON.stringify(res), { status: 200 });
    }) as typeof fetch;
    try {
      const u = await login();
      const co = (
        await checkout(u.at, { planPriceId: prices['individual.month'], provider: 'card' })
      ).json();
      expect(co.redirectUrl).toMatch(/^https:\/\/pay2\.octo\.uz\/pay\//);
      const ref = await orderRefOf(co.paymentId);
      const sign = (status: string) =>
        createHash('sha1').update(`octo-unique-key${uuid}${status}`).digest('hex').toUpperCase();
      const bad = await http({
        method: 'POST',
        url: '/billing/webhooks/octo',
        payload: {
          octo_payment_UUID: uuid,
          shop_transaction_id: ref,
          status: 'succeeded',
          signature: 'X',
        },
        remoteAddress: OCTO_IP,
      });
      expect(bad.statusCode).toBe(403);
      // Imzo to'g'ri, lekin Octo hali "created" deydi — callback'ga ishonilmaydi
      const early = await http({
        method: 'POST',
        url: '/billing/webhooks/octo',
        payload: {
          octo_payment_UUID: uuid,
          shop_transaction_id: ref,
          status: 'succeeded',
          signature: sign('succeeded'),
        },
        remoteAddress: OCTO_IP,
      });
      expect(early.statusCode).toBe(200);
      expect((await prisma.payment.findUniqueOrThrow({ where: { id: co.paymentId } })).status).toBe(
        'pending',
      );
      octoStatus = 'succeeded';
      // SEC2-N02: server-server javobida summa yo'q → fail-closed; summa/valyuta mos emas → 409
      for (const [extra, code] of [
        [{}, 'amount_unverified'],
        [{ total_sum: 1000 }, 'amount_mismatch'],
        [{ total_sum: 25000, currency: 'USD' }, 'currency_mismatch'],
      ] as const) {
        statusExtra = extra;
        const r = await http({
          method: 'POST',
          url: '/billing/webhooks/octo',
          payload: {
            octo_payment_UUID: uuid,
            shop_transaction_id: ref,
            status: 'succeeded',
            signature: sign('succeeded'),
            total_sum: 25000,
          },
          remoteAddress: OCTO_IP,
        });
        expect({ code, status: r.statusCode, body: r.json().error }).toEqual({
          code,
          status: 409,
          body: code,
        });
        expect(
          (await prisma.payment.findUniqueOrThrow({ where: { id: co.paymentId } })).status,
        ).toBe('pending');
      }
      statusExtra = { total_sum: '25000.00', currency: 'UZS' };
      const ok = await http({
        method: 'POST',
        url: '/billing/webhooks/octo',
        payload: {
          octo_payment_UUID: uuid,
          shop_transaction_id: ref,
          status: 'succeeded',
          signature: sign('succeeded'),
        },
        remoteAddress: OCTO_IP,
      });
      expect(ok.statusCode).toBe(200);
      expect((await prisma.payment.findUniqueOrThrow({ where: { id: co.paymentId } })).status).toBe(
        'succeeded',
      );
      expect(
        (await http({ method: 'GET', url: '/billing/entitlement', headers: bearer(u.at) })).json()
          .premium,
      ).toBe(true);
    } finally {
      BillingHttp.fetchImpl = original;
    }
  });

  // ------------------------------------------------------------------ Idempotentlik, IDOR
  it("checkout idempotentligi va boshqa foydalanuvchi to'lovi (IDOR) 404", async () => {
    const u = await login();
    const other = await login();
    const body = { planPriceId: prices['individual.month'], provider: 'payme' };
    const a = await checkout(u.at, body, { 'idempotency-key': 'checkout-key-0001' });
    const b = await checkout(u.at, body, { 'idempotency-key': 'checkout-key-0001' });
    expect(a.statusCode).toBe(200);
    expect(b.json().paymentId).toBe(a.json().paymentId);
    const c = await checkout(
      u.at,
      { ...body, provider: 'click' },
      { 'idempotency-key': 'checkout-key-0001' },
    );
    expect(c.statusCode).toBe(422);
    expect(c.json().code).toBe('IDEMPOTENCY_CONFLICT');
    const idor = await http({
      method: 'GET',
      url: `/billing/payments/${a.json().paymentId}`,
      headers: bearer(other.at),
    });
    expect(idor.statusCode).toBe(404);
    const list = (
      await http({ method: 'GET', url: '/billing/payments?limit=5', headers: bearer(other.at) })
    ).json();
    expect(list.items).toHaveLength(0);
  });

  // ------------------------------------------------------------------ Sinov, promo
  it('sinov muddati bir marta; promo: free_period darhol faollashadi, limit poygasi', async () => {
    const u = await login();
    const trial = await checkout(u.at, { planPriceId: prices['duo.month'], provider: 'payme' });
    expect(trial.json()).toMatchObject({ kind: 'activated', reason: 'trial', status: 'trialing' });
    const me = (await http({ method: 'GET', url: '/billing/me', headers: bearer(u.at) })).json();
    expect(me.subscription).toMatchObject({
      status: 'trialing',
      role: 'owner',
      plan: { code: 'duo' },
    });
    expect(me.trialAvailable).toBe(false);

    await prisma.promoCode.create({
      data: { code: 'ONLYONE', type: 'percent_off', percentOffBps: 5000, maxRedemptions: 1 },
    });
    const [x, y] = await Promise.all([login(), login()]);
    const results = await Promise.all(
      [x, y].map((v) =>
        checkout(v.at, {
          planPriceId: prices['individual.month'],
          provider: 'click',
          promoCode: 'onlyone',
        }),
      ),
    );
    const codes = results.map((r) => r.statusCode).sort();
    expect(codes).toEqual([200, 409]);
    expect(results.find((r) => r.statusCode === 409)!.json().code).toBe('PROMO_EXHAUSTED');
    const okRes = results.find((r) => r.statusCode === 200)!.json();
    expect(okRes.amountMinor).toBe(1_250_000);
    expect(
      (await prisma.promoCode.findUniqueOrThrow({ where: { code: 'ONLYONE' } })).redeemedCount,
    ).toBe(1);
    // Bekor qilingan to'lov promo band qilishni bo'shatadi
    const app2 = app.get(RenewalService);
    await prisma.payment.update({
      where: { id: okRes.paymentId },
      data: {
        createdAt: new Date(Date.now() - 2 * DAY),
        metadata: {
          kind: 'new',
          planPriceId: prices['individual.month'],
          returnTo: 'web',
          extraDays: 0,
          expiresAt: new Date(Date.now() - DAY).toISOString(),
        },
      },
    });
    expect(await app2.expirePending()).toBeGreaterThanOrEqual(1);
    expect(
      (await prisma.promoCode.findUniqueOrThrow({ where: { code: 'ONLYONE' } })).redeemedCount,
    ).toBe(0);

    const validate = await http({
      method: 'POST',
      url: '/billing/promo/validate',
      headers: bearer(x.at),
      payload: { code: 'NOPE', planPriceId: prices['individual.month'] },
    });
    expect(validate.json()).toMatchObject({ valid: false, reason: 'not_found' });

    // SEC2-N03: "faqat birinchi marta" — bir foydalanuvchining parallel ikki checkout'i (ikki xil kod) → bittasi
    await prisma.promoCode.createMany({
      data: [
        { code: 'FIRSTA', type: 'percent_off', percentOffBps: 5000, firstTimeOnly: true },
        { code: 'FIRSTB', type: 'percent_off', percentOffBps: 4000, firstTimeOnly: true },
      ],
    });
    const ft = await login();
    const ftRes = await Promise.all(
      ['FIRSTA', 'FIRSTB'].map((code) =>
        checkout(ft.at, {
          planPriceId: prices['individual.month'],
          provider: 'click',
          promoCode: code,
        }),
      ),
    );
    expect(ftRes.map((r) => r.statusCode).sort()).toEqual([200, 400]);
    expect(ftRes.find((r) => r.statusCode === 400)!.json()).toMatchObject({
      code: 'PROMO_INVALID',
      details: { reason: 'first_time_only' },
    });
    expect(await prisma.promoRedemption.count({ where: { userId: ft.id } })).toBe(1);
  });

  // ------------------------------------------------------------------ Oila
  it('oila: taklif, qabul, bitta faol Premium, IDOR, chiqarish', async () => {
    await prisma.promoCode.create({
      data: { code: 'FAMFREE', type: 'free_period', freePeriodDays: 30 },
    });
    const owner = await login();
    const act = await checkout(owner.at, {
      planPriceId: prices['family.month'],
      provider: 'payme',
      promoCode: 'FAMFREE',
    });
    expect(act.json()).toMatchObject({ kind: 'activated', reason: 'promo', status: 'active' });

    const inv = await http({
      method: 'POST',
      url: '/billing/subscription/members',
      headers: bearer(owner.at),
      payload: {},
    });
    expect(inv.statusCode).toBe(200);
    const { inviteToken, memberId } = inv.json();
    const member = await login();
    const preview = await http({
      method: 'GET',
      url: `/billing/invites/${inviteToken}`,
      headers: bearer(member.at),
    });
    expect(preview.json()).toMatchObject({ planCode: 'family' });
    const accept = await http({
      method: 'POST',
      url: '/billing/invites/accept',
      headers: bearer(member.at),
      payload: { token: inviteToken },
    });
    expect(accept.statusCode).toBe(200);
    expect(accept.json()).toMatchObject({ role: 'member', plan: { code: 'family' } });
    expect(
      (
        await http({ method: 'GET', url: '/billing/entitlement', headers: bearer(member.at) })
      ).json(),
    ).toMatchObject({ premium: true, source: 'family' });
    // Token bir martalik
    expect(
      (
        await http({
          method: 'POST',
          url: '/billing/invites/accept',
          headers: bearer(member.at),
          payload: { token: inviteToken },
        })
      ).statusCode,
    ).toBe(404);
    // A'zo o'zi checkout qila olmaydi (bitta faol Premium)
    expect(
      (
        await checkout(member.at, { planPriceId: prices['individual.month'], provider: 'payme' })
      ).json().code,
    ).toBe('ALREADY_PREMIUM');
    // A'zo obunani boshqara olmaydi
    expect(
      (
        await http({
          method: 'POST',
          url: '/billing/subscription/members',
          headers: bearer(member.at),
          payload: {},
        })
      ).json().code,
    ).toBe('NOT_SUBSCRIPTION_OWNER');

    // Boshqa obuna egasi (o'z individual obunasi bilan) taklifni qabul qila olmaydi
    const inv2 = (
      await http({
        method: 'POST',
        url: '/billing/subscription/members',
        headers: bearer(owner.at),
        payload: {},
      })
    ).json();
    const premiumUser = await login();
    await prisma.promoCode.create({
      data: { code: 'INDFREE', type: 'free_period', freePeriodDays: 10, maxRedemptions: 5 },
    });
    expect(
      (
        await checkout(premiumUser.at, {
          planPriceId: prices['individual.month'],
          provider: 'payme',
          promoCode: 'INDFREE',
        })
      ).json().kind,
    ).toBe('activated');
    const denied = await http({
      method: 'POST',
      url: '/billing/invites/accept',
      headers: bearer(premiumUser.at),
      payload: { token: inv2.inviteToken },
    });
    expect(denied.statusCode).toBe(409);
    expect(denied.json().code).toBe('ALREADY_PREMIUM');
    // DB kafolati: ikkinchi faol a'zolik partial unique bilan rad etiladi
    const famSub = await prisma.subscription.findFirstOrThrow({
      where: { userId: owner.id, status: 'active' },
    });
    await expect(
      prisma.subscriptionMember.create({
        data: {
          subscriptionId: famSub.id,
          userId: premiumUser.id,
          role: 'member',
          status: 'active',
        },
      }),
    ).rejects.toThrow();

    // IDOR: begona egasi a'zoni o'chira olmaydi
    const idor = await http({
      method: 'DELETE',
      url: `/billing/subscription/members/${memberId}`,
      headers: bearer(premiumUser.at),
    });
    expect(idor.statusCode).toBe(404);
    // Egasi chiqaradi → a'zo Premium emas
    const rm = await http({
      method: 'DELETE',
      url: `/billing/subscription/members/${memberId}`,
      headers: bearer(owner.at),
    });
    expect(rm.statusCode).toBe(200);
    expect(
      (
        await http({ method: 'GET', url: '/billing/entitlement', headers: bearer(member.at) })
      ).json().premium,
    ).toBe(false);
    // Egasini chiqarib bo'lmaydi
    const ownerRow = await prisma.subscriptionMember.findFirstOrThrow({
      where: { subscriptionId: famSub.id, role: 'owner' },
    });
    expect(
      (
        await http({
          method: 'DELETE',
          url: `/billing/subscription/members/${ownerRow.id}`,
          headers: bearer(owner.at),
        })
      ).statusCode,
    ).toBe(404);
  });

  // ------------------------------------------------------------------ Uzaytirish va imtiyoz
  async function seedActive(opts: {
    provider: 'click' | 'payme';
    endInMs: number;
    withCard: boolean;
  }) {
    const user = await prisma.user.create({ data: { displayName: `renew-${++n}` } });
    const price = await prisma.planPrice.findUniqueOrThrow({
      where: { id: prices['individual.month'] },
    });
    const enc = app.get(FieldEncryptionService);
    const pm = opts.withCard
      ? await prisma.paymentMethod.create({
          data: {
            userId: user.id,
            provider: opts.provider,
            providerTokenEnc: enc.encrypt('card-token-xyz', user.id),
            brand: 'uzcard',
            last4: '1234',
            isDefault: true,
          },
        })
      : null;
    const now = Date.now();
    const sub = await prisma.subscription.create({
      data: {
        userId: user.id,
        planId: price.planId,
        planPriceId: price.id,
        status: 'active',
        provider: opts.provider,
        paymentMethodId: pm?.id,
        autoRenew: Boolean(pm),
        currentPeriodStart: new Date(now - 30 * DAY + opts.endInMs),
        currentPeriodEnd: new Date(now + opts.endInMs),
      },
    });
    await prisma.subscriptionMember.create({
      data: {
        subscriptionId: sub.id,
        userId: user.id,
        role: 'owner',
        status: 'active',
        joinedAt: new Date(),
      },
    });
    return { user, sub };
  }

  it('uzaytirish: saqlangan karta bilan avtomatik yechish (idempotent)', async () => {
    const calls: string[] = [];
    const fake: PaymentProviderAdapter = {
      provider: 'click',
      isConfigured: () => true,
      createRedirect: async () => 'https://example.invalid',
      chargeSaved: async (payment, token) => {
        calls.push(`${payment.orderRef}:${token}`);
        return { status: 'succeeded', providerTransactionId: `click-auto-${payment.orderRef}` };
      },
    };
    const realClick = registry.get('click')!;
    registry.override('click', fake);
    try {
      const { sub, user } = await seedActive({
        provider: 'click',
        endInMs: 3_600_000,
        withCard: true,
      });
      const r1 = await renewal.sweep();
      expect(r1.charged).toBeGreaterThanOrEqual(1);
      expect(calls.filter((c) => c.endsWith(':card-token-xyz'))).toHaveLength(1);
      const after1 = await prisma.subscription.findUniqueOrThrow({ where: { id: sub.id } });
      expect(after1.currentPeriodEnd!.getTime()).toBeGreaterThan(Date.now() + 27 * DAY);
      expect(after1.status).toBe('active');
      await renewal.sweep();
      expect(
        await prisma.payment.count({ where: { subscriptionId: sub.id, status: 'succeeded' } }),
      ).toBe(1);
      expect((await entitlements.getEntitlement(user.id)).premium).toBe(true);
      // Job kontrakti orqali ham
      const job = await app.get(BillingJobsService).run('billing.sweep', {});
      expect(job.processed).toBeGreaterThanOrEqual(0);
    } finally {
      registry.override('click', realClick);
    }
  });

  it('uzaytirish muvaffaqiyatsiz → past_due (imtiyoz) → grace tugadi → expired', async () => {
    const fake: PaymentProviderAdapter = {
      provider: 'click',
      isConfigured: () => true,
      createRedirect: async () => 'https://example.invalid',
      chargeSaved: async () => ({
        status: 'failed',
        failureCode: 'click_-5017',
        failureMessage: 'Insufficient funds',
      }),
    };
    const realClick = registry.get('click')!;
    registry.override('click', fake);
    try {
      const { sub, user } = await seedActive({
        provider: 'click',
        endInMs: -60_000,
        withCard: true,
      });
      await renewal.sweep();
      const pd = await prisma.subscription.findUniqueOrThrow({ where: { id: sub.id } });
      expect(pd.status).toBe('past_due');
      expect(pd.graceUntil!.getTime()).toBeGreaterThan(Date.now() + 2 * DAY);
      expect(
        await prisma.payment.count({ where: { subscriptionId: sub.id, status: 'failed' } }),
      ).toBe(1);
      const ent = await entitlements.getEntitlement(user.id);
      expect(ent).toMatchObject({ premium: true, status: 'past_due' });
      expect(
        await prisma.notification.count({
          where: { userId: user.id, titleKey: 'notifications.billing.payment_failed' },
        }),
      ).toBe(1);
      // Qayta urinish vaqti kelmagan — yangi to'lov yo'q
      await renewal.sweep();
      expect(await prisma.payment.count({ where: { subscriptionId: sub.id } })).toBe(1);
      // Imtiyoz tugadi
      await renewal.sweep(new Date(Date.now() + 4 * DAY));
      const ex = await prisma.subscription.findUniqueOrThrow({ where: { id: sub.id } });
      expect(ex.status).toBe('expired');
      expect((await entitlements.getEntitlement(user.id)).premium).toBe(false);
      expect(
        (await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).premiumUntil,
      ).toBeNull();
    } finally {
      registry.override('click', realClick);
    }
  });

  it("karta yo'q: eslatma, qo'lda uzaytirish (renew) va davr oxirida bekor qilish", async () => {
    const u = await login();
    await prisma.promoCode.create({
      data: { code: 'SHORT', type: 'free_period', freePeriodDays: 2 },
    });
    expect(
      (
        await checkout(u.at, {
          planPriceId: prices['individual.month'],
          provider: 'payme',
          promoCode: 'SHORT',
        })
      ).json().kind,
    ).toBe('activated');
    await renewal.sweep();
    expect(
      await prisma.notification.count({
        where: { userId: u.id, titleKey: 'notifications.billing.renewal_reminder' },
      }),
    ).toBe(1);
    await renewal.sweep();
    expect(
      await prisma.notification.count({
        where: { userId: u.id, titleKey: 'notifications.billing.renewal_reminder' },
      }),
    ).toBe(1);

    const renew = await http({
      method: 'POST',
      url: '/billing/subscription/renew',
      headers: bearer(u.at),
      payload: { provider: 'click' },
    });
    expect(renew.statusCode).toBe(200);
    const ref = await orderRefOf(renew.json().paymentId);
    const prep = (await clickCall('prepare', clickParams(ref, '7100', 0))).json();
    expect(prep.error).toBe(0);
    const sub0 = await prisma.subscription.findFirstOrThrow({
      where: { userId: u.id, status: 'active' },
    });
    expect(
      (
        await clickCall(
          'complete',
          clickParams(ref, '7100', 1, { merchant_prepare_id: String(prep.merchant_prepare_id) }),
        )
      ).json().error,
    ).toBe(0);
    const sub1 = await prisma.subscription.findUniqueOrThrow({ where: { id: sub0.id } });
    // Yangi davr eski davr oxiridan boshlanadi
    expect(sub1.currentPeriodStart!.getTime()).toBe(sub0.currentPeriodEnd!.getTime());

    // Davr oxirida bekor qilish
    const c = await http({
      method: 'POST',
      url: '/billing/subscription/cancel',
      headers: bearer(u.at),
      payload: { reason: 'test' },
    });
    expect(c.json()).toMatchObject({ cancelAtPeriodEnd: true, autoRenew: false });
    const r = await http({
      method: 'POST',
      url: '/billing/subscription/resume',
      headers: bearer(u.at),
    });
    expect(r.json().cancelAtPeriodEnd).toBe(false);
    await http({
      method: 'POST',
      url: '/billing/subscription/cancel',
      headers: bearer(u.at),
      payload: {},
    });
    await renewal.sweep(new Date(sub1.currentPeriodEnd!.getTime() + 1000));
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id: sub0.id } })).status).toBe(
      'canceled',
    );
  });

  it("tarif almashtirish: arzonroq (oy→yil) davr oxiriga rejalashtiriladi, upgrade proratsiya bilan to'lov", async () => {
    const u = await login();
    const co = (
      await checkout(u.at, { planPriceId: prices['individual.month'], provider: 'click' })
    ).json();
    const ref = await orderRefOf(co.paymentId);
    const prep = (await clickCall('prepare', clickParams(ref, '7200', 0))).json();
    expect(
      (
        await clickCall(
          'complete',
          clickParams(ref, '7200', 1, { merchant_prepare_id: String(prep.merchant_prepare_id) }),
        )
      ).json().error,
    ).toBe(0);
    const same = await http({
      method: 'POST',
      url: '/billing/subscription/change',
      headers: bearer(u.at),
      payload: { planPriceId: prices['individual.month'], provider: 'click' },
    });
    expect(same.json().code).toBe('SAME_PLAN');
    const down = await http({
      method: 'POST',
      url: '/billing/subscription/change',
      headers: bearer(u.at),
      payload: { planPriceId: prices['individual.year'], provider: 'click' },
    });
    expect(down.json().kind).toBe('scheduled');
    expect(
      (await http({ method: 'GET', url: '/billing/me', headers: bearer(u.at) })).json().subscription
        .pendingChange,
    ).toMatchObject({ planCode: 'individual', planPriceId: prices['individual.year'] });
    expect(
      (
        await http({
          method: 'DELETE',
          url: '/billing/subscription/pending-change',
          headers: bearer(u.at),
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (await http({ method: 'GET', url: '/billing/me', headers: bearer(u.at) })).json().subscription
        .pendingChange,
    ).toBeNull();

    const up = await http({
      method: 'POST',
      url: '/billing/subscription/change',
      headers: bearer(u.at),
      payload: { planPriceId: prices['duo.month'], provider: 'click' },
    });
    expect(up.json().kind).toBe('redirect');
    // Kredit ≈ 25 000 so'm (davr deyarli to'liq qolgan) → 35 000 − ~25 000 ≈ 10 000 so'm
    expect(up.json().amountMinor).toBeGreaterThanOrEqual(1_000_000);
    expect(up.json().amountMinor).toBeLessThan(1_010_000);
    const uref = await orderRefOf(up.json().paymentId);
    const amount = (up.json().amountMinor / 100).toFixed(2);
    const p2 = (await clickCall('prepare', clickParams(uref, '7201', 0, { amount }))).json();
    expect(p2.error).toBe(0);
    expect(
      (
        await clickCall(
          'complete',
          clickParams(uref, '7201', 1, {
            amount,
            merchant_prepare_id: String(p2.merchant_prepare_id),
          }),
        )
      ).json().error,
    ).toBe(0);
    const me = (await http({ method: 'GET', url: '/billing/me', headers: bearer(u.at) })).json();
    expect(me.subscription.plan.code).toBe('duo');
    expect(me.entitlement.planCode).toBe('duo');
  });

  // ------------------------------------------------------------------ Admin
  it('admin: ruxsatsiz 403, billing.refund + 2FA + step-up bilan qaytarish (Click reversal)', async () => {
    const u = await login();
    expect(
      (await http({ method: 'GET', url: '/admin/transactions', headers: bearer(u.at) })).statusCode,
    ).toBe(403);

    // Admin: staff + ruxsatlar + TOTP
    const adminLogin = await login();
    await prisma.userRole.create({ data: { userId: adminLogin.id, role: 'staff' } });
    const role = await prisma.adminRole.create({ data: { code: 'billing-test', name: 'Billing' } });
    for (const code of ['billing.read', 'billing.refund']) {
      const perm = await prisma.permission.upsert({
        where: { code },
        create: { code, group: 'billing' },
        update: {},
      });
      await prisma.rolePermission.create({ data: { adminRoleId: role.id, permissionId: perm.id } });
    }
    await prisma.adminRoleAssignment.create({
      data: { userId: adminLogin.id, adminRoleId: role.id },
    });
    const secret = authenticator.generateSecret(20);
    const factor = await prisma.mfaFactor.create({
      data: { userId: adminLogin.id, type: 'totp', label: 'A', verifiedAt: new Date() },
    });
    await prisma.mfaFactor.update({
      where: { id: factor.id },
      data: { secretEnc: app.get(FieldEncryptionService).encrypt(secret, factor.id) },
    });
    await prisma.user.update({ where: { id: adminLogin.id }, data: { mfaEnabled: true } });
    const v = await http({
      method: 'POST',
      url: '/auth/mfa/verify',
      headers: bearer(adminLogin.at),
      payload: { code: authenticator.generate(secret) },
    });
    expect(v.statusCode).toBe(200);
    const at = v.json().tokens.accessToken as string;
    tokenIp.set(at, ipFor(adminLogin.phone));

    // To'langan Click to'lovi
    const co = (
      await checkout(u.at, { planPriceId: prices['individual.month'], provider: 'click' })
    ).json();
    const ref = await orderRefOf(co.paymentId);
    const prep = (await clickCall('prepare', clickParams(ref, '7300', 0))).json();
    await clickCall(
      'complete',
      clickParams(ref, '7300', 1, { merchant_prepare_id: String(prep.merchant_prepare_id) }),
    );

    const list = await http({
      method: 'GET',
      url: `/admin/transactions?q=${encodeURIComponent(ref)}`,
      headers: bearer(at),
    });
    expect(list.statusCode).toBe(200);
    expect(list.json()[0]).toMatchObject({
      id: co.paymentId,
      rawStatus: 'succeeded',
      providerTxnId: expect.any(String),
    });
    // W35: eski `admin/billing/payments*` marshrutlari olib tashlangan.
    expect(
      (await http({ method: 'GET', url: '/admin/billing/payments', headers: bearer(at) }))
        .statusCode,
    ).toBe(404);
    expect(
      (
        await http({
          method: 'GET',
          url: `/admin/billing/payments/${co.paymentId}`,
          headers: bearer(at),
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/billing/payments/${co.paymentId}/refunds`,
          headers: bearer(at),
          payload: { amountMinor: 1, reason: 'test refund' },
        })
      ).statusCode,
    ).toBe(404);

    const original = BillingHttp.fetchImpl;
    let providerCalls = 0;
    BillingHttp.fetchImpl = (async (
      url: string,
      init: { method?: string; headers?: Record<string, string> },
    ) => {
      providerCalls++;
      await new Promise((r) => setTimeout(r, 150)); // sekin provayder: parallel so'rovlar bir-birini "ko'rmasin"
      expect(init.method).toBe('DELETE');
      expect(String(url)).toContain('/payment/reversal/12345/7300');
      expect(init.headers?.Auth).toMatch(/^999:[0-9a-f]{40}:\d+$/);
      return new Response(
        JSON.stringify({ error_code: 0, error_note: 'Success', payment_id: 7300 }),
        { status: 200 },
      );
    }) as typeof fetch;
    try {
      const tooMuch = await http({
        method: 'POST',
        url: `/admin/payments/${co.paymentId}/refund`,
        headers: bearer(at),
        payload: { amountMinor: '99000000', reason: 'test refund' },
      });
      expect(tooMuch.json().code).toBe('REFUND_AMOUNT_INVALID');
      // SEC2-06: ikki parallel to'liq qaytarish — provayderga faqat bittasi yuboriladi (ortiqcha qaytarish yo'q).
      const [a, b] = await Promise.all(
        [0, 1].map(() =>
          http({
            method: 'POST',
            url: `/admin/payments/${co.paymentId}/refund`,
            headers: bearer(at),
            payload: { amountMinor: '2500000', reason: 'customer request' },
          }),
        ),
      );
      const ok = [a, b].filter((r) => r.statusCode < 300);
      const rejected = [a, b].filter((r) => r.statusCode >= 300);
      expect(ok).toHaveLength(1);
      expect(rejected.map((r) => r.json().code)).toEqual(['REFUND_AMOUNT_INVALID']);
      expect(providerCalls).toBe(1);
      const ref1 = ok[0];
      expect(ref1.json()).toMatchObject({ status: 'succeeded', amountMinor: '2500000' });
    } finally {
      BillingHttp.fetchImpl = original;
    }
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: co.paymentId } })).status).toBe(
      'refunded',
    );
    expect(
      (await http({ method: 'GET', url: '/billing/entitlement', headers: bearer(u.at) })).json()
        .premium,
    ).toBe(false);
    expect(
      await prisma.auditLog.count({ where: { action: 'billing.refund', entityId: co.paymentId } }),
    ).toBe(1);
  });

  // ------------------------------------------------------------------ Saqlash muddati
  it("retention: xom payload'lar muddatdan keyin tozalanadi", async () => {
    const before = await prisma.paymentEvent.count({ where: { NOT: { payload: { equals: {} } } } });
    expect(before).toBeGreaterThan(0);
    await app
      .get(BillingJobsService)
      .run('billing.retention', { now: new Date(Date.now() + 400 * DAY).toISOString() });
    expect(await prisma.paymentEvent.count({ where: { NOT: { payload: { equals: {} } } } })).toBe(
      0,
    );
    expect(await prisma.payment.count({ where: { rawPayload: { not: Prisma.DbNull } } })).toBe(0);
  });
});
