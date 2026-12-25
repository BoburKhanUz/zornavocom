import { createHash } from 'crypto';
import {
  createHttpPresaleApi,
  countdownParts,
  payMoreExtra,
  type MobilePresaleApi,
} from '@/presale/api';
import { recoverStorePurchases, runStorePurchase, storeAccountFor } from '@/presale/flow';
import { createMockPresaleApi, MOCK_PRESALE_ID } from '@/presale/mock';
import { presalePlatform } from '@/presale/platform';
import {
  createExpoIapBilling,
  createMockStoreBilling,
  StoreBillingError,
} from '@/presale/storeBilling';
import en from '@/presale/locales/en';
import ru from '@/presale/locales/ru';
import uzCyrl from '@/presale/locales/uz-Cyrl';
import uzLatn from '@/presale/locales/uz-Latn';
import { clearKeyTokens, keyHeadersFor, rememberKeyToken } from '@/lib/streamKeyTokens';
import { validateDeepLink } from '@/lib/deeplink';

const mockCalls: {
  method: string;
  path: string;
  body?: unknown;
  o?: { auth?: string; headers?: Record<string, string> };
}[] = [];
jest.mock('@/api', () => ({
  client: {
    get: async (path: string, o: unknown) => {
      mockCalls.push({ method: 'GET', path, o: o as never });
      return { items: [] };
    },
    post: async (path: string, body: unknown, o: unknown) => {
      mockCalls.push({ method: 'POST', path, body, o: o as never });
      return {};
    },
    del: async (path: string, o: unknown) => {
      mockCalls.push({ method: 'DELETE', path, o: o as never });
      return {};
    },
  },
}));

const USER = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const PAID = {
  purchaseId: 'p',
  presaleId: MOCK_PRESALE_ID,
  albumId: 'a',
  status: 'paid' as const,
  supporterNumber: 7,
  amountUzs: 15_000,
  fiscalReceiptUrl: null,
};

function fakeApi(status: 'paid' | 'pending' = 'paid') {
  const calls: string[] = [];
  const api = {
    verifyApple: jest.fn(
      async (_id: string, jws: string) => (
        calls.push(`apple:${jws.slice(0, 8)}`),
        { ...PAID, status }
      ),
    ),
    verifyGoogle: jest.fn(
      async (_id: string, productId: string) => (
        calls.push(`google:${productId}`),
        { ...PAID, status }
      ),
    ),
  } as unknown as MobilePresaleApi;
  return { api, calls };
}

describe('presale: sof mantiq', () => {
  it("ko'proq to'lash: ×2/×3, o'z summasi, maksimum", () => {
    expect(payMoreExtra(10_000, 90_000, null)).toBe(0);
    expect(payMoreExtra(10_000, 90_000, { multiplier: 2 })).toBe(10_000);
    expect(payMoreExtra(10_000, 90_000, { multiplier: 3 })).toBe(20_000);
    expect(payMoreExtra(10_000, 90_000, { custom: 5_500.7 })).toBe(5_500);
    expect(payMoreExtra(10_000, 15_000, { custom: 99_000 })).toBe(15_000);
  });
  it('teskari sanoq', () => {
    const now = Date.parse('2027-01-01T00:00:00Z');
    expect(countdownParts('2027-01-04T07:42:05Z', now)).toEqual({ d: 3, h: 7, m: 42, s: 5 });
    expect(countdownParts('2026-12-31T00:00:00Z', now)).toBeNull();
  });
  it('platforma → kanal sozlamasi (reviewer aniqlash yo‘q — faqat OS va build turi)', () => {
    expect(presalePlatform('ios', undefined)).toBe('ios');
    expect(presalePlatform('android', 'play')).toBe('android_play');
    expect(presalePlatform('android', undefined)).toBe('android_play');
    expect(presalePlatform('android', 'apk')).toBe('android_apk');
    expect(presalePlatform('web', undefined)).toBe('web');
  });
  it('do‘kon hisobi: iOS appAccountToken = userId, Android sha256(zornavo:userId) — API bilan bir xil', async () => {
    const sha = async (s: string) => createHash('sha256').update(s).digest('hex');
    const a = await storeAccountFor(USER, sha);
    expect(a.appAccountToken).toBe(USER);
    expect(a.obfuscatedAccountId).toBe(
      createHash('sha256').update(`zornavo:${USER}`).digest('hex'),
    );
    expect(a.obfuscatedAccountId).toHaveLength(64);
  });
});

