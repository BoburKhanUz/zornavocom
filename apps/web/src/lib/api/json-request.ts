import type { ZodType } from 'zod';
import { ApiError, ERROR_CODES } from './errors';
import { authHeaders } from './http';
import { fetchWithRetry } from './retry';

const currentLocale = () =>
  (typeof document !== 'undefined' ? document.documentElement.lang : '') || 'uz-Latn';

export interface JsonRequestOptions<T> {
  method?: string;
  body?: unknown;
  schema?: ZodType<T>;
  headers?: Record<string, string>;
}

export type JsonRequest = <T>(path: string, opts?: JsonRequestOptions<T>) => Promise<T>;

/**
 * Kichik modul klientlari (billing, reklama) uchun JSON so'rov: cookie sessiya, CSRF, 401 → bir marta refresh,
 * xatolar `ApiError` (`apiErrorSchema`), javob Zod bilan tekshiriladi.
 */
export function createJsonRequest(baseUrl: string): JsonRequest {
  return async function req<T>(path: string, opts: JsonRequestOptions<T> = {}): Promise<T> {
    const method = opts.method ?? 'GET';
    // 503/429 (Retry-After) — faqat idempotent so'rovlar qayta yuboriladi (asosiy klient bilan bir xil siyosat).
    const send = () =>
      fetchWithRetry(
        () =>
          fetch(`${baseUrl}${path}`, {
            method,
            credentials: 'include',
            cache: 'no-store',
            headers: {
              Accept: 'application/json',
              'Accept-Language': currentLocale(),
              ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
              ...opts.headers,
              ...authHeaders(method),
            },
            body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
          }),
        { method, headers: opts.headers },
      );
    let res: Response;
    try {
      res = await send();
      if (res.status === 401) {
        // Sessiyani yangilab bir marta qayta urinish (asosiy klient bilan bir xil oqim).
        const r = await fetch(`${baseUrl}/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json', ...authHeaders('POST') },
          body: '{}',
        });
        if (r.ok) res = await send();
      }
    } catch {
      throw new ApiError({ statusCode: 0, code: ERROR_CODES.network, message: 'Network error' });
    }
    if (!res.ok) throw ApiError.from(await res.json().catch(() => null), res.status);
    if (!opts.schema || res.status === 204) return undefined as T;
    const parsed = opts.schema.safeParse(await res.json());
    if (!parsed.success)
      throw new ApiError({
        statusCode: res.status,
        code: ERROR_CODES.invalidResponse,
        message: 'Invalid response',
      });
    return parsed.data;
  };
}
