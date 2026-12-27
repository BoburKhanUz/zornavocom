/** Payme Merchant API xato kodlari (https://developer.help.paycom.uz/metody-merchant-api/oshibki-errors). */
export const PAYME_ERRORS = {
  TRANSPORT: -32300,
  PARSE: -32700,
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  INSUFFICIENT_PRIVILEGE: -32504,
  SYSTEM: -32400,
  INVALID_AMOUNT: -31001,
  TRANSACTION_NOT_FOUND: -31003,
  CANT_CANCEL: -31007,
  CANT_PERFORM: -31008,
  /** -31050..-31099: hisob (account) xatolari. */
  ORDER_NOT_FOUND: -31050,
  ORDER_NOT_PAYABLE: -31051,
  ORDER_BUSY: -31052,
} as const;

const MESSAGES: Record<number, { uz: string; ru: string; en: string }> = {
  [PAYME_ERRORS.TRANSPORT]: {
    uz: 'Faqat POST soʻrov',
    ru: 'Метод запроса должен быть POST',
    en: 'Request method must be POST',
  },
  [PAYME_ERRORS.PARSE]: { uz: 'JSON xato', ru: 'Ошибка парсинга JSON', en: 'Parse error' },
  [PAYME_ERRORS.INVALID_REQUEST]: {
    uz: 'Soʻrov notoʻgʻri',
    ru: 'Неверный запрос',
    en: 'Invalid request',
  },
  [PAYME_ERRORS.METHOD_NOT_FOUND]: {
    uz: 'Metod topilmadi',
    ru: 'Метод не найден',
    en: 'Method not found',
  },
  [PAYME_ERRORS.INSUFFICIENT_PRIVILEGE]: {
    uz: 'Ruxsat yoʻq',
    ru: 'Недостаточно привилегий',
    en: 'Insufficient privilege',
  },
  [PAYME_ERRORS.SYSTEM]: { uz: 'Tizim xatosi', ru: 'Системная ошибка', en: 'System error' },
  [PAYME_ERRORS.INVALID_AMOUNT]: {
    uz: 'Summa notoʻgʻri',
    ru: 'Неверная сумма',
    en: 'Invalid amount',
  },
  [PAYME_ERRORS.TRANSACTION_NOT_FOUND]: {
    uz: 'Tranzaksiya topilmadi',
    ru: 'Транзакция не найдена',
    en: 'Transaction not found',
  },
  [PAYME_ERRORS.CANT_CANCEL]: {
    uz: 'Bekor qilib boʻlmaydi',
    ru: 'Невозможно отменить транзакцию',
    en: 'Unable to cancel transaction',
  },
  [PAYME_ERRORS.CANT_PERFORM]: {
    uz: 'Amalni bajarib boʻlmaydi',
    ru: 'Невозможно выполнить операцию',
    en: 'Unable to perform operation',
  },
  [PAYME_ERRORS.ORDER_NOT_FOUND]: {
    uz: 'Buyurtma topilmadi',
    ru: 'Заказ не найден',
    en: 'Order not found',
  },
  [PAYME_ERRORS.ORDER_NOT_PAYABLE]: {
    uz: 'Buyurtmani toʻlab boʻlmaydi',
    ru: 'Заказ не может быть оплачен',
    en: 'Order cannot be paid',
  },
  [PAYME_ERRORS.ORDER_BUSY]: {
    uz: 'Buyurtma toʻlov kutmoqda',
    ru: 'Заказ ожидает оплаты',
    en: 'Order is awaiting payment',
  },
};

export class PaymeError {
  constructor(
    readonly code: number,
    readonly data?: string,
  ) {}
  toJSON() {
    return {
      code: this.code,
      message: MESSAGES[this.code] ?? MESSAGES[PAYME_ERRORS.SYSTEM],
      ...(this.data ? { data: this.data } : {}),
    };
  }
}

/** Payme cancel sabablari. */
export const PAYME_CANCEL_REASON = { TIMEOUT: 4, REFUND: 5 } as const;
/** Tranzaksiya muddati: yaratilgandan 12 soat (Payme talabi). */
export const PAYME_TX_TIMEOUT_MS = 43_200_000;
