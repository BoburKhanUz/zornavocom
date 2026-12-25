import type { Purchase } from 'expo-iap';

/**
 * Do'kon ichidagi xarid (iOS StoreKit 2 / Android Play Billing) uchun interfeys. Ishlab chiqarishda `expo-iap`
 * (config plugin bilan, dev client / EAS build kerak — Expo Go'da native modul yo'q); testlar va mock rejimda —
 * `createMockStoreBilling`. Xarid tasdig'i doim serverda: ilova faqat JWS/purchase token'ni yuboradi va server
 * tasdiqlagandan keyingina tranzaksiyani yakunlaydi (`finish`) — aks holda do'kon uni qayta yetkazadi (tiklash).
 */
export interface StorePurchase {
  platform: 'ios' | 'android';
  productId: string;
  /** iOS — StoreKit 2 `jwsRepresentation`; Android — `purchaseToken`. */
  token: string;
  /** Native obyekt (`finish` uchun). */
  native?: unknown;
}

export interface StoreAccount {
  /** iOS `appAccountToken` — foydalanuvchi UUID'i (server JWS ichida tekshiradi). */
  appAccountToken: string;
  /** Android `obfuscatedAccountId` — sha256(`zornavo:<userId>`) hex (server tekshiradi). */
  obfuscatedAccountId: string;
}

export class StoreBillingError extends Error {
  constructor(
    readonly reason: 'cancelled' | 'pending' | 'unavailable' | 'failed',
    message: string = reason,
  ) {
    super(message);
    this.name = 'StoreBillingError';
  }
}

export interface StoreBilling {
  /** Do'kon ulanishi bor va mahsulot mavjudmi. */
  available(productId: string): Promise<boolean>;
  buy(productId: string, account: StoreAccount): Promise<StorePurchase>;
  /** Server tasdiqlagandan keyin (consumable: bir xil narx pog'onasi keyingi presale'larda qayta sotiladi). */
  finish(p: StorePurchase): Promise<void>;
  /** Yakunlanmagan xaridlar (ilova xarid paytida yopilgan bo'lsa — qayta tekshirish uchun). */
  unfinished(): Promise<StorePurchase[]>;
}

type ExpoIap = typeof import('expo-iap');

const toStorePurchase = (p: Purchase, platform: 'ios' | 'android'): StorePurchase | null => {
  const token = p.purchaseToken ?? null;
  return token ? { platform, productId: p.productId, token, native: p } : null;
};

/** `expo-iap` adapteri. `load` — testlarda modulni almashtirish uchun. */
// Native modul faqat kerak bo'lganda yuklanadi (web/jest'da import qilinmaydi).
// eslint-disable-next-line @typescript-eslint/no-require-imports
const loadExpoIap = (): ExpoIap => require('expo-iap') as ExpoIap;

export function createExpoIapBilling(
  platform: 'ios' | 'android',
  load: () => ExpoIap = loadExpoIap,
  timeoutMs = 10 * 60_000,
): StoreBilling {
  let connected: Promise<unknown> | null = null;
  const iap = () => load();
  const connect = () => {
    connected ??= iap()
      .initConnection()
      .catch((e: unknown) => {
        connected = null;
        throw new StoreBillingError('unavailable', e instanceof Error ? e.message : String(e));
      });
    return connected;
  };

  return {
    async available(productId) {
      try {
        await connect();
        const list = await iap().fetchProducts({ skus: [productId], type: 'in-app' });
        return Array.isArray(list) && list.some((p) => (p as { id?: string }).id === productId);
      } catch {
        return false;
      }
    },

    async buy(productId, account) {
      await connect();
      // Android: requestPurchase'dan oldin mahsulot tafsilotlari yuklangan bo'lishi shart.
      await iap().fetchProducts({ skus: [productId], type: 'in-app' });
      return new Promise<StorePurchase>((resolve, reject) => {
        let done = false;
        const finish = (fn: () => void) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          ok.remove();
          bad.remove();
          fn();
        };
        const timer = setTimeout(
          () => finish(() => reject(new StoreBillingError('failed', 'timeout'))),
          timeoutMs,
        );
        const ok = iap().purchaseUpdatedListener((p) => {
          if (p.productId !== productId) return;
          if (p.purchaseState === 'pending')
            return finish(() => reject(new StoreBillingError('pending')));
          const sp = toStorePurchase(p, platform);
          finish(() => (sp ? resolve(sp) : reject(new StoreBillingError('failed', 'no token'))));
        });
        const bad = iap().purchaseErrorListener((e) => {
          if (e.productId && e.productId !== productId) return;
          const code = String(e.code ?? '');
          const reason =
            code === 'user-cancelled' ? 'cancelled' : code === 'pending' ? 'pending' : 'failed';
          finish(() => reject(new StoreBillingError(reason, e.message)));
        });
        iap()
          .requestPurchase({
            type: 'in-app',
            request: {
              apple: { sku: productId, appAccountToken: account.appAccountToken },
              google: { skus: [productId], obfuscatedAccountId: account.obfuscatedAccountId },
            },
          })
          .catch((e: unknown) =>
            finish(() =>
              reject(
                e instanceof StoreBillingError
                  ? e
                  : new StoreBillingError('failed', e instanceof Error ? e.message : String(e)),
              ),
            ),
          );
      });
    },

    async finish(p) {
      await iap().finishTransaction({ purchase: p.native as Purchase, isConsumable: true });
    },

    async unfinished() {
      await connect();
      const list = await iap().getAvailablePurchases();
      return list
        .map((p) => toStorePurchase(p, platform))
        .filter((p): p is StorePurchase => p !== null);
    },
  };
}

/** Mock (testlar, mock rejim, web): darhol muvaffaqiyatli xarid; `fail` — xato sababi. */
export function createMockStoreBilling(
  platform: 'ios' | 'android',
  opts: { fail?: StoreBillingError['reason']; products?: string[] } = {},
) {
  const finished: string[] = [];
  const pending: StorePurchase[] = [];
  const billing: StoreBilling & { finished: string[] } = {
    finished,
    available: async (productId) => !opts.products || opts.products.includes(productId),
    async buy(productId) {
      if (opts.fail) throw new StoreBillingError(opts.fail);
      const p: StorePurchase = {
        platform,
        productId,
        token: `mock-${platform}-${productId}-${'x'.repeat(48)}`,
      };
      pending.push(p);
      return p;
    },
    async finish(p) {
      finished.push(p.token);
      const i = pending.indexOf(p);
      if (i >= 0) pending.splice(i, 1);
    },
    unfinished: async () => [...pending],
  };
  return billing;
}
