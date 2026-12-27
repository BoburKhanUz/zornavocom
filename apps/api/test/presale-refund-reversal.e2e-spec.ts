/**
 * Erta tinglash — qaytarishni bekor qilish (kirishni tiklash), to'liq zanjir, tarmoqsiz:
 * - Apple `REFUND_REVERSED` (haqiqiy JWS, test root CA): xarid `paid`, kirish ochiladi, to'lov `succeeded`, ledger
 *   `refund*` aynan teskari (sikl), bildirishnoma, audit; takror — dublikat; keyingi REFUND — yangi sikl;
 * - navbatsiz hodisalar: REFUND_REVERSED avval, eski REFUND keyin — e'tiborsiz (`stale`); parallel kelganda ham natija bir xil;
 * - foydalanuvchi qayta sotib olgan bo'lsa — `conflict` (avtomatik ochilmaydi, audit);
 * - Google (signal yo'q): admin tiklashi — to'rt ko'z (`presale.restore`), o'zini tasdiqlay olmaydi; keyin worker
 *   `voidedpurchases` dagi eski bekor qilish xaridni qayta yopmaydi;
 * - mahalliy provayderda pul qaytarilgan xarid — 409 `PRESALE_NOT_RESTORABLE`.
 */
import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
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
import { AdminFixture, bearer } from './admin-helpers';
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
/** 10 000 so'm: sotuv − 15% komissiya − 30% do'kon. */
const NET = 1_000_000 - 150_000 - 300_000;

