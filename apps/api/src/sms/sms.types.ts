export interface SmsSendResult {
  providerMessageId?: string;
  /** Provayder hisoblagan segmentlar soni (narx). Bo'lmasa SmsService o'zi hisoblaydi. */
  segments?: number;
  /** Provayderdagi boshlang'ich holat (masalan OnlineGroup: `queued`). */
  providerStatus?: string;
  /** Idempotent takror: provayder yangi SMS yaratmadi, avvalgisini qaytardi (OnlineGroup 200). */
  duplicate?: boolean;
  raw?: unknown;
}

export type SmsKind = 'transactional' | 'marketing';

/** Bitta yuborish urinishi konteksti (SmsService to'ldiradi). */
export interface SmsSendContext {
  /** Biznes hodisasining barqaror identifikatori: qayta urinishda ikkinchi SMS ketmaydi. */
  idempotencyKey?: string;
  kind?: SmsKind;
  /** Xabar provayder navbatida qancha yashaydi (soniya). */
  ttlSeconds?: number;
  purpose?: string;
  /**
   * 429 kelganda provayder ichida kutib qayta urinish mumkinmi. OTP uchun `false` — darhol keyingi provayderga
   * o'tiladi (foydalanuvchi kutib turibdi); fon xabarlari uchun `true`.
   */
  allowBackoff?: boolean;
}

export interface SmsProviderHealth {
  provider: string;
  configured: boolean;
  ok: boolean;
  latencyMs?: number;
  detail?: string;
  /** Joriy yuborish tartibida (sozlangan va yoqilgan) bormi. */
  active?: boolean;
}

/** SMS provayder adapteri. Muvaffaqiyatsiz bo'lsa xato tashlaydi — SmsService keyingisiga o'tadi. */
export interface SmsProviderAdapter {
  readonly name: string;
  /** Konfiguratsiya to'liqmi (kalitlar berilganmi). */
  isConfigured(): boolean;
  send(phone: string, text: string, ctx?: SmsSendContext): Promise<SmsSendResult>;
  /** Ixtiyoriy: provayder tirikligini tekshirish (admin ops health). */
  health?(): Promise<SmsProviderHealth>;
}

export type FetchFn = typeof fetch;
export const SMS_FETCH = Symbol('SMS_FETCH');
export const SMS_PROVIDER_ADAPTERS = Symbol('SMS_PROVIDER_ADAPTERS');
/** Testlarda kutishni almashtirish uchun (429 backoff). */
export const SMS_SLEEP = Symbol('SMS_SLEEP');
export type SleepFn = (ms: number) => Promise<void>;
export const defaultSleep: SleepFn = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Xato turi failover qarorini belgilaydi:
 *  - `retryable` — 429 / 5xx / tarmoq: keyingi provayderga o'tiladi.
 *  - `permanent` — shu provayder ishlamaydi (401/403 kalit, 422 matn/parametr): keyingisiga o'tiladi, ALERT.
 *  - `invalid_recipient` — raqam noto'g'ri (422 phone): boshqa provayder ham yubora olmaydi → darhol to'xtatiladi.
 */
export type SmsErrorClass = 'retryable' | 'permanent' | 'invalid_recipient';

export class SmsProviderError extends Error {
  constructor(
    public readonly provider: string,
    message: string,
    public readonly response?: unknown,
    public readonly errorClass: SmsErrorClass = 'retryable',
    public readonly httpStatus?: number,
  ) {
    super(`[${provider}] ${message}`);
  }
}

/** +998901234567 → 998901234567 (provayderlar plyussiz kutadi). */
export const toMsisdn = (phone: string) => phone.replace(/^\+/, '');

export async function readBody(res: Response): Promise<unknown> {
  const text = await res.text();
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return text.slice(0, 1000);
  }
}
