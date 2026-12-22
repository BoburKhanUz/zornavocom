import { randomInt } from 'node:crypto';

/**
 * Ichki buyurtma raqami (`payments.order_ref`): Payme `account.order_id`, Click `merchant_trans_id`,
 * Uzum `params.orderId`, Octo `shop_transaction_id`. Faqat raqamlar — barcha provayderlar qabul qiladi
 * (Click ilovasida qo'lda kiritish ham oson). 16 xona: 10 xonali vaqt (soniya) + 6 xonali tasodifiy.
 */
export function newOrderRef(now = new Date()): string {
  const ts = Math.floor(now.getTime() / 1000).toString().padStart(10, '0');
  return `${ts}${randomInt(0, 1_000_000).toString().padStart(6, '0')}`;
}

export const ORDER_REF_RE = /^\d{16}$/;