describe('Erta tinglash — qaytarishni bekor qilish (REFUND_REVERSED, admin tiklashi)', () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let prisma: PrismaService;
  let dir: string;
  let pki: Pki;
  let admins: AdminFixture;
  const oidc = makeGoogleOidc('kid-rev');
  const originalFetch = BillingHttp.fetchImpl;
  let presaleId = '';
  let googlePurchase: Record<string, unknown> = {};
  let voided: GoogleVoidedPurchase[] = [];

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    admins = new AdminFixture(app, http);
    dir = mkdtempSync(join(tmpdir(), 'zn-refund-rev-'));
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
    Object.assign(app.get(PresaleConfig).env as Record<string, unknown>, {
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

    const s = randomBytes(3).toString('hex');
    const artist = await prisma.artist.create({
      data: { slug: `rv-${s}`, name: 'Reversal Artist' },
    });
    const premiereAt = new Date(Date.now() + 5 * DAY);
    const album = await prisma.album.create({
      data: {
        slug: `rv-alb-${s}`,
        title: 'Tiklash',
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

  const appleTx = (userId: string, transactionId: string, over: Record<string, unknown> = {}) => ({
    transactionId,
    originalTransactionId: transactionId,
    bundleId: PKG,
    productId: 'zn.presale.t10',
    type: 'Consumable',
    appAccountToken: userId,
    environment: 'Production',
    purchaseDate: Date.now(),
    ...over,
  });
  const buyApple = async (user: TestUser, transactionId: string) => {
    const r = await http({
      method: 'POST',
      url: `/presales/${presaleId}/store/apple`,
      headers: user.headers,
      payload: { signedTransaction: signJws(pki, appleTx(user.id, transactionId)) },
    });
    expect(r.statusCode).toBe(200);
    expect(r.json().status).toBe('paid');
    return prisma.presalePurchase.findFirstOrThrow({
      where: { provider: 'app_store', storeTransactionId: transactionId },
    });
  };
  const notify = (
    type: 'REFUND' | 'REFUND_REVERSED',
    user: TestUser,
    transactionId: string,
    signedDate: number,
    uuid?: string,
  ) =>
    http({
      method: 'POST',
      url: '/presales/store/apple/notifications',
      payload: {
        signedPayload: signAppleNotification(pki, {
          notificationType: type,
          notificationUUID: uuid,
          signedDate,
          transaction: appleTx(
            user.id,
            transactionId,
            type === 'REFUND' ? { revocationDate: signedDate, revocationReason: 0 } : {},
          ),
        }),
      },
    });
  const ledger = async (purchaseId: string) =>
    prisma.presaleLedgerEntry.findMany({
      where: { purchaseId },
      orderBy: [{ cycle: 'asc' }, { createdAt: 'asc' }],
    });
  const net = async (purchaseId: string) =>
    (await ledger(purchaseId)).reduce((a, l) => a + Number(l.amountMinor), 0);
  const hasAccess = (userId: string) =>
    app.get(PresaleAccessService).hasPurchase(userId, presaleId);

  it("REFUND → REFUND_REVERSED: kirish, to'lov va ledger tiklanadi; takror dublikat; keyingi REFUND — yangi sikl", async () => {
    const buyer = await makeUser(app);
    const purchase = await buyApple(buyer, 'T-REV-1');
    const t0 = Date.now();
    expect((await notify('REFUND', buyer, 'T-REV-1', t0)).json()).toEqual({
      ok: true,
      status: 'processed',
    });
    expect(await hasAccess(buyer.id)).toBe(false);
    expect(await net(purchase.id)).toBe(0);

    const revAt = Date.now();
    const rev = await notify('REFUND_REVERSED', buyer, 'T-REV-1', t0 + 60_000, 'assn-rev-1');
    expect(rev.statusCode).toBe(200);
    expect(rev.json()).toEqual({ ok: true, status: 'processed' });
    const p = await prisma.presalePurchase.findUniqueOrThrow({
      where: { id: purchase.id },
      include: { payment: true },
    });
    expect(p).toMatchObject({
      status: 'paid',
      refundState: 'none',
      refundedAt: null,
      refundReason: null,
      supporterNumber: purchase.supporterNumber,
    });
    expect(p.restoredAt).toBeInstanceOf(Date);
    expect(p.storeEventAt?.getTime()).toBe(t0 + 60_000);
    expect(p.payment).toMatchObject({ status: 'succeeded', refundedMinor: 0n });
    expect(await hasAccess(buyer.id)).toBe(true);
    const rows = await ledger(purchase.id);
    expect(rows.map((l) => [l.type, Number(l.amountMinor), l.cycle])).toEqual([
      ['sale', 1_000_000, 0],
      ['commission', -150_000, 0],
      ['store_fee', -300_000, 0],
      ['refund', -1_000_000, 0],
      ['refund_commission', 150_000, 0],
      ['refund_store_fee', 300_000, 0],
      ['refund_reversal', 1_000_000, 0],
      ['refund_commission_reversal', -150_000, 0],
      ['refund_store_fee_reversal', -300_000, 0],
    ]);
    expect(await net(purchase.id)).toBe(NET);
    // Payout hold: Apple tiklangan pulni keyingi to'lovida qo'shadi — qayta kredit
    // `max(sotuvning availableAt, hozir + presale_payout_hold_days_apple)` gacha ushlanadi.
    const sale = rows.find((x) => x.type === 'sale')!;
    expect(sale.availableAt.getTime()).toBe(p.paidAt!.getTime() + 76 * DAY);
    for (const l of rows.filter((x) => x.type.endsWith('_reversal'))) {
      expect(l.availableAt.getTime()).toBeGreaterThanOrEqual(revAt + 76 * DAY);
      expect(l.availableAt.getTime()).toBeLessThanOrEqual(Date.now() + 76 * DAY);
      expect(l.availableAt.getTime()).toBeGreaterThanOrEqual(sale.availableAt.getTime());
    }
    expect(
      await prisma.notification.count({
        where: { userId: buyer.id, titleKey: 'notifications.presale.restored' },
      }),
    ).toBe(1);
    expect(
      await prisma.auditLog.count({
        where: { action: 'presale.refund_reversed', entityId: purchase.id },
      }),
    ).toBe(1);
    const ev = await prisma.paymentEvent.findFirstOrThrow({
      where: { provider: 'app_store', eventType: 'app_store.REFUND_REVERSED' },
    });
    expect(ev).toMatchObject({ signatureValid: true, error: null, paymentId: purchase.paymentId });
    const badges = await http({ method: 'GET', url: `/users/${buyer.id}/supporter-badges` });
    expect(badges.json().items).toHaveLength(1);

    // Apple qayta yuboradi — dublikat; yangi UUID bilan bir xil (eski) vaqt — stale. Ledger o'zgarmaydi.
    const dupBody = signAppleNotification(pki, {
      notificationType: 'REFUND_REVERSED',
      notificationUUID: 'assn-rev-1',
      signedDate: t0 + 60_000,
      transaction: appleTx(buyer.id, 'T-REV-1'),
    });
    expect(
      (
        await http({
          method: 'POST',
          url: '/presales/store/apple/notifications',
          payload: { signedPayload: dupBody },
        })
      ).json().status,
    ).toBe('duplicate');
    expect((await notify('REFUND_REVERSED', buyer, 'T-REV-1', t0 + 60_000)).json().status).toBe(
      'processed',
    );
    expect(await ledger(purchase.id)).toHaveLength(9);

    // Keyinroq yana REFUND (masalan chargeback) — yangi sikl, yana bildirishnoma.
    expect((await notify('REFUND', buyer, 'T-REV-1', t0 + 120_000)).json().status).toBe(
      'processed',
    );
    expect(await hasAccess(buyer.id)).toBe(false);
    expect(await net(purchase.id)).toBe(0);
    expect((await ledger(purchase.id)).filter((l) => l.cycle === 1).map((l) => l.type)).toEqual([
      'refund',
      'refund_commission',
      'refund_store_fee',
    ]);
    expect(
      await prisma.notification.count({
        where: { userId: buyer.id, titleKey: 'notifications.presale.refund' },
      }),
    ).toBe(2);
  });

  it("navbatsiz: REFUND_REVERSED avval, eski REFUND keyin — e'tiborsiz; kirish ochiq qoladi", async () => {
    const buyer = await makeUser(app);
    const purchase = await buyApple(buyer, 'T-REV-2');
    const t1 = Date.now();
    expect((await notify('REFUND_REVERSED', buyer, 'T-REV-2', t1 + 30_000)).json().status).toBe(
      'processed',
    );
    expect(
      (
        await prisma.presalePurchase.findUniqueOrThrow({ where: { id: purchase.id } })
      ).storeEventAt?.getTime(),
    ).toBe(t1 + 30_000);
    expect((await notify('REFUND', buyer, 'T-REV-2', t1, 'assn-stale-refund')).json().status).toBe(
      'processed',
    );
    expect(
      await prisma.presalePurchase.findUniqueOrThrow({ where: { id: purchase.id } }),
    ).toMatchObject({ status: 'paid', refundState: 'none' });
    expect(await hasAccess(buyer.id)).toBe(true);
    expect(await ledger(purchase.id)).toHaveLength(3);
    const ev = await prisma.paymentEvent.findFirstOrThrow({
      where: {
        provider: 'app_store',
        eventType: 'app_store.REFUND',
        paymentId: purchase.paymentId,
      },
    });
    expect(ev.error).toBe('stale_event');
    expect(
      await prisma.notification.count({
        where: {
          userId: buyer.id,
          titleKey: { in: ['notifications.presale.refund', 'notifications.presale.restored'] },
        },
      }),
    ).toBe(0);
  });

  it("parallel REFUND va REFUND_REVERSED: qaysi biri avval qayta ishlansa ham yakuniy holat — tiklangan, ledger to'g'ri", async () => {
    for (let i = 0; i < 4; i++) {
      const buyer = await makeUser(app);
      const txId = `T-RACE-${i}`;
      const purchase = await buyApple(buyer, txId);
      const t = Date.now();
      const [a, b] = await Promise.all([
        notify('REFUND', buyer, txId, t),
        notify('REFUND_REVERSED', buyer, txId, t + 1_000),
      ]);
      expect([a.statusCode, b.statusCode]).toEqual([200, 200]);
      expect(
        await prisma.presalePurchase.findUniqueOrThrow({ where: { id: purchase.id } }),
      ).toMatchObject({ status: 'paid', refundState: 'none' });
      expect(await hasAccess(buyer.id)).toBe(true);
      expect(await net(purchase.id)).toBe(NET);
    }
  });

  it('foydalanuvchi qaytarishdan keyin qayta sotib olgan: REFUND_REVERSED — conflict, avtomatik ochilmaydi', async () => {
    const buyer = await makeUser(app);
    const first = await buyApple(buyer, 'T-CONF-1');
    const t = Date.now();
    await notify('REFUND', buyer, 'T-CONF-1', t);
    await buyApple(buyer, 'T-CONF-2');
    expect((await notify('REFUND_REVERSED', buyer, 'T-CONF-1', t + 5_000)).json().status).toBe(
      'processed',
    );
    expect(
      await prisma.presalePurchase.findUniqueOrThrow({ where: { id: first.id } }),
    ).toMatchObject({ status: 'refunded', refundState: 'refunded' });
    expect(await net(first.id)).toBe(0);
    expect(
      await prisma.auditLog.count({
        where: { action: 'presale.refund_reversal_conflict', entityId: first.id },
      }),
    ).toBe(1);
    const ev = await prisma.paymentEvent.findFirstOrThrow({
      where: {
        provider: 'app_store',
        eventType: 'app_store.REFUND_REVERSED',
        paymentId: first.paymentId,
      },
    });
    expect(ev.error).toBe('restore_conflict');
  });

  it("Google: admin tiklashi — to'rt ko'z; keyin eski voided (worker) xaridni qayta yopmaydi", async () => {
    const buyer = await makeUser(app);
    googlePurchase = {
      orderId: 'GPA.4400-0001',
      purchaseState: 0,
      acknowledgementState: 1,
      obfuscatedExternalAccountId: googleObfuscatedAccountId(buyer.id),
    };
    const buy = await http({
      method: 'POST',
      url: `/presales/${presaleId}/store/google`,
      headers: buyer.headers,
      payload: { productId: 'zn_presale_t10', purchaseToken: 'tok-GPA.4400-0001-123456' },
    });
    expect(buy.json().status).toBe('paid');
    const purchase = await prisma.presalePurchase.findFirstOrThrow({
      where: { provider: 'google_play', storeTransactionId: 'GPA.4400-0001' },
    });
    const voidedAt = Date.now() - 60_000;
    const auth = { authorization: `Bearer ${signPushToken(oidc, { aud: AUD, email: PUSH_SA })}` };
    const rtdn = await http({
      method: 'POST',
      url: '/presales/store/google/rtdn',
      headers: auth,
      payload: pubsubPush(
        {
          version: '1.0',
          packageName: PKG,
          eventTimeMillis: String(voidedAt),
          voidedPurchaseNotification: {
            purchaseToken: 'tok-GPA.4400-0001-123456',
            orderId: 'GPA.4400-0001',
            productType: 2,
            refundType: 1,
          },
        },
        'msg-rev-voided',
      ),
    });
    expect(rtdn.json().status).toBe('processed');
    expect(await hasAccess(buyer.id)).toBe(false);

    const requester = await admins.staff('+998907700001', 'billing.refund', 'billing.read');
    const approver = await admins.staff('+998907700002', 'billing.refund');
    const outsider = await admins.staff('+998907700003', 'billing.read');

    const denied = await http({
      method: 'POST',
      url: `/admin/presales/purchases/${purchase.id}/restore`,
      headers: bearer(outsider.at),
      payload: { reason: 'Google chargeback yutildi' },
    });
    expect(denied.statusCode).toBe(403);
    const req = await http({
      method: 'POST',
      url: `/admin/presales/purchases/${purchase.id}/restore`,
      headers: bearer(requester.at),
      payload: { reason: 'Google chargeback yutildi' },
    });
    expect(req.statusCode).toBe(202);
    const approval = req.json().approvalRequest;
    expect(approval).toMatchObject({
      action: 'presale.restore',
      status: 'pending',
      entityId: purchase.id,
    });
    // So'rov hali bajarilmagan — kirish yopiq; takror so'rov — 409.
    expect(await hasAccess(buyer.id)).toBe(false);
    const dup = await http({
      method: 'POST',
      url: `/admin/presales/purchases/${purchase.id}/restore`,
      headers: bearer(requester.at),
      payload: { reason: 'yana' },
    });
    expect(dup.statusCode).toBe(409);
    const self = await http({
      method: 'POST',
      url: `/admin/approval-requests/${approval.id}/approve`,
      headers: bearer(requester.at),
      payload: {},
    });
    expect(self.statusCode).toBe(403);
    const approvedAt = Date.now();
    const ok = await http({
      method: 'POST',
      url: `/admin/approval-requests/${approval.id}/approve`,
      headers: bearer(approver.at),
      payload: {},
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().status).toBe('executed');
    // Google Play hold'i: sotuv `paidAt + 46 kun`, tiklangan pul — `max(sotuv, hozir + 46 kun)`.
    const gRows = await ledger(purchase.id);
    const gSale = gRows.find((x) => x.type === 'sale')!;
    expect(gSale.availableAt.getTime()).toBe(purchase.paidAt!.getTime() + 46 * DAY);
    const gRev = gRows.filter((x) => x.type.endsWith('_reversal'));
    expect(gRev.length).toBeGreaterThan(0);
    for (const l of gRev) {
      expect(l.availableAt.getTime()).toBeGreaterThanOrEqual(approvedAt + 46 * DAY);
      expect(l.availableAt.getTime()).toBeLessThanOrEqual(Date.now() + 46 * DAY);
    }
    expect(
      await prisma.presalePurchase.findUniqueOrThrow({ where: { id: purchase.id } }),
    ).toMatchObject({ status: 'paid', refundState: 'none' });
    expect(await hasAccess(buyer.id)).toBe(true);
    expect(await net(purchase.id)).toBe(NET);
    expect(
      await prisma.auditLog.findFirst({
        where: { action: 'presale.refund_reversed', entityId: purchase.id },
      }),
    ).toMatchObject({ actorUserId: approver.userId });

    // Worker zaxirasi: voidedpurchases hali ham shu (eski) bekor qilishni qaytaradi — xarid qayta yopilmaydi.
    voided = [{ orderId: 'GPA.4400-0001', voidedTimeMillis: String(voidedAt), voidedReason: 7 }];
    expect(await app.get(PresaleStoreRefundsService).pollGoogleVoided()).toEqual({
      checked: 1,
      refunded: 0,
    });
    expect(await hasAccess(buyer.id)).toBe(true);
    expect(await net(purchase.id)).toBe(NET);

    // Faol xaridni tiklab bo'lmaydi.
    const again = await http({
      method: 'POST',
      url: `/admin/presales/purchases/${purchase.id}/restore`,
      headers: bearer(requester.at),
      payload: { reason: 'yana bir bor' },
    });
    expect(again.statusCode).toBe(409);
    expect(again.json().code).toBe('PRESALE_NOT_RESTORABLE');
  });

  it('mahalliy provayderda pul qaytarilgan xarid — PRESALE_NOT_RESTORABLE', async () => {
    const buyer = await makeUser(app);
    const purchase = await prisma.presalePurchase.create({
      data: {
        presaleId,
        userId: buyer.id,
        provider: 'click',
        status: 'refunded',
        refundState: 'refunded',
        amountMinor: 1_000_000n,
        basePriceMinor: 1_000_000n,
        paidAt: new Date(),
        refundedAt: new Date(),
      },
    });
    const requester = await admins.staff('+998907700004', 'billing.refund');
    const r = await http({
      method: 'POST',
      url: `/admin/presales/purchases/${purchase.id}/restore`,
      headers: bearer(requester.at),
      payload: { reason: 'xato bosildi' },
    });
    expect(r.statusCode).toBe(409);
    expect(r.json().code).toBe('PRESALE_NOT_RESTORABLE');
  });
});
