/**
 * Tiplangan API klient. Tokenlar httpOnly cookie'larda (API o'rnatadi), shuning uchun
 * har bir so'rov `credentials: 'include'` va `X-Auth-Transport: cookie` bilan yuboriladi — API
 * tokenlarni JSON javobda qaytarmaydi, JS ularni ko'rmaydi va saqlamaydi. Mutatsiyalarda CSRF
 * double-submit: CSRF cookie qiymati `X-CSRF-Token` sarlavhasiga qo'yiladi. 401 bo'lsa bir marta /auth/refresh.
 *
 * Qayta tasdiqlash (step-up) sessiyaga bog'liq: API `403 STEP_UP_REQUIRED` qaytarsa, ro'yxatdan
 * o'tgan handler foydalanuvchidan kod so'raydi va POST /auth/step-up chaqiradi, so'ng asl so'rov
 * bir marta qayta yuboriladi. Alohida step-up token/sarlavha yo'q.
 */
import { runWithRetry, type HttpRetryOptions, type RetryGiveUpInfo } from '@zornavo/shared';
import { apiErrorSchema, type ZodTypeAnyLike } from './zod-compat';
import { CSRF_COOKIE, CSRF_HEADER, TRANSPORT_COOKIE, TRANSPORT_HEADER } from '../security';

/** API step-up talab qilganda qaytaradigan xato kodi (apps/api roles.guard). */
export const STEP_UP_REQUIRED = 'STEP_UP_REQUIRED';

type StepUpHandler = () => Promise<boolean>;
let stepUpHandler: StepUpHandler | null = null;

/** StepUpProvider o'zini shu yerda ro'yxatdan o'tkazadi; qaytgan funksiya ro'yxatdan chiqaradi. */
export function setStepUpHandler(handler: StepUpHandler | null): () => void {
  stepUpHandler = handler;
  return () => {
    if (stepUpHandler === handler) stepUpHandler = null;
  };
}

/**
 * 503 OVERLOADED / 429 Retry-After: qayta urinishlardan keyin ham band bo'lsa chaqiriladi
 * (panel `Toaster` uni ro'yxatdan o'tkazadi va `apiErrors.OVERLOADED` matnini ko'rsatadi).
 */
type OverloadedHandler = (info: RetryGiveUpInfo) => void;
let overloadedHandler: OverloadedHandler | null = null;
export function setOverloadedHandler(handler: OverloadedHandler | null): () => void {
  overloadedHandler = handler;
  return () => {
    if (overloadedHandler === handler) overloadedHandler = null;
  };
}

/** Testlar uchun: qayta urinish kutishini almashtirish. */
let retryOverrides: HttpRetryOptions = {};
export function setRetryOptionsForTests(o: HttpRetryOptions): void {
  retryOverrides = o;
}

/**
 * CSRF tokeni sessiyaga bog'langan (API: HMAC(sid)). Klient uni o'zi yaratmaydi: CSRF cookie'dan o'qiydi,
 * cookie o'qib bo'lmasa (masalan admin API alohida hostda, host-only cookie) — auth javobidagi `csrfToken`
 * (faqat xotirada; bu auth token emas). Access/refresh tokenlar hech qachon JS'da bo'lmaydi.
 */
let csrfFromResponse: string | null = null;

/** Auth javobidan (`csrfToken`) CSRF tokenini eslab qoladi. */
export function rememberCsrfToken(json: unknown): void {
  if (
    json &&
    typeof json === 'object' &&
    typeof (json as { csrfToken?: unknown }).csrfToken === 'string'
  ) {
    csrfFromResponse = (json as { csrfToken: string }).csrfToken;
  }
}

/** Barcha brauzer so'rovlari uchun umumiy auth sarlavhalari (tokenlar faqat cookie'da). */
export function authHeaders(method: string): Record<string, string> {
  const h: Record<string, string> = { [TRANSPORT_HEADER]: TRANSPORT_COOKIE };
  if (method !== 'GET' && method !== 'HEAD')
    h[CSRF_HEADER] = readCookie(CSRF_COOKIE) ?? csrfFromResponse ?? '';
  return h;
}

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
  const m = document.cookie.match(
    new RegExp(`(?:^|; )${name.replace(/[.$?*|{}()[\]\\/+^]/g, '\\$&')}=([^;]*)`),
  );
  return m ? decodeURIComponent(m[1]) : null;
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface ApiClientOptions {
  baseUrl: string;
  onUnauthorized?: () => void;
}

export interface RequestOptions<T> {
  body?: unknown;
  schema?: ZodTypeAnyLike<T>;
  signal?: AbortSignal;
  query?: Record<string, string | number | boolean | undefined | null>;
  /** Qo'shimcha sarlavhalar (masalan `Idempotency-Key` — bunday POST xavfsiz qayta yuboriladi). */
  headers?: Record<string, string>;
  /** POST bo'lsa ham xavfsiz takrorlanadi. */
  idempotent?: boolean;
}

type RefreshOutcome = 'ok' | 'denied' | 'unavailable';

