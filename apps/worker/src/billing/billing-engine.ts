/**
 * Obuna billing dvigateli — INTEGRATSIYA NUQTASI (W6: `apps/api/src/billing`). To'lov provayderlari (Payme, Click,
 * Uzum ...), karta tokenlari, chek (fiskal) va `users.premium_until` qayta hisoblash — API servisida; worker faqat
 * vaqtida chaqiradi. API servisi tayyor bo'lgach `worker.module.ts` da:
 *
 *   import { SubscriptionsService } from '../../api/src/billing/subscriptions.service';
 *   { provide: BILLING_ENGINE, inject: [SubscriptionsService], useFactory: (s) => ({
 *       renew: (id) => s.renew(id), expire: (id) => s.expire(id) }) }
 *
 * Kontrakt: ikkala metod idempotent (bir davr uchun ikki marta yechmaydi — `payments` dagi partial unique
 * `(subscription_id, billing_period_start)` ham himoya qiladi) va natija holatini qaytaradi.
 */
export interface BillingEngine {
  /** Avtomatik yangilash: saqlangan karta orqali keyingi davr to'lovi. */
  renew(subscriptionId: string): Promise<{ status: 'renewed' | 'failed' | 'skipped'; reason?: string }>;
  /** Davr (va grace) tugagan obunani yopish, premium_until ni qayta hisoblash. */
  expire(subscriptionId: string): Promise<{ status: 'expired' | 'skipped'; reason?: string }>;
}

export const BILLING_ENGINE = Symbol('BILLING_ENGINE');

export class BillingEngineMissingError extends Error {
  constructor() {
    super('billing dvigateli ulanmagan (apps/api/src/billing servisini BILLING_ENGINE ga bog\'lang)');
    this.name = 'BillingEngineMissingError';
  }
}

export class BillingEngineNotIntegrated implements BillingEngine {
  async renew(): Promise<never> {
    throw new BillingEngineMissingError();
  }
  async expire(): Promise<never> {
    throw new BillingEngineMissingError();
  }
}
