import { createSign, generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BillingHttp } from '../../billing/core/http-client';
import { PresaleConfig } from '../presale.config';
import { AppleAppStoreClient, AppleVerificationError } from './apple-app-store.client';
import {
  googleObfuscatedAccountId,
  GooglePlayClient,
  GoogleVerificationError,
} from './google-play.client';
import { makePki, signJws, type Pki } from '../../../test/store-signing';

/**
 * Do'kon tekshiruvi: Apple JWS zanjiri (test vaqtida openssl bilan yaratilgan o'z "Apple Root CA" — haqiqiy Apple
 * OID'lari bilan), Google Play (fetch almashtiriladi). Tarmoqqa chiqilmaydi.
 */
function config(env: Record<string, string>): PresaleConfig {
  const saved = { ...process.env };
  Object.assign(process.env, env);
  try {
    return new PresaleConfig();
  } finally {
    process.env = saved;
  }
}

const USER = '0190f0b2-1111-7000-8000-000000000001';
const tx = (over: Record<string, unknown> = {}) => ({
  transactionId: '2000000123456789',
  originalTransactionId: '2000000123456789',
  bundleId: 'uz.zornavo.app',
  productId: 'zn.presale.t10',
  type: 'Consumable',
  appAccountToken: USER,
  environment: 'Production',
  purchaseDate: Date.now(),
  ...over,
});

describe('AppleAppStoreClient (StoreKit 2 JWS)', () => {
  let dir: string;
  let pki: Pki;
  let client: AppleAppStoreClient;

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'zn-apple-'));
    pki = makePki(dir);
    client = new AppleAppStoreClient(
      config({
        APPLE_IAP_BUNDLE_ID: 'uz.zornavo.app',
        APPLE_IAP_ROOT_CA: Buffer.from(pki.rootPem).toString('base64'),
        APPLE_IAP_ALLOW_SANDBOX: 'false',
      }),
    );
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const reason = (fn: () => unknown) => {
    try {
      fn();
    } catch (e) {
      return e instanceof AppleVerificationError ? e.reason : `other:${(e as Error).message}`;
    }
    return 'ok';
  };

  it("to'g'ri imzolangan tranzaksiya qabul qilinadi", () => {
    const r = client.verifySignedTransaction(signJws(pki, tx()));
    expect(r).toMatchObject({
      transactionId: '2000000123456789',
      productId: 'zn.presale.t10',
      appAccountToken: USER,
    });
  });

  it("payload o'zgartirilsa — imzo xato", () => {
    const jws = signJws(pki, tx());
    const [h, , s] = jws.split('.');
    const forged = `${h}.${Buffer.from(JSON.stringify(tx({ productId: 'zn.presale.t50' }))).toString('base64url')}.${s}`;
    expect(reason(() => client.verifySignedTransaction(forged))).toBe('bad_signature');
  });

  it('boshqa root (Apple emas) — rad', () => {
    const other = new AppleAppStoreClient(
      config({ APPLE_IAP_BUNDLE_ID: 'uz.zornavo.app', APPLE_IAP_ROOT_CA: pki.otherRootPem }),
    );
    expect(reason(() => other.verifySignedTransaction(signJws(pki, tx())))).toBe('untrusted_root');
  });

  it("x5c ichida root almashtirilsa (o'z-o'zini imzolagan zanjir) — rad", () => {
    const fake = [
      pki.x5c[0],
      pki.x5c[1],
      Buffer.from(pki.otherRootPem.replace(/-----[^-]+-----|\s/g, ''), 'base64').toString('base64'),
    ];
    expect(reason(() => client.verifySignedTransaction(signJws(pki, tx(), fake)))).toBe(
      'untrusted_root',
    );
  });

  it("Apple OID'i bo'lmagan leaf — rad", () => {
    const d = mkdtempSync(join(tmpdir(), 'zn-apple-nooid-'));
    try {
      const p = makePki(d, { leafOid: false });
      const c = new AppleAppStoreClient(
        config({ APPLE_IAP_BUNDLE_ID: 'uz.zornavo.app', APPLE_IAP_ROOT_CA: p.rootPem }),
      );
      expect(reason(() => c.verifySignedTransaction(signJws(p, tx())))).toBe('missing_apple_oid');
    } finally {
      rmSync(d, { recursive: true, force: true });
    }
  });

  it("bundle, sandbox, qaytarilgan tranzaksiya, noto'g'ri format", () => {
    expect(
      reason(() => client.verifySignedTransaction(signJws(pki, tx({ bundleId: 'com.other' })))),
    ).toBe('bundle_mismatch');
    expect(
      reason(() => client.verifySignedTransaction(signJws(pki, tx({ environment: 'Sandbox' })))),
    ).toBe('sandbox_not_allowed');
    expect(
      reason(() =>
        client.verifySignedTransaction(signJws(pki, tx({ revocationDate: Date.now() }))),
      ),
    ).toBe('revoked');
    expect(reason(() => client.verifySignedTransaction('abc.def'))).toBe('malformed');
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const head = Buffer.from(JSON.stringify({ alg: 'ES256', x5c: pki.x5c })).toString('base64url');
    const body = Buffer.from(JSON.stringify(tx())).toString('base64url');
    const sig = createSign('sha256')
      .update(`${head}.${body}`)
      .sign({ key: privateKey, dsaEncoding: 'ieee-p1363' })
      .toString('base64url');
    expect(reason(() => client.verifySignedTransaction(`${head}.${body}.${sig}`))).toBe(
      'bad_signature',
    );
  });

  it("muddati o'tgan sertifikat — rad", () => {
    expect(
      reason(() =>
        client.verifySignedTransaction(signJws(pki, tx()), new Date(Date.now() + 60 * 86_400_000)),
      ),
    ).toBe('certificate_expired');
  });
});