describe('presale: do‘kon xaridi oqimi', () => {
  const account = { appAccountToken: USER, obfuscatedAccountId: 'x'.repeat(64) };
  it('iOS: xarid → serverda JWS tekshiruvi → faqat paid bo‘lsa finish', async () => {
    const { api, calls } = fakeApi('paid');
    const billing = createMockStoreBilling('ios');
    const r = await runStorePurchase(
      { api, billing },
      { presaleId: MOCK_PRESALE_ID, productId: 'tier15', account },
    );
    expect(r.status).toBe('paid');
    expect(calls).toEqual(['apple:mock-ios']);
    expect(billing.finished).toHaveLength(1);
  });
  it('Android: purchaseToken + productId; server tasdiqlamasa tranzaksiya yakunlanmaydi va keyin tiklanadi', async () => {
    const pending = fakeApi('pending');
    const billing = createMockStoreBilling('android');
    await runStorePurchase(
      { api: pending.api, billing },
      { presaleId: MOCK_PRESALE_ID, productId: 'tier15', account },
    );
    expect(pending.calls).toEqual(['google:tier15']);
    expect(billing.finished).toHaveLength(0);
    const ok = fakeApi('paid');
    const rec = await recoverStorePurchases({ api: ok.api, billing }, MOCK_PRESALE_ID, 'tier15');
    expect(rec?.status).toBe('paid');
    expect(billing.finished).toHaveLength(1);
    expect(await billing.unfinished()).toEqual([]);
  });
  it('bekor qilish / mavjud emas — server chaqirilmaydi', async () => {
    const { api, calls } = fakeApi();
    await expect(
      runStorePurchase(
        { api, billing: createMockStoreBilling('ios', { fail: 'cancelled' }) },
        { presaleId: 'x', productId: 'p', account },
      ),
    ).rejects.toMatchObject({ reason: 'cancelled' });
    await expect(
      runStorePurchase(
        { api, billing: createMockStoreBilling('ios', { products: ['other'] }) },
        { presaleId: 'x', productId: 'p', account },
      ),
    ).rejects.toBeInstanceOf(StoreBillingError);
    expect(calls).toEqual([]);
  });
});

describe('presale: expo-iap adapteri (soxta native modul)', () => {
  function fakeIap() {
    let onOk: ((p: unknown) => void) | null = null;
    let onErr: ((e: unknown) => void) | null = null;
    const m = {
      initConnection: jest.fn(async () => true),
      fetchProducts: jest.fn(async () => [{ id: 'tier15' }]),
      requestPurchase: jest.fn(async () => null),
      finishTransaction: jest.fn(async () => undefined),
      getAvailablePurchases: jest.fn(async () => [
        { productId: 'tier15', purchaseToken: 'tok-unfinished', purchaseState: 'purchased' },
      ]),
      purchaseUpdatedListener: jest.fn(
        (fn: (p: unknown) => void) => ((onOk = fn), { remove: jest.fn() }),
      ),
      purchaseErrorListener: jest.fn(
        (fn: (e: unknown) => void) => ((onErr = fn), { remove: jest.fn() }),
      ),
    };
    return { m, emit: (p: unknown) => onOk?.(p), fail: (e: unknown) => onErr?.(e) };
  }
  const account = { appAccountToken: USER, obfuscatedAccountId: 'h'.repeat(64) };

  it('buy: hisob identifikatorlari bilan so‘raydi, listener natijasini qaytaradi, finish — consumable', async () => {
    const f = fakeIap();
    const billing = createExpoIapBilling('ios', () => f.m as never);
    expect(await billing.available('tier15')).toBe(true);
    const p = billing.buy('tier15', account);
    await new Promise((r) => setTimeout(r, 0));
    expect(f.m.requestPurchase).toHaveBeenCalledWith({
      type: 'in-app',
      request: {
        apple: { sku: 'tier15', appAccountToken: USER },
        google: { skus: ['tier15'], obfuscatedAccountId: 'h'.repeat(64) },
      },
    });
    f.emit({ productId: 'other', purchaseToken: 'zzz', purchaseState: 'purchased' });
    f.emit({ productId: 'tier15', purchaseToken: 'jws.payload.sig', purchaseState: 'purchased' });
    const r = await p;
    expect(r).toMatchObject({ platform: 'ios', productId: 'tier15', token: 'jws.payload.sig' });
    await billing.finish(r);
    expect(f.m.finishTransaction).toHaveBeenCalledWith({ purchase: r.native, isConsumable: true });
    expect((await billing.unfinished()).map((x) => x.token)).toEqual(['tok-unfinished']);
  });
  it('xato kodlari: user-cancelled → cancelled, pending holati → pending', async () => {
    const f = fakeIap();
    const billing = createExpoIapBilling('android', () => f.m as never);
    const a = billing.buy('tier15', account);
    await new Promise((r) => setTimeout(r, 0));
    f.fail({ code: 'user-cancelled', message: 'x', productId: 'tier15' });
    await expect(a).rejects.toMatchObject({ reason: 'cancelled' });
    const b = billing.buy('tier15', account);
    await new Promise((r) => setTimeout(r, 0));
    f.emit({ productId: 'tier15', purchaseToken: 'tok', purchaseState: 'pending' });
    await expect(b).rejects.toMatchObject({ reason: 'pending' });
  });
  it('ulanish bo‘lmasa — unavailable', async () => {
    const f = fakeIap();
    f.m.initConnection.mockRejectedValueOnce(new Error('no store'));
    const billing = createExpoIapBilling('ios', () => f.m as never);
    expect(await billing.available('tier15')).toBe(false);
  });
});

