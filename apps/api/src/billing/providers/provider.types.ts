import type { Payment } from '@prisma/client';
import type { CheckoutProvider } from '@zornavo/shared';

export interface RedirectContext {
  payment: Payment;
  returnUrl: string;
  description: string;
  locale: string;
  userId: string;
}

export interface ChargeResult {
  status: 'succeeded' | 'pending' | 'failed';
  providerTransactionId?: string;
  failureCode?: string;
  failureMessage?: string;
  /** payments.metadata ga qo'shiladigan maydonlar (masalan, Payme cheki ID). */
  meta?: Record<string, unknown>;
}

export interface RefundResult {
  providerRefundId: string;
  status: 'succeeded' | 'pending';
  raw?: unknown;
}

/**
 * Har bir to'lov provayderi adapteri: checkout havolasi, (bo'lsa) saqlangan karta bilan yechish va qaytarish.
 * Kiruvchi callback protokollari (Payme JSON-RPC, Click prepare/complete, Uzum, Octo) alohida servislarda.
 */
export interface PaymentProviderAdapter {
  readonly provider: CheckoutProvider;
  isConfigured(): boolean;
  createRedirect(ctx: RedirectContext): Promise<string>;
  /** Saqlangan karta tokeni bilan yechish (rekurrent). Yo'q bo'lsa — qo'lda uzaytirish eslatmasi. */
  chargeSaved?(payment: Payment, token: string): Promise<ChargeResult>;
  /** Provayder API orqali qaytarish. Yo'q bo'lsa — merchant kabineti orqali (admin qo'lda) va `manual` holat. */
  refund?(payment: Payment, amountMinor: bigint, reason: string): Promise<RefundResult>;
}

export const PAYMENT_PROVIDER_ADAPTERS = Symbol('PAYMENT_PROVIDER_ADAPTERS');
