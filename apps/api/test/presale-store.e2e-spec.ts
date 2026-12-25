/**
 * Erta tinglash — do'kon kanallari (App Store / Google Play): kanal sozlamasi, mahsulot pog'onasi, xarid yozilishi
 * (payments + presale_purchases, do'kon komissiyasi ledger'da), qayta yuborish (replay) va boshqa hisob tranzaksiyasi.
 * Imzo/zanjir tekshiruvi — `src/presale/store/store-clients.spec.ts` (bu yerda klient almashtiriladi).
 */
import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import { randomBytes, randomUUID } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { PresaleConfig } from '../src/presale/presale.config';
import {
  AppleAppStoreClient,
  type AppleTransaction,
} from '../src/presale/store/apple-app-store.client';
import {
  GooglePlayClient,
  type GoogleProductPurchase,
} from '../src/presale/store/google-play.client';
import { PrismaService } from '../src/prisma/prisma.service';
import { makeUser, setSetting, type TestUser } from './listener-fixtures';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

const DAY = 86_400_000;

describe("Erta tinglash — do'kon kanallari", () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let prisma: PrismaService;
  let buyer: TestUser;
  let thief: TestUser;
  let presaleId = '';
  let appleTx: AppleTransaction;
  let googleTx: GoogleProductPurchase & { orderId: string };

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    await setSetting(app, 'all_free_mode', false);
    await setSetting(app, 'presale_enabled', true);
    await setSetting(app, 'presale_store_products', {
      ios: [
        { productId: 'zn.presale.t10', priceUzs: 10_000 },
        { productId: 'zn.presale.t15', priceUzs: 15_000 },
      ],
      android: [{ productId: 'zn_presale_t10', priceUzs: 10_000 }],
    });
    const env = app.get(PresaleConfig).env as Record<string, unknown>;
    Object.assign(env, {
      APPLE_IAP_BUNDLE_ID: 'uz.zornavo.app',
      APPLE_IAP_ROOT_CA: 'test',
      GOOGLE_PLAY_PACKAGE_NAME: 'uz.zornavo.app',
      GOOGLE_PLAY_SERVICE_ACCOUNT_JSON: '{}',
    });
    app.get(AppleAppStoreClient).verify = async () => appleTx;
    app.get(GooglePlayClient).verifyAndAcknowledge = async () => googleTx;

    buyer = await makeUser(app);
    thief = await makeUser(app);
    const s = randomBytes(3).toString('hex');
    const artist = await prisma.artist.create({ data: { slug: `st-${s}`, name: 'Store Artist' } });
    const premiereAt = new Date(Date.now() + 5 * DAY);
    const album = await prisma.album.create({
      data: {
        slug: `st-alb-${s}`,
        title: "Do'kon",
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
    await app.close();
  });

  it("kanal sozlamasi: iOS sahifasi do'kon mahsulotini ko'rsatadi; kanal o'chiq bo'lsa rad", async () => {
    const ios = await http({
      method: 'GET',
      url: `/presales/${presaleId}?platform=ios`,
      headers: buyer.headers,
    });
    expect(ios.json().purchase).toEqual({
      channel: 'apple_iap',
      providers: [],
      storeProductId: 'zn.presale.t10',
    });
    await setSetting(app, 'presale_channel_ios', 'web_only');
    const off = await http({
      method: 'GET',
      url: `/presales/${presaleId}?platform=ios`,
      headers: buyer.headers,
    });
    expect(off.json().purchase).toEqual({
      channel: 'web_only',
      providers: [],
      storeProductId: null,
    });
    const denied = await http({
      method: 'POST',
      url: `/presales/${presaleId}/store/apple`,
      headers: buyer.headers,
      payload: { signedTransaction: 'x'.repeat(60) },
    });
    expect(denied.json().code).toBe('PRESALE_CHANNEL_DISABLED');
    await setSetting(app, 'presale_channel_ios', 'apple_iap');
  });

  it("App Store: noto'g'ri mahsulot va boshqa hisob rad; to'g'ri xarid ochiladi (do'kon komissiyasi bilan)", async () => {
    const jws = (id: string) =>
      `${Buffer.from('{}').toString('base64url')}.${Buffer.from(JSON.stringify({ transactionId: id })).toString('base64url')}.sig${'x'.repeat(40)}`;
    appleTx = {
      transactionId: 'T-1',
      bundleId: 'uz.zornavo.app',
      productId: 'zn.presale.t15',
      appAccountToken: buyer.id,
      environment: 'Production',
    };
    const wrong = await http({
      method: 'POST',
      url: `/presales/${presaleId}/store/apple`,
      headers: buyer.headers,
      payload: { signedTransaction: jws('T-1') },
    });
    expect(wrong.json().code).toBe('PRESALE_STORE_PRODUCT_MISMATCH');
    appleTx = { ...appleTx, productId: 'zn.presale.t10', appAccountToken: randomUUID() };
    const foreign = await http({
      method: 'POST',
      url: `/presales/${presaleId}/store/apple`,
      headers: buyer.headers,
      payload: { signedTransaction: jws('T-1') },
    });
    expect(foreign.json().code).toBe('PRESALE_STORE_VERIFICATION_FAILED');

    appleTx = { ...appleTx, appAccountToken: buyer.id };
    const ok = await http({
      method: 'POST',
      url: `/presales/${presaleId}/store/apple`,
      headers: buyer.headers,
      payload: { signedTransaction: jws('T-1') },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({
      status: 'paid',
      supporterNumber: 1,
      amountUzs: 10_000,
      fiscalReceiptUrl: null,
    });
    const pay = await prisma.payment.findFirstOrThrow({ where: { providerTransactionId: 'T-1' } });
    expect(pay).toMatchObject({ provider: 'app_store', purpose: 'presale', status: 'succeeded' });
    const ledger = await prisma.presaleLedgerEntry.findMany({
      where: { presaleId },
      orderBy: { type: 'asc' },
    });
    expect(ledger.map((l) => [l.type, Number(l.amountMinor)])).toEqual([
      ['sale', 1_000_000],
      ['commission', -150_000],
      ['store_fee', -300_000],
    ]);
    // Apple platformaga kech to'laydi: artistga pul `paidAt + presale_payout_hold_days_apple` (76 kun) dan keyin.
    for (const l of ledger) expect(l.availableAt.getTime()).toBe(pay.paidAt!.getTime() + 76 * DAY);

    // Ilova qayta yuborsa — o'sha xarid, dublikat yo'q.
    const replay = await http({
      method: 'POST',
      url: `/presales/${presaleId}/store/apple`,
      headers: buyer.headers,
      payload: { signedTransaction: jws('T-1') },
    });
    expect(replay.json()).toMatchObject({ status: 'paid', supporterNumber: 1 });
    expect(await prisma.presalePurchase.count({ where: { presaleId } })).toBe(1);
    // Boshqa foydalanuvchi o'g'irlangan tranzaksiyani yuborsa — rad.
    const stolen = await http({
      method: 'POST',
      url: `/presales/${presaleId}/store/apple`,
      headers: thief.headers,
      payload: { signedTransaction: jws('T-1') },
    });
    expect(stolen.json().code).toBe('PRESALE_TRANSACTION_USED');
  });

  it('Google Play: tasdiqlangan xarid ochiladi; sandbox (tester) xaridi daromadsiz', async () => {
    googleTx = { orderId: 'GPA.0001', purchaseState: 0, purchaseType: 0 };
    const r = await http({
      method: 'POST',
      url: `/presales/${presaleId}/store/google`,
      headers: thief.headers,
      payload: { productId: 'zn_presale_t10', purchaseToken: 'tok-1234567890' },
    });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ status: 'paid', supporterNumber: 2 });
    const purchase = await prisma.presalePurchase.findFirstOrThrow({
      where: { presaleId, userId: thief.id },
    });
    const sale = await prisma.presaleLedgerEntry.findFirstOrThrow({
      where: { purchaseId: purchase.id, type: 'sale' },
    });
    expect(Number(sale.amountMinor)).toBe(0);
    // Google Play hold'i: `paidAt + presale_payout_hold_days_google` (46 kun).
    expect(sale.availableAt.getTime()).toBe(purchase.paidAt!.getTime() + 46 * DAY);
    const bad = await http({
      method: 'POST',
      url: `/presales/${presaleId}/store/google`,
      headers: buyer.headers,
      payload: { productId: 'zn_presale_t99', purchaseToken: 'tok-1234567890' },
    });
    expect(bad.json().code).toBe('PRESALE_ALREADY_PURCHASED');
  });
});