describe('presale: HTTP klient', () => {
  beforeEach(() => mockCalls.splice(0));
  it('platforma, returnTo=mobile, Idempotency-Key va do‘kon tekshiruvi yo‘llari', async () => {
    const api = createHttpPresaleApi();
    await api.view('abc', 'android_play');
    await api
      .checkout('abc', { provider: 'click', payMoreUzs: 5000, platform: 'android_apk' }, 'key-1')
      .catch(() => undefined);
    await api.verifyApple('abc', 'jws').catch(() => undefined);
    await api.verifyGoogle('abc', 'tier', 'tok').catch(() => undefined);
    await api.remind('abc', false).catch(() => undefined);
    expect(mockCalls.map((c) => `${c.method} ${c.path}`)).toEqual([
      'GET /presales/abc?platform=android_play',
      'POST /presales/abc/checkout',
      'POST /presales/abc/store/apple',
      'POST /presales/abc/store/google',
      'DELETE /presales/abc/remind',
    ]);
    expect(mockCalls[1]!.body).toEqual({
      provider: 'click',
      payMoreUzs: 5000,
      platform: 'android_apk',
      returnTo: 'mobile',
    });
    expect(mockCalls[1]!.o?.headers).toEqual({ 'Idempotency-Key': 'key-1' });
    expect(mockCalls[3]!.body).toEqual({ productId: 'tier', purchaseToken: 'tok' });
  });
});

describe('presale: mock API va kanallar', () => {
  it('web_only: provayder ham, do‘kon mahsuloti ham yo‘q; local: provayderlar bor', async () => {
    jest.useFakeTimers();
    const run = async <T>(p: Promise<T>) => (await jest.advanceTimersByTimeAsync(200), p);
    const web = await run(createMockPresaleApi('web_only').view(MOCK_PRESALE_ID, 'ios'));
    expect(web.purchase).toEqual({ channel: 'web_only', providers: [], storeProductId: null });
    const local = createMockPresaleApi('local');
    expect(
      (await run(local.view(MOCK_PRESALE_ID, 'android_apk'))).purchase.providers.length,
    ).toBeGreaterThan(0);
    await expect(run(local.tracks(MOCK_PRESALE_ID))).rejects.toMatchObject({ statusCode: 403 });
    await run(
      local.checkout(
        MOCK_PRESALE_ID,
        { provider: 'click', payMoreUzs: 0, platform: 'android_apk' },
        'k',
      ),
    );
    expect((await run(local.purchase('x'))).status).toBe('paid');
    expect(await run(local.tracks(MOCK_PRESALE_ID))).toHaveLength(1);
    jest.useRealTimers();
  });
});

describe('presale: kalit tokenlari (faqat xotirada)', () => {
  afterEach(clearKeyTokens);
  it('navbat kaliti bo‘yicha sarlavhalar; muddati o‘tsa — yo‘q', () => {
    const now = Date.now();
    rememberKeyToken(
      't1',
      { token: 'abc.def', expiresAt: new Date(now + 60_000).toISOString() },
      'dev-1',
    );
    expect(keyHeadersFor('t1:5', now)).toEqual({
      'x-zn-key-token': 'abc.def',
      'X-Device-Id': 'dev-1',
    });
    expect(keyHeadersFor('t1', now + 61_000)).toBeUndefined();
    rememberKeyToken('t2', { token: 'x.y', expiresAt: new Date(now + 60_000).toISOString() }, null);
    rememberKeyToken('t2', undefined, null);
    expect(keyHeadersFor('t2', now)).toBeUndefined();
  });
});

describe('presale: deep link', () => {
  it('artist havolasi va to‘lovdan qaytish', () => {
    expect(validateDeepLink(`https://zornavo.com/presale/${USER}`)).toBe(`/presale/${USER}`);
    expect(
      validateDeepLink(`zornavo://presale/return?purchaseId=${USER}&paymentId=${USER}&x=1`),
    ).toBe(`/presale/return?paymentId=${USER}&purchaseId=${USER}`);
    expect(validateDeepLink('zornavo://presale/return?purchaseId=bad')).toBe('/presale/return');
    expect(validateDeepLink('https://zornavo.com/presale/not-a-uuid')).toBeNull();
  });
});

describe('presale: tarjimalar', () => {
  const keys = (o: object, p = ''): string[] =>
    Object.entries(o).flatMap(([k, v]) =>
      typeof v === 'object' ? keys(v as object, `${p}${k}.`) : [`${p}${k}`],
    );
  it('4 tilda bir xil kalitlar', () => {
    const base = keys(uzLatn).sort();
    for (const l of [uzCyrl, ru, en]) expect(keys(l).sort()).toEqual(base);
  });
  it('web_only matnlarida havola ham, narx ham yo‘q', () => {
    for (const l of [uzLatn, uzCyrl, ru, en]) {
      for (const s of [l.webOnly, l.webOnlyText]) {
        expect(s).not.toMatch(/https?:|www\.|\.com|\d|so[ʻ']m|сум|сўм|UZS/i);
      }
    }
  });
});
