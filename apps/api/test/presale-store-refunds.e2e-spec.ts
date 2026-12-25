/**
 * Erta tinglash — do'kon qaytarishlari (to'liq zanjir, tarmoqsiz):
 * - App Store Server Notifications V2: haqiqiy JWS tekshiruvi (test "Apple Root CA" zanjiri, `APPLE_IAP_ROOT_CA`),
 *   REFUND → xarid `refunded`, kirish yopiladi, to'lov `refunded`, ledger teskari yozuvlari; takror — dublikat;
 *   soxta imzo — 400, xarid o'zgarmaydi;
 * - Google Play RTDN (Pub/Sub push): OIDC JWT (test JWKS) — tokensiz/boshqa auditoriya 401; voided → qaytarish;
 * - worker zaxirasi `pollGoogleVoided` (voidedpurchases) — RTDN kelmagan qaytarishni ushlaydi, idempotent;
 * - sozlanmagan kanal — 503.
 */
import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import { randomBytes, generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { BillingHttp } from '../src/billing/core/http-client';
import { PresaleAccessService } from '../src/presale/presale-access.service';
import { PresaleStoreRefundsService } from '../src/presale/presale-store-refunds.service';
import { PresaleConfig } from '../src/presale/presale.config';
import {
  googleObfuscatedAccountId,
  type GoogleVoidedPurchase,
} from '../src/presale/store/google-play.client';
import { PrismaService } from '../src/prisma/prisma.service';
import { makeUser, setSetting, type TestUser } from './listener-fixtures';
import {
  makeGoogleOidc,
  makePki,
  pubsubPush,
  signAppleNotification,
  signJws,
  signPushToken,
  type Pki,
} from './store-signing';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

const DAY = 86_400_000;
const AUD = 'https://api.zornavo.test/presales/store/google/rtdn';
const PUSH_SA = 'rtdn-push@zornavo.iam.gserviceaccount.com';
const PKG = 'uz.zornavo.app';

describe("Erta tinglash — do'kon qaytarishlari (App Store / Google Play)", () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let prisma: PrismaService;
  let env: Record<string, unknown>;
  let dir: string;
  let pki: Pki;
  const oidc = makeGoogleOidc('kid-e2e');
  const originalFetch = BillingHttp.fetchImpl;
  let iosBuyer: TestUser;
  let androidBuyer: TestUser;
  let lateBuyer: TestUser;
  let presaleId = '';
  /** Google API soxtasi: purchases.products.get javobi va voidedpurchases ro'yxati. */
  let googlePurchase: Record<string, unknown> = {};
  let voided: GoogleVoidedPurchase[] = [];

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    dir = mkdtempSync(join(tmpdir(), 'zn-store-refunds-'));
    pki = makePki(dir);
    await setSetting(app, 'all_free_mode', false);
    await setSetting(app, 'presale_enabled', true);
    await setSetting(app, 'presale_store_products', {
      ios: [{ productId: 'zn.presale.t10', priceUzs: 10_000 }],
      android: [{ productId: 'zn_presale_t10', priceUzs: 10_000 }],
    });
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const sa = JSON.stringify({
      client_email: 'play@zornavo.iam.gserviceaccount.com',
      private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    });
    env = app.get(PresaleConfig).env as Record<string, unknown>;
    Object.assign(env, {
      APPLE_IAP_BUNDLE_ID: PKG,
      APPLE_IAP_ROOT_CA: pki.rootPem,
      APPLE_IAP_ISSUER_ID: '',
      APPLE_IAP_KEY_ID: '',
      APPLE_IAP_PRIVATE_KEY: '',
      GOOGLE_PLAY_PACKAGE_NAME: PKG,
      GOOGLE_PLAY_SERVICE_ACCOUNT_JSON: Buffer.from(sa).toString('base64'),
      GOOGLE_PLAY_RTDN_AUDIENCE: AUD,
      GOOGLE_PLAY_RTDN_PUSH_SERVICE_ACCOUNT: PUSH_SA,
    });
    BillingHttp.fetchImpl = (async (url: string) => {
      const json = (body: unknown) => ({
        ok: true,
        status: 200,
        text: async () => JSON.stringify(body),
        headers: new Headers(),
      });
      if (url === 'https://www.googleapis.com/oauth2/v3/certs') return json(oidc.jwks);
      if (url.startsWith('https://oauth2.googleapis.com/token'))
        return json({ access_token: 'ya29.e2e', expires_in: 3600 });
      if (url.includes('/purchases/voidedpurchases')) return json({ voidedPurchases: voided });
      if (url.endsWith(':acknowledge')) return json({});
      if (url.includes('/purchases/products/')) return json(googlePurchase);
      throw new Error(`kutilmagan so'rov: ${url}`);
    }) as unknown as typeof fetch;

    iosBuyer = await makeUser(app);
    androidBuyer = await makeUser(app);
    lateBuyer = await makeUser(app);
    const s = randomBytes(3).toString('hex');
    const artist = await prisma.artist.create({ data: { slug: `sr-${s}`, name: 'Refund Artist' } });
    const premiereAt = new Date(Date.now() + 5 * DAY);
    const album = await prisma.album.create({
      data: {
        slug: `sr-alb-${s}`,
        title: 'Qaytarish',
        type: 'single',
        status: 'scheduled',
        releaseAt: premiereAt,
        rightsHolderType: 'artist',
        ownerArtistId: artist.id,
        artists: { create: { artistId: artist.id } },
      },
    });
    const p = await prisma.presale.create({
      data: {
        albumId: album.id,
        artistId: artist.id,
        priceMinor: 1_000_000n,
        startsAt: new Date(Date.now() - DAY),
        premiereAt,
        status: 'live',
        rightsWarrantyAcceptedAt: new Date(),
      },
    });
    presaleId = p.id;
  });

  after(async () => {
    BillingHttp.fetchImpl = originalFetch;
    rmSync(dir, { recursive: true, force: true });
    await app.close();
  });

  const appleTx = (userId: string, over: Record<string, unknown> = {}) => ({
    transactionId: 'T-REFUND-1',
    originalTransactionId: 'T-REFUND-1',
    bundleId: PKG,
    productId: 'zn.presale.t10',
    type: 'Consumable',
    appAccountToken: userId,
    environment: 'Production',
    purchaseDate: Date.now(),
    ...over,
  });
  const buyGoogle = async (user: TestUser, orderId: string) => {
    googlePurchase = {
      orderId,
      purchaseState: 0,
      acknowledgementState: 1,
      obfuscatedExternalAccountId: googleObfuscatedAccountId(user.id),
    };
    const r = await http({
      method: 'POST',
      url: `/presales/${presaleId}/store/google`,
      headers: user.headers,
      payload: { productId: 'zn_presale_t10', purchaseToken: `tok-${orderId}-123456` },
    });
    expect(r.statusCode).toBe(200);
    expect(r.json().status).toBe('paid');
  };
  const ledgerOf = async (purchaseId: string) =>
    (
      await prisma.presaleLedgerEntry.findMany({ where: { purchaseId }, orderBy: { type: 'asc' } })
    ).map((l) => [l.type, Number(l.amountMinor)]);

  it('App Store REFUND: haqiqiy JWS → xarid qaytarildi, kirish yopildi, ledger teskari; takror va soxta imzo', async () => {
    const buy = await http({
      method: 'POST',
      url: `/presales/${presaleId}/store/apple`,
      headers: iosBuyer.headers,
      payload: { signedTransaction: signJws(pki, appleTx(iosBuyer.id)) },
    });
    expect(buy.statusCode).toBe(200);
    expect(buy.json().status).toBe('paid');
    const purchase = await prisma.presalePurchase.findFirstOrThrow({
      where: { presaleId, userId: iosBuyer.id },
    });
    expect(await app.get(PresaleAccessService).hasPurchase(iosBuyer.id, presaleId)).toBe(true);

    // Soxta imzo (boshqa root) — 400, hech narsa o'zgarmaydi.
    const otherDir = mkdtempSync(join(tmpdir(), 'zn-store-other-'));
    try {
      const fake = makePki(otherDir);
      const bad = await http({
        method: 'POST',
        url: '/presales/store/apple/notifications',
        payload: {
          signedPayload: signAppleNotification(fake, {
            notificationType: 'REFUND',
            transaction: appleTx(iosBuyer.id, { revocationDate: Date.now() }),
          }),
        },
      });
      expect(bad.statusCode).toBe(400);
      expect(bad.json()).toMatchObject({
        code: 'PRESALE_STORE_VERIFICATION_FAILED',
        details: { reason: 'untrusted_root' },
      });
    } finally {
      rmSync(otherDir, { recursive: true, force: true });
    }
    expect(
      (await prisma.presalePurchase.findUniqueOrThrow({ where: { id: purchase.id } })).status,
    ).toBe('paid');

    // Ahamiyatsiz bildirishnoma (TEST) — 200, e'tiborsiz.
    const test = await http({
      method: 'POST',
      url: '/presales/store/apple/notifications',
      payload: { signedPayload: signAppleNotification(pki, { notificationType: 'TEST' }) },
    });
    expect(test.json()).toEqual({ ok: true, status: 'ignored' });

    const signedPayload = signAppleNotification(pki, {
      notificationType: 'REFUND',
      notificationUUID: 'assn-refund-1',
      transaction: appleTx(iosBuyer.id, { revocationDate: Date.now(), revocationReason: 0 }),
    });
    const r = await http({
      method: 'POST',
      url: '/presales/store/apple/notifications',
      payload: { signedPayload },
    });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ ok: true, status: 'processed' });
    const after1 = await prisma.presalePurchase.findUniqueOrThrow({
      where: { id: purchase.id },
      include: { payment: true },
    });
    expect(after1).toMatchObject({
      status: 'refunded',
      refundState: 'refunded',
      refundReason: 'app_store:refund:0',
    });
    expect(after1.refundedAt).toBeInstanceOf(Date);
    expect(after1.payment).toMatchObject({ status: 'refunded' });
    expect(after1.payment!.refundedMinor).toBe(after1.payment!.amountMinor);
    expect(await app.get(PresaleAccessService).hasPurchase(iosBuyer.id, presaleId)).toBe(false);
    expect(await ledgerOf(purchase.id)).toEqual([
      ['sale', 1_000_000],
      ['commission', -150_000],
      ['store_fee', -300_000],
      ['refund', -1_000_000],
      ['refund_commission', 150_000],
      ['refund_store_fee', 300_000],
    ]);
    const ev = await prisma.paymentEvent.findFirstOrThrow({
      where: { provider: 'app_store', eventType: 'app_store.REFUND' },
    });
    expect(ev).toMatchObject({ signatureValid: true, paymentId: after1.paymentId, error: null });
    expect(ev.processedAt).toBeInstanceOf(Date);
    expect(
      await prisma.notification.count({
        where: { userId: iosBuyer.id, titleKey: 'notifications.presale.refund' },
      }),
    ).toBe(1);

    // Apple qayta yuboradi — dublikat, ikkinchi teskari yozuv yo'q.
    const again = await http({
      method: 'POST',
      url: '/presales/store/apple/notifications',
      payload: { signedPayload },
    });
    expect(again.json()).toEqual({ ok: true, status: 'duplicate' });
    expect((await ledgerOf(purchase.id)).length).toBe(6);
    // Ommaviy nishon ham yo'qoladi.
    const badges = await http({ method: 'GET', url: `/users/${iosBuyer.id}/supporter-badges` });
    expect(badges.json().items).toEqual([]);
  });

  it('Google Play RTDN: push JWT tekshiruvi; voided → qaytarish; takroriy xabar', async () => {
    await buyGoogle(androidBuyer, 'GPA.3300-0001');
    const purchase = await prisma.presalePurchase.findFirstOrThrow({
      where: { presaleId, userId: androidBuyer.id },
    });
    const body = pubsubPush(
      {
        version: '1.0',
        packageName: PKG,
        eventTimeMillis: String(Date.now()),
        voidedPurchaseNotification: {
          purchaseToken: 'tok-GPA.3300-0001-123456',
          orderId: 'GPA.3300-0001',
          productType: 2,
          refundType: 1,
        },
      },
      'msg-voided-1',
    );

    const noAuth = await http({
      method: 'POST',
      url: '/presales/store/google/rtdn',
      payload: body,
    });
    expect(noAuth.statusCode).toBe(401);
    const wrongAud = await http({
      method: 'POST',
      url: '/presales/store/google/rtdn',
      headers: {
        authorization: `Bearer ${signPushToken(oidc, { aud: 'https://evil.test', email: PUSH_SA })}`,
      },
      payload: body,
    });
    expect(wrongAud.statusCode).toBe(401);
    const forged = await http({
      method: 'POST',
      url: '/presales/store/google/rtdn',
      headers: {
        authorization: `Bearer ${signPushToken(makeGoogleOidc('kid-e2e'), { aud: AUD, email: PUSH_SA })}`,
      },
      payload: body,
    });
    expect(forged.statusCode).toBe(401);
    expect(
      (await prisma.presalePurchase.findUniqueOrThrow({ where: { id: purchase.id } })).status,
    ).toBe('paid');

    const auth = { authorization: `Bearer ${signPushToken(oidc, { aud: AUD, email: PUSH_SA })}` };
    // Test bildirishnomasi va boshqa paket — e'tiborsiz.
    const test = await http({
      method: 'POST',
      url: '/presales/store/google/rtdn',
      headers: auth,
      payload: pubsubPush({
        version: '1.0',
        packageName: PKG,
        testNotification: { version: '1.0' },
      }),
    });
    expect(test.json()).toEqual({ ok: true, status: 'ignored' });

    const ok = await http({
      method: 'POST',
      url: '/presales/store/google/rtdn',
      headers: auth,
      payload: body,
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toEqual({ ok: true, status: 'processed' });
    const p = await prisma.presalePurchase.findUniqueOrThrow({
      where: { id: purchase.id },
      include: { payment: true },
    });
    expect(p).toMatchObject({
      status: 'refunded',
      refundState: 'refunded',
      refundReason: 'google_play:voided:refund_type_1',
    });
    expect(p.payment?.status).toBe('refunded');
    expect(await app.get(PresaleAccessService).hasPurchase(androidBuyer.id, presaleId)).toBe(false);
    expect((await ledgerOf(purchase.id)).map(([t]) => t)).toEqual([
      'sale',
      'commission',
      'store_fee',
      'refund',
      'refund_commission',
      'refund_store_fee',
    ]);

    const dup = await http({
      method: 'POST',
      url: '/presales/store/google/rtdn',
      headers: auth,
      payload: body,
    });
    expect(dup.json()).toEqual({ ok: true, status: 'duplicate' });
  });

  it("worker zaxirasi: voidedpurchases — RTDN kelmagan qaytarish ushlanadi; qayta so'rov idempotent", async () => {
    await buyGoogle(lateBuyer, 'GPA.3300-0002');
    const purchase = await prisma.presalePurchase.findFirstOrThrow({
      where: { presaleId, userId: lateBuyer.id },
    });
    const svc = app.get(PresaleStoreRefundsService);
    voided = [
      {
        orderId: 'GPA.3300-0001',
        voidedTimeMillis: String(Date.now() - 3600_000),
        voidedReason: 1,
      }, // RTDN allaqachon qayta ishlagan
      { orderId: 'GPA.3300-0002', voidedTimeMillis: String(Date.now() - 60_000), voidedReason: 7 },
      { orderId: 'GPA.UNKNOWN', voidedTimeMillis: String(Date.now()) },
    ];
    expect(await svc.pollGoogleVoided()).toEqual({ checked: 3, refunded: 1 });
    const p = await prisma.presalePurchase.findUniqueOrThrow({ where: { id: purchase.id } });
    expect(p).toMatchObject({
      status: 'refunded',
      refundState: 'refunded',
      refundReason: 'google_play:voided:reason_7',
    });
    expect(await app.get(PresaleAccessService).hasPurchase(lateBuyer.id, presaleId)).toBe(false);
    expect(await svc.pollGoogleVoided()).toEqual({ checked: 3, refunded: 0 });
    expect((await ledgerOf(purchase.id)).length).toBe(6);
    expect(
      await prisma.auditLog.count({
        where: { action: 'presale.store_refund', entityId: purchase.id },
      }),
    ).toBe(1);
  });

  it("admin oldin \"qo'lda qaytarish\" so'ragan xarid: do'kon qaytarishi uni yakunlaydi (ledger ikki marta yozilmaydi)", async () => {
    const buyer = await makeUser(app);
    const tx = appleTx(buyer.id, {
      transactionId: 'T-REFUND-2',
      originalTransactionId: 'T-REFUND-2',
    });
    const buy = await http({
      method: 'POST',
      url: `/presales/${presaleId}/store/apple`,
      headers: buyer.headers,
      payload: { signedTransaction: signJws(pki, tx) },
    });
    expect(buy.json().status).toBe('paid');
    const purchase = await prisma.presalePurchase.findFirstOrThrow({
      where: { presaleId, userId: buyer.id },
    });
    const { PresaleRefundService } = await import('../src/presale/presale-refund.service');
    expect(await app.get(PresaleRefundService).refund(purchase.id, 'admin', { userId: null })).toBe(
      'manual_required',
    );
    expect((await ledgerOf(purchase.id)).length).toBe(6);
    const r = await http({
      method: 'POST',
      url: '/presales/store/apple/notifications',
      payload: {
        signedPayload: signAppleNotification(pki, {
          notificationType: 'REFUND',
          transaction: { ...tx, revocationDate: Date.now() },
        }),
      },
    });
    expect(r.json().status).toBe('processed');
    expect(
      await prisma.presalePurchase.findUniqueOrThrow({ where: { id: purchase.id } }),
    ).toMatchObject({ status: 'refunded', refundState: 'refunded', refundReason: 'admin' });
    expect((await ledgerOf(purchase.id)).length).toBe(6);
  });

  it('sozlanmagan kanal — 503', async () => {
    const saved = { aud: env.GOOGLE_PLAY_RTDN_AUDIENCE, root: env.APPLE_IAP_ROOT_CA };
    Object.assign(env, { GOOGLE_PLAY_RTDN_AUDIENCE: '', APPLE_IAP_ROOT_CA: '' });
    try {
      const g = await http({
        method: 'POST',
        url: '/presales/store/google/rtdn',
        payload: pubsubPush({ packageName: PKG }),
      });
      expect(g.statusCode).toBe(503);
      expect(g.json().code).toBe('PRESALE_STORE_NOT_CONFIGURED');
      const a = await http({
        method: 'POST',
        url: '/presales/store/apple/notifications',
        payload: { signedPayload: 'x'.repeat(40) },
      });
      expect(a.statusCode).toBe(503);
    } finally {
      Object.assign(env, { GOOGLE_PLAY_RTDN_AUDIENCE: saved.aud, APPLE_IAP_ROOT_CA: saved.root });
    }
  });
});
