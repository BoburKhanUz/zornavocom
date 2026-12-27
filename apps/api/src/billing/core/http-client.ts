import { Logger } from '@nestjs/common';

export class ProviderHttpError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    readonly body?: unknown,
  ) {
    super(message);
  }
}

/**
 * Provayder API'lariga JSON so'rov (timeout bilan). Javob tanasi logga yozilmaydi (karta tokenlari bo'lishi mumkin).
 * Test va sandbox'da `BillingHttp.fetchImpl` almashtiriladi.
 */
export class BillingHttp {
  private static readonly logger = new Logger('BillingHttp');
  static fetchImpl: typeof fetch = (...args) => fetch(...args);

  static async json<T>(
    url: string,
    init: { method?: string; headers?: Record<string, string>; body?: unknown; timeoutMs: number },
  ): Promise<T> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), init.timeoutMs);
    try {
      const res = await BillingHttp.fetchImpl(url, {
        method: init.method ?? 'POST',
        headers: {
          Accept: 'application/json',
          ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...init.headers,
        },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: ctrl.signal,
      });
      const text = await res.text();
      let json: unknown = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        throw new ProviderHttpError(`Provayder JSON qaytarmadi (${res.status})`, res.status);
      }
      if (!res.ok) throw new ProviderHttpError(`Provayder xatosi ${res.status}`, res.status, json);
      return json as T;
    } catch (err) {
      if (err instanceof ProviderHttpError) throw err;
      BillingHttp.logger.warn(
        { host: safeHost(url), err: (err as Error).message },
        "Provayder so'rovi muvaffaqiyatsiz",
      );
      throw new ProviderHttpError(
        (err as Error).name === 'AbortError'
          ? 'Provayder javob bermadi (timeout)'
          : "Provayderga ulanib bo'lmadi",
        null,
      );
    } finally {
      clearTimeout(timer);
    }
  }
}

function safeHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return 'invalid';
  }
}
