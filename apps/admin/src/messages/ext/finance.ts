import type { DeepStrings } from '@zornavo/panel-ui';

/** "finance" bo'limi matnlari (uz-Latn asosiy; uz-Cyrl avtomatik transliteratsiya). Asosiy lug'atga `xFinance` nomi bilan qo'shiladi. */
export const financeUz = {
  period: 'Davr',
  days: '{n} kun',
  revenue: 'Tushum',
  refunds: 'Qaytarilgan',
  failedRate: "Muvaffaqiyatsiz to'lovlar",
  byPlan: "Tariflar bo'yicha faol obunalar",
  noRevenue: "Bu davrda tushum yo'q",
  noRefunds: "Qaytarishlar yo'q",
  allFreeActive: '"Hamma bepul" rejimi yoqilgan — obuna to\'lovlari olinmaydi',
  refundAmount: "Summa (so'm)",
  refundFull: "Bo'sh qoldirilsa — to'liq qaytariladi",
  refundReason: 'Sabab',
  refundPending: "Qaytarish so'rovi yuborildi — provayder javobi kutilmoqda",
};
export const financeRu: DeepStrings<typeof financeUz> = {
  period: 'Период',
  days: '{n} дн.',
  revenue: 'Выручка',
  refunds: 'Возвраты',
  failedRate: 'Неуспешные платежи',
  byPlan: 'Активные подписки по тарифам',
  noRevenue: 'За этот период выручки нет',
  noRefunds: 'Возвратов нет',
  allFreeActive: 'Включён режим «всё бесплатно» — оплата подписок не взимается',
  refundAmount: 'Сумма (сум)',
  refundFull: 'Оставьте пустым для полного возврата',
  refundReason: 'Причина',
  refundPending: 'Запрос на возврат отправлен — ожидаем ответа провайдера',
};
export const financeEn: DeepStrings<typeof financeUz> = {
  period: 'Period',
  days: '{n} days',
  revenue: 'Revenue',
  refunds: 'Refunded',
  failedRate: 'Failed payments',
  byPlan: 'Active subscriptions by plan',
  noRevenue: 'No revenue in this period',
  noRefunds: 'No refunds',
  allFreeActive: '"Everything free" mode is on — subscriptions are not charged',
  refundAmount: 'Amount (UZS)',
  refundFull: 'Leave empty for a full refund',
  refundReason: 'Reason',
  refundPending: 'Refund requested — waiting for the provider',
};
