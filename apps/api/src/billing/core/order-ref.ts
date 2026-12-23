import { randomInt } from 'node:crypto';

/**
 * Ichki buyurtma raqami (`payments.order_ref`): Payme `account.order_id`, Click `merchant_trans_id`,
 * Uzum `params.orderId`, Octo `shop_transaction_id`. Faqat raqamlar — barcha provayderlar qabul qiladi
 * (Click ilovasida qo'lda kiritish ham oson). 16 xona: 8 xonali vaqt (soniya, 10^8 modul — ~3 yilda aylanadi)
 * + 8 xonali tasodifiy. Avval 10+6 edi: bir soniyada 10^6 variant — yuklamada to'qnashuv ehtimoli sezilarli edi.
 * DB'dagi unikal indeks oxirgi himoya; `createPayment` mavjudlikni tekshirib qayta urinadi.
 */
export function newOrderRef(now = new Date()): string {
  const ts = (Math.floor(now.getTime() / 1000) % 100_000_000).toString().padStart(8, '0');
  return `${ts}${randomInt(0, 100_000_000).toString().padStart(8, '0')}`;
}

export const ORDER_REF_RE = /^\d{16}$/;