describe('GooglePlayClient', () => {
  const original = BillingHttp.fetchImpl;
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const sa = JSON.stringify({
    client_email: 'svc@test.iam.gserviceaccount.com',
    private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  });
  const client = () =>
    new GooglePlayClient(
      config({
        GOOGLE_PLAY_PACKAGE_NAME: 'uz.zornavo.app',
        GOOGLE_PLAY_SERVICE_ACCOUNT_JSON: Buffer.from(sa).toString('base64'),
      }),
    );
  let calls: { url: string; method: string }[];

  function mockFetch(purchase: Record<string, unknown> | number) {
    calls = [];
    BillingHttp.fetchImpl = (async (url: string, init: { method?: string }) => {
      calls.push({ url, method: init.method ?? 'POST' });
      const json = (status: number, body: unknown) => ({
        ok: status < 400,
        status,
        text: async () => JSON.stringify(body),
        headers: new Headers(),
      });
      if (url.includes('oauth2')) return json(200, { access_token: 'ya29.test', expires_in: 3600 });
      if (url.endsWith(':acknowledge')) return json(200, {});
      if (typeof purchase === 'number') return json(purchase, { error: { code: purchase } });
      return json(200, purchase);
    }) as unknown as typeof fetch;
  }
  afterEach(() => {
    BillingHttp.fetchImpl = original;
  });

  it("sotib olingan va shu foydalanuvchiga bog'langan xarid — tasdiqlanadi va acknowledge qilinadi", async () => {
    mockFetch({
      orderId: 'GPA.1234',
      purchaseState: 0,
      acknowledgementState: 0,
      obfuscatedExternalAccountId: googleObfuscatedAccountId(USER),
    });
    const r = await client().verifyAndAcknowledge('zn.presale.t10', 'token-abc-123', USER);
    expect(r.orderId).toBe('GPA.1234');
    expect(calls.map((c) => c.url)).toEqual([
      'https://oauth2.googleapis.com/token',
      'https://androidpublisher.googleapis.com/androidpublisher/v3/applications/uz.zornavo.app/purchases/products/zn.presale.t10/tokens/token-abc-123',
      'https://androidpublisher.googleapis.com/androidpublisher/v3/applications/uz.zornavo.app/purchases/products/zn.presale.t10/tokens/token-abc-123:acknowledge',
    ]);
  });

  it('boshqa hisob, kutilayotgan, bekor qilingan, topilmagan — rad', async () => {
    const reason = async (p: Record<string, unknown> | number) => {
      mockFetch(p);
      try {
        await client().verifyAndAcknowledge('zn.presale.t10', 'token-abc-123', USER);
        return 'ok';
      } catch (e) {
        return e instanceof GoogleVerificationError ? e.reason : 'other';
      }
    };
    expect(
      await reason({
        orderId: 'GPA.1',
        purchaseState: 0,
        obfuscatedExternalAccountId: googleObfuscatedAccountId('someone-else'),
      }),
    ).toBe('account_mismatch');
    expect(await reason({ orderId: 'GPA.1', purchaseState: 2 })).toBe('pending');
    expect(await reason({ orderId: 'GPA.1', purchaseState: 1 })).toBe('not_purchased');
    expect(await reason(404)).toBe('purchase_not_found');
  });
});
