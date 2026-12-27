import type { PresalePurchaseStatusView } from '@zornavo/shared';
import type { MobilePresaleApi } from './api';
import {
  StoreBillingError,
  type StoreAccount,
  type StoreBilling,
  type StorePurchase,
} from './storeBilling';

/** Android `obfuscatedAccountId`: sha256(`zornavo:<userId>`) hex — API `googleObfuscatedAccountId` bilan bir xil. */
export async function storeAccountFor(
  userId: string,
  sha256Hex: (s: string) => Promise<string>,
): Promise<StoreAccount> {
  return { appAccountToken: userId, obfuscatedAccountId: await sha256Hex(`zornavo:${userId}`) };
}

async function verify(
  api: MobilePresaleApi,
  presaleId: string,
  p: StorePurchase,
): Promise<PresalePurchaseStatusView> {
  return p.platform === 'ios'
    ? api.verifyApple(presaleId, p.token)
    : api.verifyGoogle(presaleId, p.productId, p.token);
}

/**
 * Do'kon orqali xarid: do'kon oynasi → serverda tekshirish → faqat muvaffaqiyatli tekshiruvdan keyin `finish`.
 * Server rad etsa (`STORE_VERIFICATION_FAILED`, `ALREADY_PURCHASED` va h.k.) tranzaksiya yakunlanmaydi:
 * keyingi ochilishda `recoverStorePurchases` qayta yuboradi (pul yo'qolmaydi; server takroriy tokenni tanib qaytaradi).
 */
export async function runStorePurchase(
  deps: { api: MobilePresaleApi; billing: StoreBilling },
  input: { presaleId: string; productId: string; account: StoreAccount },
): Promise<PresalePurchaseStatusView> {
  if (!(await deps.billing.available(input.productId))) throw new StoreBillingError('unavailable');
  const p = await deps.billing.buy(input.productId, input.account);
  const status = await verify(deps.api, input.presaleId, p);
  if (status.status === 'paid') await deps.billing.finish(p);
  return status;
}

/** Yakunlanmagan xaridlarni shu presale uchun qayta tekshirish (ilova xarid paytida yopilgan bo'lsa). */
export async function recoverStorePurchases(
  deps: { api: MobilePresaleApi; billing: StoreBilling },
  presaleId: string,
  productId: string,
): Promise<PresalePurchaseStatusView | null> {
  const list = (await deps.billing.unfinished()).filter((p) => p.productId === productId);
  let last: PresalePurchaseStatusView | null = null;
  for (const p of list) {
    try {
      const s = await verify(deps.api, presaleId, p);
      if (s.status === 'paid') {
        await deps.billing.finish(p);
        last = s;
      }
    } catch {
      /* keyingi ochilishda yana urinadi */
    }
  }
  return last;
}
