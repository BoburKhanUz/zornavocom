import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BillingHttp } from '../../billing/core/http-client';
import { PresaleConfig } from '../presale.config';
import { AppleAppStoreClient, AppleVerificationError } from './apple-app-store.client';
import { GooglePlayClient } from './google-play.client';
import {
  GooglePushAuthError,
  GooglePushAuthVerifier,
  parseDeveloperNotification,
} from './google-rtdn';
import {
  makeGoogleOidc,
  makePki,
  pubsubPush,
  signAppleNotification,
  signJws,
  signPushToken,
  type Pki,
} from '../../../test/store-signing';

/**
 * Do'kon server bildirishnomalari: App Store Server Notifications V2 (imzolangan JWS + ichki tranzaksiya JWS),
 * Pub/Sub authenticated push (Google OIDC JWT), RTDN tanasi, Google Play voidedpurchases sahifalash. Tarmoqsiz.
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

const refundedTx = (over: Record<string, unknown> = {}) => ({
  transactionId: '2000000999',
  bundleId: 'uz.zornavo.app',
  productId: 'zn.presale.t10',
  type: 'Consumable',
  environment: 'Production',
  revocationDate: Date.now(),
  revocationReason: 0,
  ...over,
});

describe('App Store Server Notifications V2', () => {
  let dir: string;
  let pki: Pki;
  let client: AppleAppStoreClient;
  const reason = (fn: () => unknown) => {
    try {
      fn();
    } catch (e) {
      return e instanceof AppleVerificationError ? e.reason : `other:${(e as Error).message}`;
    }
    return 'ok';
  };

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'zn-assn-'));
    pki = makePki(dir);
    client = new AppleAppStoreClient(
      config({
        APPLE_IAP_BUNDLE_ID: 'uz.zornavo.app',
        APPLE_IAP_ROOT_CA: pki.rootPem,
        APPLE_IAP_ALLOW_SANDBOX: 'false',
      }),
    );
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('REFUND_REVERSED: imzo tekshiriladi, signedDate (tartib himoyasi uchun) va tranzaksiya qaytariladi', () => {
    const signedDate = Date.UTC(2026, 11, 1, 10);
    const n = client.verifyNotification(
      signAppleNotification(pki, {
        notificationType: 'REFUND_REVERSED',
        notificationUUID: 'uuid-rev',
        signedDate,
        transaction: refundedTx({ revocationDate: undefined, originalTransactionId: '2000000999' }),
      }),
    );
    expect(n).toMatchObject({
      notificationType: 'REFUND_REVERSED',
      signedDate,
      transaction: { transactionId: '2000000999', originalTransactionId: '2000000999' },
    });
    const otherDir = mkdtempSync(join(tmpdir(), 'zn-assn-rev-'));
    try {
      expect(
        reason(() =>
          client.verifyNotification(
            signAppleNotification(makePki(otherDir), {
              notificationType: 'REFUND_REVERSED',
              transaction: refundedTx(),
            }),
          ),
        ),
      ).toBe('untrusted_root');
    } finally {
      rmSync(otherDir, { recursive: true, force: true });
    }
  });

  it('REFUND: bildirishnoma va ichki tranzaksiya tekshiriladi (qaytarilgan tranzaksiya bu yerda ruxsat)', () => {
    const n = client.verifyNotification(
      signAppleNotification(pki, {
        notificationType: 'REFUND',
        notificationUUID: 'uuid-1',
        transaction: refundedTx(),
      }),
    );
    expect(n).toMatchObject({
      notificationType: 'REFUND',
      notificationUUID: 'uuid-1',
      environment: 'Production',
      transaction: { transactionId: '2000000999', revocationReason: 0 },
    });
    // Oddiy xarid tekshiruvida qaytarilgan tranzaksiya hamon rad etiladi.
    expect(reason(() => client.verifySignedTransaction(signJws(pki, refundedTx())))).toBe(
      'revoked',
    );
  });

  it('tranzaksiyasiz bildirishnoma (TEST) — transaction = null', () => {
    expect(
      client.verifyNotification(signAppleNotification(pki, { notificationType: 'TEST' }))
        .transaction,
    ).toBeNull();
  });

  it('soxta imzo, boshqa root, bundle, sandbox, ichki tranzaksiya buzilgan — rad', () => {
    const good = signAppleNotification(pki, {
      notificationType: 'REFUND',
      transaction: refundedTx(),
    });
    const [h, , s] = good.split('.');
    const forgedBody = Buffer.from(
      JSON.stringify({
        notificationType: 'REFUND',
        notificationUUID: 'x',
        data: { bundleId: 'uz.zornavo.app' },
      }),
    ).toString('base64url');
    expect(reason(() => client.verifyNotification(`${h}.${forgedBody}.${s}`))).toBe(
      'bad_signature',
    );
    const other = new AppleAppStoreClient(
      config({ APPLE_IAP_BUNDLE_ID: 'uz.zornavo.app', APPLE_IAP_ROOT_CA: pki.otherRootPem }),
    );
    expect(reason(() => other.verifyNotification(good))).toBe('untrusted_root');
    expect(
      reason(() =>
        client.verifyNotification(
          signAppleNotification(pki, {
            notificationType: 'REFUND',
            bundleId: 'com.other',
            transaction: refundedTx(),
          }),
        ),
      ),
    ).toBe('bundle_mismatch');
    expect(
      reason(() =>
        client.verifyNotification(
          signAppleNotification(pki, {
            notificationType: 'REFUND',
            environment: 'Sandbox',
            transaction: refundedTx(),
          }),
        ),
      ),
    ).toBe('sandbox_not_allowed');
    expect(
      reason(() =>
        client.verifyNotification(
          signAppleNotification(pki, {
            notificationType: 'REFUND',
            transaction: refundedTx({ bundleId: 'com.other' }),
          }),
        ),
      ),
    ).toBe('bundle_mismatch');
    // Ichki signedTransactionInfo imzosi buzilgan.
    const inner = signJws(pki, refundedTx());
    const [ih, , is] = inner.split('.');
    const tampered = `${ih}.${Buffer.from(JSON.stringify(refundedTx({ transactionId: 'OTHER' }))).toString('base64url')}.${is}`;
    const outer = signJws(pki, {
      notificationType: 'REFUND',
      notificationUUID: 'u-2',
      data: {
        bundleId: 'uz.zornavo.app',
        environment: 'Production',
        signedTransactionInfo: tampered,
      },
    });
    expect(reason(() => client.verifyNotification(outer))).toBe('bad_signature');
    expect(
      reason(() =>
        client.verifyNotification(signJws(pki, { data: { bundleId: 'uz.zornavo.app' } })),
      ),
    ).toBe('incomplete_notification');
  });
});

describe('Pub/Sub authenticated push (Google OIDC)', () => {
  const original = BillingHttp.fetchImpl;
  const oidc = makeGoogleOidc('kid-a');
  const AUD = 'https://api.zornavo.test/presales/store/google/rtdn';
  const SA = 'rtdn-push@zornavo.iam.gserviceaccount.com';
  let jwksCalls = 0;
  let jwks: { keys: Record<string, unknown>[] } = oidc.jwks;
  const verifier = () =>
    new GooglePushAuthVerifier(
      config({
        GOOGLE_PLAY_PACKAGE_NAME: 'uz.zornavo.app',
        GOOGLE_PLAY_RTDN_AUDIENCE: AUD,
        GOOGLE_PLAY_RTDN_PUSH_SERVICE_ACCOUNT: SA,
      }),
    );
  beforeEach(() => {
    jwksCalls = 0;
    jwks = oidc.jwks;
    BillingHttp.fetchImpl = (async (url: string) => {
      expect(url).toBe('https://www.googleapis.com/oauth2/v3/certs');
      jwksCalls++;
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify(jwks),
        headers: new Headers(),
      };
    }) as unknown as typeof fetch;
  });
  afterEach(() => {
    BillingHttp.fetchImpl = original;
  });
  const reason = async (v: GooglePushAuthVerifier, auth: string | undefined) => {
    try {
      await v.verify(auth);
      return 'ok';
    } catch (e) {
      return e instanceof GooglePushAuthError ? e.reason : `other:${(e as Error).message}`;
    }
  };

  it("to'g'ri token qabul qilinadi; JWKS keshlanadi", async () => {
    const v = verifier();
    const t = signPushToken(oidc, { aud: AUD, email: SA });
    await expect(v.verify(`Bearer ${t}`)).resolves.toMatchObject({ aud: AUD, email: SA });
    await v.verify(`Bearer ${t}`);
    expect(jwksCalls).toBe(1);
  });

  it('auditoriya, service account, email_verified, issuer, muddat, imzo, format — rad', async () => {
    const v = verifier();
    expect(await reason(v, undefined)).toBe('missing_token');
    expect(await reason(v, 'Basic abc')).toBe('missing_token');
    expect(
      await reason(v, `Bearer ${signPushToken(oidc, { aud: 'https://evil.test', email: SA })}`),
    ).toBe('bad_audience');
    expect(
      await reason(
        v,
        `Bearer ${signPushToken(oidc, { aud: AUD, email: 'someone@evil.iam.gserviceaccount.com' })}`,
      ),
    ).toBe('bad_service_account');
    expect(
      await reason(
        v,
        `Bearer ${signPushToken(oidc, { aud: AUD, email: SA, email_verified: false })}`,
      ),
    ).toBe('bad_service_account');
    expect(
      await reason(
        v,
        `Bearer ${signPushToken(oidc, { aud: AUD, email: SA, iss: 'https://evil.test' })}`,
      ),
    ).toBe('bad_issuer');
    const past = Math.floor(Date.now() / 1000) - 7200;
    expect(
      await reason(
        v,
        `Bearer ${signPushToken(oidc, { aud: AUD, email: SA, iat: past - 3600, exp: past })}`,
      ),
    ).toBe('expired');
    const attacker = makeGoogleOidc('kid-a');
    expect(await reason(v, `Bearer ${signPushToken(attacker, { aud: AUD, email: SA })}`)).toBe(
      'bad_signature',
    );
    expect(await reason(v, 'Bearer a.b')).toBe('malformed');
  });

  it("noma'lum kid — JWKS bir marta yangilanadi (Google kalit almashtirishi)", async () => {
    const v = verifier();
    await v.verify(`Bearer ${signPushToken(oidc, { aud: AUD, email: SA })}`);
    const rotated = makeGoogleOidc('kid-b');
    jwks = { keys: [...oidc.jwks.keys, ...rotated.jwks.keys] };
    await expect(
      v.verify(`Bearer ${signPushToken(rotated, { aud: AUD, email: SA })}`),
    ).resolves.toBeTruthy();
    expect(jwksCalls).toBe(2);
    expect(
      await reason(v, `Bearer ${signPushToken(rotated, { aud: AUD, email: SA }, 'kid-zzz')}`),
    ).toBe('unknown_kid');
  });
});

describe('RTDN tanasi', () => {
  it("voidedPurchaseNotification o'qiladi", () => {
    const r = parseDeveloperNotification(
      pubsubPush(
        {
          version: '1.0',
          packageName: 'uz.zornavo.app',
          eventTimeMillis: '1766570000000',
          voidedPurchaseNotification: {
            purchaseToken: 'tok',
            orderId: 'GPA.1',
            productType: 2,
            refundType: 1,
          },
        },
        'm-1',
      ),
    );
    expect(r).toEqual({
      messageId: 'm-1',
      notification: expect.objectContaining({
        packageName: 'uz.zornavo.app',
        voidedPurchaseNotification: {
          purchaseToken: 'tok',
          orderId: 'GPA.1',
          productType: 2,
          refundType: 1,
        },
      }),
    });
  });

  it('yaroqsiz tana — null', () => {
    expect(parseDeveloperNotification({})).toBeNull();
    expect(
      parseDeveloperNotification({ message: { data: Buffer.from('not json').toString('base64') } }),
    ).toBeNull();
    expect(parseDeveloperNotification(pubsubPush({ version: '1.0' }))).toBeNull();
  });
});

describe('GooglePlayClient.listVoided', () => {
  const original = BillingHttp.fetchImpl;
  afterEach(() => {
    BillingHttp.fetchImpl = original;
  });

  it("sahifalab hammasini oladi (type=0, vaqt oralig'i)", async () => {
    const { generateKeyPairSync } = await import('node:crypto');
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const sa = JSON.stringify({
      client_email: 'svc@test.iam.gserviceaccount.com',
      private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    });
    const urls: string[] = [];
    BillingHttp.fetchImpl = (async (url: string) => {
      urls.push(url);
      const json = (body: unknown) => ({
        ok: true,
        status: 200,
        text: async () => JSON.stringify(body),
        headers: new Headers(),
      });
      if (url.includes('oauth2')) return json({ access_token: 'ya29.test', expires_in: 3600 });
      if (!url.includes('token='))
        return json({
          voidedPurchases: [{ orderId: 'GPA.1', voidedTimeMillis: '1' }],
          tokenPagination: { nextPageToken: 'p2' },
        });
      return json({ voidedPurchases: [{ orderId: 'GPA.2', voidedTimeMillis: '2' }] });
    }) as unknown as typeof fetch;
    const c = new GooglePlayClient(
      config({
        GOOGLE_PLAY_PACKAGE_NAME: 'uz.zornavo.app',
        GOOGLE_PLAY_SERVICE_ACCOUNT_JSON: Buffer.from(sa).toString('base64'),
      }),
    );
    const r = await c.listVoided(1000, 2000);
    expect(r.map((v) => v.orderId)).toEqual(['GPA.1', 'GPA.2']);
    expect(urls[1]).toBe(
      'https://androidpublisher.googleapis.com/androidpublisher/v3/applications/uz.zornavo.app/purchases/voidedpurchases?startTime=1000&endTime=2000&type=0&maxResults=1000',
    );
    expect(urls[2]).toContain('&token=p2');
  });
});
