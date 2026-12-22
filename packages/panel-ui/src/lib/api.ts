/**
 * Tiplangan API klient. Tokenlar httpOnly cookie'larda (API o'rnatadi), shuning uchun
 * har bir so'rov `credentials: 'include'` bilan yuboriladi. Mutatsiyalarda CSRF double-submit:
 * `zn_csrf` cookie qiymati `X-CSRF-Token` sarlavhasiga qo'yiladi. 401 bo'lsa bir marta /auth/refresh.
 */
import { apiErrorSchema, type ZodTypeAnyLike } from './zod-compat';
import { CSRF_COOKIE, CSRF_HEADER } from '../security';

export class ApiRequestError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

export function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const m = document.cookie.match(new RegExp(`(?:^|; )${name.replace(/[.$?*|{}()[\]\\/+^]/g, '\\$&')}=([^;]*)`));
  return m ? decodeURIComponent(m[1]) : null;
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface ApiClientOptions {
  baseUrl: string;
  onUnauthorized?: () => void;
  /** Muhim amallar uchun step-up token (sarlavha: X-Step-Up-Token). */
  getStepUpToken?: () => string | null;
}

export interface RequestOptions<T> {
  body?: unknown;
  schema?: ZodTypeAnyLike<T>;
  signal?: AbortSignal;
  query?: Record<string, string | number | boolean | undefined | null>;
  stepUp?: boolean;
}

export function createApiClient({ baseUrl, onUnauthorized, getStepUpToken }: ApiClientOptions) {
  let refreshing: Promise<boolean> | null = null;

  async function refresh(): Promise<boolean> {
    refreshing ??= fetch(`${baseUrl}/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
      headers: { [CSRF_HEADER]: readCookie(CSRF_COOKIE) ?? '' },
    })
      .then((r) => r.ok)
      .catch(() => false)
      .finally(() => {
        setTimeout(() => (refreshing = null), 0);
      });
    return refreshing;
  }

  async function request<T = unknown>(method: Method, path: string, opts: RequestOptions<T> = {}, retried = false): Promise<T> {
    const url = new URL(path, baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`);
    if (opts.query) for (const [k, v] of Object.entries(opts.query)) if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    if (method !== 'GET') headers[CSRF_HEADER] = readCookie(CSRF_COOKIE) ?? '';
    if (opts.stepUp) {
      const tok = getStepUpToken?.();
      if (tok) headers['X-Step-Up-Token'] = tok;
    }
    const res = await fetch(url, {
      method,
      headers,
      credentials: 'include',
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: opts.signal,
    });
    if (res.status === 401 && !retried && !path.startsWith('auth/') && !path.startsWith('/auth/')) {
      if (await refresh()) return request(method, path, opts, true);
      onUnauthorized?.();
    }
    const text = await res.text();
    const json: unknown = text ? JSON.parse(text) : undefined;
    if (!res.ok) {
      const parsed = apiErrorSchema.safeParse(json);
      if (parsed.success) throw new ApiRequestError(parsed.data.statusCode, parsed.data.code, parsed.data.message, parsed.data.details);
      throw new ApiRequestError(res.status, 'HTTP_ERROR', res.statusText);
    }
    return opts.schema ? opts.schema.parse(json) : (json as T);
  }

  return {
    get: <T>(path: string, opts?: RequestOptions<T>) => request<T>('GET', path, opts),
    post: <T>(path: string, body?: unknown, opts?: RequestOptions<T>) => request<T>('POST', path, { ...opts, body }),
    put: <T>(path: string, body?: unknown, opts?: RequestOptions<T>) => request<T>('PUT', path, { ...opts, body }),
    patch: <T>(path: string, body?: unknown, opts?: RequestOptions<T>) => request<T>('PATCH', path, { ...opts, body }),
    delete: <T>(path: string, opts?: RequestOptions<T>) => request<T>('DELETE', path, opts),
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;

/** Mock javoblar uchun tarmoq kechikishini taqlid qilish. */
export function mockDelay<T>(value: T, ms = 250 + Math.random() * 350): Promise<T> {
  return new Promise((resolve) => setTimeout(() => resolve(structuredClone(value)), ms));
}

export function mockError(status: number, code: string, message: string): Promise<never> {
  return new Promise((_, reject) => setTimeout(() => reject(new ApiRequestError(status, code, message)), 300));
}