/** Bir necha oyna bir vaqtda yangilasa, ikkinchisi eski token bilan ketib sessiyani bekor qilardi — navbat bilan. */
function withRefreshLock<T>(run: () => Promise<T>): Promise<T> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  return locks ? (locks.request('zv-auth-refresh', run) as Promise<T>) : run();
}

export function createApiClient({ baseUrl, onUnauthorized }: ApiClientOptions) {
  let refreshing: Promise<RefreshOutcome> | null = null;

  async function refresh(): Promise<RefreshOutcome> {
    refreshing ??= withRefreshLock(() =>
      // keepalive: sahifa yopilsa ham yangi cookie saqlanadi (aks holda eski token qayta yuborilib, sessiya bekor bo'ladi).
      fetch(`${baseUrl}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders('POST'),
        keepalive: true,
      }),
    )
      .then(async (r): Promise<RefreshOutcome> => {
        if (r.ok) rememberCsrfToken(await r.json().catch(() => null));
        if (r.ok) return 'ok';
        return r.status >= 500 || r.status === 429 ? 'unavailable' : 'denied';
      })
      .catch((): RefreshOutcome => 'unavailable')
      .finally(() => {
        setTimeout(() => (refreshing = null), 0);
      });
    return refreshing;
  }

  async function request<T = unknown>(
    method: Method,
    path: string,
    opts: RequestOptions<T> = {},
    retried = false,
    steppedUp = false,
  ): Promise<T> {
    const url = new URL(path, baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`);
    if (opts.query)
      for (const [k, v] of Object.entries(opts.query))
        if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...opts.headers,
      ...authHeaders(method),
    };
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    // 503 OVERLOADED / 429 Retry-After: faqat idempotent so'rovlar takrorlanadi (@zornavo/shared http-retry).
    const res = await runWithRetry(
      () =>
        fetch(url, {
          method,
          headers,
          credentials: 'include',
          body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
          signal: opts.signal,
        }),
      async (r) => ({
        status: r.status,
        code:
          r.status === 503 || r.status === 429
            ? await r
                .clone()
                .json()
                .then(
                  (j: { code?: string }) => j?.code ?? null,
                  () => null,
                )
            : null,
        retryAfter: r.headers.get('retry-after'),
      }),
      {
        ...retryOverrides,
        method,
        headers,
        idempotent: opts.idempotent,
        onGiveUp: (info) => overloadedHandler?.(info),
      },
    );
    if (res.status === 401 && !retried && !path.startsWith('auth/') && !path.startsWith('/auth/')) {
      const outcome = await refresh();
      if (outcome === 'ok') return request(method, path, opts, true, steppedUp);
      // Server vaqtincha javob bermadi (masalan yangilanish payti) — sessiya tirik bo'lishi mumkin, chiqarib yuborilmaydi.
      if (outcome === 'unavailable')
        throw new ApiRequestError(503, 'SERVICE_UNAVAILABLE', 'Service unavailable');
      onUnauthorized?.();
    }
    const text = await res.text();
    let json: unknown;
    try {
      json = text ? JSON.parse(text) : undefined;
    } catch {
      json = undefined;
    }
    if (res.ok) rememberCsrfToken(json);
    if (!res.ok) {
      const parsed = apiErrorSchema.safeParse(json);
      if (
        res.status === 403 &&
        parsed.success &&
        parsed.data.code === STEP_UP_REQUIRED &&
        !steppedUp &&
        stepUpHandler
      ) {
        // Sessiya qayta tasdiqlanadi (POST /auth/step-up), keyin asl so'rov bir marta takrorlanadi.
        if (await stepUpHandler().catch(() => false))
          return request(method, path, opts, retried, true);
      }
      if (parsed.success)
        throw new ApiRequestError(
          parsed.data.statusCode,
          parsed.data.code,
          parsed.data.message,
          parsed.data.details,
        );
      throw new ApiRequestError(res.status, 'HTTP_ERROR', res.statusText);
    }
    return opts.schema ? opts.schema.parse(json) : (json as T);
  }

  return {
    get: <T>(path: string, opts?: RequestOptions<T>) => request<T>('GET', path, opts),
    post: <T>(path: string, body?: unknown, opts?: RequestOptions<T>) =>
      request<T>('POST', path, { ...opts, body }),
    put: <T>(path: string, body?: unknown, opts?: RequestOptions<T>) =>
      request<T>('PUT', path, { ...opts, body }),
    patch: <T>(path: string, body?: unknown, opts?: RequestOptions<T>) =>
      request<T>('PATCH', path, { ...opts, body }),
    delete: <T>(path: string, opts?: RequestOptions<T>) => request<T>('DELETE', path, opts),
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;

/** Mock javoblar uchun tarmoq kechikishini taqlid qilish. */
export function mockDelay<T>(value: T, ms = 250 + Math.random() * 350): Promise<T> {
  return new Promise((resolve) => setTimeout(() => resolve(structuredClone(value)), ms));
}

export function mockError(status: number, code: string, message: string): Promise<never> {
  return new Promise((_, reject) =>
    setTimeout(() => reject(new ApiRequestError(status, code, message)), 300),
  );
}
