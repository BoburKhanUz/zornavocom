export interface SmsSendResult {
  providerMessageId?: string;
  raw?: unknown;
}

/** SMS provayder adapteri. Muvaffaqiyatsiz bo'lsa xato tashlaydi — SmsService keyingisiga o'tadi. */
export interface SmsProviderAdapter {
  readonly name: string;
  /** Konfiguratsiya to'liqmi (kalitlar berilganmi). */
  isConfigured(): boolean;
  send(phone: string, text: string): Promise<SmsSendResult>;
}

export type FetchFn = typeof fetch;
export const SMS_FETCH = Symbol('SMS_FETCH');
export const SMS_PROVIDER_ADAPTERS = Symbol('SMS_PROVIDER_ADAPTERS');

export class SmsProviderError extends Error {
  constructor(
    public readonly provider: string,
    message: string,
    public readonly response?: unknown,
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
