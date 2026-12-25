import {
  authResultSchema,
  authTokensSchema,
  errorCodeOf,
  LOGIN_REQUIRED_CODE,
  runWithRetry,
  type AuthTokens,
  type HttpRetryOptions,
  type RetryGiveUpInfo,
} from '@zornavo/shared';
import type { ZodType } from 'zod';
import { shouldSignalMfa } from '../auth/mfa';
import { ApiError, ERROR_CODES } from './errors';

export type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

export interface TransportRequest {
  method: HttpMethod;
  path: string;
  body?: unknown;
  headers: Record<string, string>;
}
export interface TransportResponse {
  status: number;
  body: unknown;
  /** `Retry-After` sarlavhasi (503 OVERLOADED / 429 da qayta urinish uchun). */
  retryAfter?: string | null;
}
/** Tarmoq qatlami: real (fetch) yoki mock. Klient logikasi ikkalasida bir xil ishlaydi. */
export type Transport = (req: TransportRequest) => Promise<TransportResponse>;

export interface StoredTokens extends AuthTokens {
  /** access token tugash vaqti (epoch ms). */
  expiresAt: number;
}

export interface TokenStore {
  get(): Promise<StoredTokens | null>;
  set(tokens: StoredTokens): Promise<void>;
  clear(): Promise<void>;
}

export type SessionEndReason = 'refresh_failed' | 'refresh_reused' | 'logout';

export interface ApiClientOptions {
  transport: Transport;
  tokenStore: TokenStore;
  /** Sessiya tugaganda (refresh rad etildi yoki qayta ishlatildi) chaqiriladi. */
  onSessionEnd?: (reason: SessionEndReason) => void;
  now?: () => number;
  /** access token tugashidan shuncha ms oldin oldindan yangilanadi. */
  refreshSkewMs?: number;
  /** Har so'rovga qo'shiladigan sarlavhalar (masalan `X-Device-Id` — qurilma o'rnatish identifikatori). */
  defaultHeaders?: () => Promise<Record<string, string>>;
  /** SEC2-N01: API `403 MFA_REQUIRED` qaytardi (2FA tasdiqlanmagan sessiya) — ilova 2FA ekraniga o'tadi. */
  onMfaRequired?: () => void;
  /**
   * API `401 LOGIN_REQUIRED` qaytardi (kirmagan foydalanuvchi, `guest_access_mobile = false`): ilova ochiq sozlamalarni
   * yangilaydi va kirish ekraniga o'tadi.
   */
  onLoginRequired?: () => void;
  /** Qayta urinishlardan keyin ham 503 OVERLOADED / 429 — UI `apiErrors.OVERLOADED` ni ko'rsatadi. */
  onOverloaded?: (info: RetryGiveUpInfo) => void;
  /** Qayta urinish siyosatini sozlash (testlar uchun: sleep/random). */
  retry?: HttpRetryOptions;
}

/** `/auth/refresh` javobi: API `AuthResult` (tokenlar `tokens` ichida, bearer transport). */
export function parseRefreshTokens(body: unknown): AuthTokens {
  const result = authResultSchema.safeParse(body);
  if (result.success) {
    if (!result.data.tokens) throw new Error('REFRESH_WITHOUT_TOKENS');
    return result.data.tokens;
  }
  return authTokensSchema.parse(body);
}

export interface RequestOptions<T> {
  body?: unknown;
  schema?: ZodType<T>;
  /** 'required' — token bo'lmasa so'rov yuborilmaydi; 'optional' — bo'lsa qo'shiladi; 'none' — hech qachon. */
  auth?: 'required' | 'optional' | 'none';
  headers?: Record<string, string>;
  /** POST bo'lsa ham xavfsiz takrorlanadi (masalan `clientEventId` bilan `/plays`). */
  idempotent?: boolean;
}

export function toStoredTokens(tokens: AuthTokens, now: number): StoredTokens {
  // Faqat token maydonlari saqlanadi (kirish javobida `user` va boshqalar ham bo'ladi).
  return {
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    expiresIn: tokens.expiresIn,
    expiresAt: now + tokens.expiresIn * 1000,
  };
}

export function createApiClient(opts: ApiClientOptions) {
  const now = opts.now ?? Date.now;
  const skew = opts.refreshSkewMs ?? 30_000;
  let refreshing: Promise<StoredTokens | null> | null = null;

  async function endSession(reason: SessionEndReason) {
    await opts.tokenStore.clear();
    opts.onSessionEnd?.(reason);
  }

  /** Bir vaqtda faqat bitta refresh (single-flight); rotatsiya: yangi refresh token saqlanadi. */
  function refresh(current: StoredTokens): Promise<StoredTokens | null> {
    if (refreshing) return refreshing;
    refreshing = (async () => {
      try {
        // Kechikkan 401: boshqa so'rov tokenni allaqachon aylantirgan bo'lsa, eski refresh token qayta yuborilmaydi
        // (aks holda server `REFRESH_TOKEN_REUSED` deb butun sessiyani bekor qiladi). Chiqib ketilgan bo'lsa — null.
        const latest = await opts.tokenStore.get();
        if (!latest) return null;
        if (latest.refreshToken !== current.refreshToken) return latest;
        let res: TransportResponse;
        try {
          res = await opts.transport({
            method: 'POST',
            path: '/auth/refresh',
            body: { refreshToken: current.refreshToken },
            headers: { ...(await opts.defaultHeaders?.()), 'Content-Type': 'application/json' },
          });
        } catch {
          // Oflayn / timeout: sessiya saqlanadi, chaqiruvchi oddiy tarmoq xatosini oladi.
          throw new ApiError(0, ERROR_CODES.network, 'Network request failed');
        }
        if (res.status >= 200 && res.status < 300) {
          const tokens = toStoredTokens(parseRefreshTokens(res.body), now());
          await opts.tokenStore.set(tokens);
          return tokens;
        }
        const err = ApiError.from(res.status, res.body);
        // Tarmoq/server xatosida sessiyani o'chirmaymiz — keyinroq qayta urinish mumkin.
        if (res.status >= 500) throw err;
        await endSession(
          err.code === ERROR_CODES.refreshReused ? 'refresh_reused' : 'refresh_failed',
        );
        return null;
      } finally {
        refreshing = null;
      }
    })();
    return refreshing;
  }

  async function validTokens(): Promise<StoredTokens | null> {
    const tokens = await opts.tokenStore.get();
    if (!tokens) return null;
    if (tokens.expiresAt - skew <= now()) return refresh(tokens);
    return tokens;
  }

  async function send(
    method: HttpMethod,
    path: string,
    o: RequestOptions<unknown>,
    token: string | null,
  ) {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...(await opts.defaultHeaders?.()),
      ...o.headers,
    };
    if (o.body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;
    try {
      // 503 OVERLOADED / 429 Retry-After: faqat idempotent so'rovlar takrorlanadi (@zornavo/shared http-retry).
      return await runWithRetry(
        () => opts.transport({ method, path, body: o.body, headers }),
        (res) => ({
          status: res.status,
          code: errorCodeOf(res.body),
          retryAfter: res.retryAfter ?? null,
        }),
        { ...opts.retry, method, headers, idempotent: o.idempotent, onGiveUp: opts.onOverloaded },
      );
    } catch (e) {
      if (e instanceof ApiError) throw e;
      throw new ApiError(0, ERROR_CODES.network, 'Network request failed');
    }
  }

  async function request<T = unknown>(
    method: HttpMethod,
    path: string,
    o: RequestOptions<T> = {},
  ): Promise<T> {
    const mode = o.auth ?? 'optional';
    let tokens = mode === 'none' ? null : await validTokens();
    if (mode === 'required' && !tokens)
      throw new ApiError(401, ERROR_CODES.unauthorized, 'Login required');

    let res = await send(method, path, o, tokens?.accessToken ?? null);

    if (res.status === 401 && tokens) {
      tokens = await refresh(tokens);
      if (!tokens) throw ApiError.from(401, res.body);
      res = await send(method, path, o, tokens.accessToken);
    }

    if (res.status < 200 || res.status >= 300) {
      const err = ApiError.from(res.status, res.body);
      if (shouldSignalMfa(path, err.statusCode, err.code)) opts.onMfaRequired?.();
      if (err.code === LOGIN_REQUIRED_CODE && !tokens) opts.onLoginRequired?.();
      throw err;
    }
    if (res.status === 204 || o.schema === undefined) return res.body as T;
    return o.schema.parse(res.body);
  }

  return {
    request,
    get: <T>(path: string, o?: RequestOptions<T>) => request<T>('GET', path, o),
    post: <T>(path: string, body?: unknown, o?: RequestOptions<T>) =>
      request<T>('POST', path, { ...o, body }),
    patch: <T>(path: string, body?: unknown, o?: RequestOptions<T>) =>
      request<T>('PATCH', path, { ...o, body }),
    del: <T>(path: string, o?: RequestOptions<T>) => request<T>('DELETE', path, o),
    /**
     * JSON bo'lmagan so'rovlar uchun (masalan HLS AES kaliti `GET /media/keys/:id` — binar): yangilangan bearer
     * token + standart sarlavhalar. Kirilmagan bo'lsa — `UNAUTHORIZED`.
     */
    async authHeaders(): Promise<Record<string, string>> {
      const tokens = await validTokens();
      if (!tokens) throw new ApiError(401, ERROR_CODES.unauthorized, 'Login required');
      return { ...(await opts.defaultHeaders?.()), Authorization: `Bearer ${tokens.accessToken}` };
    },
    async setTokens(tokens: AuthTokens) {
      await opts.tokenStore.set(toStoredTokens(tokens, now()));
    },
    /** Mahalliy sessiyani tugatadi; serverda ham bekor qilish uchun avval `/auth/logout` chaqiriladi (xato bo'lsa ham davom etadi). */
    async logout() {
      const tokens = await opts.tokenStore.get();
      if (tokens) {
        await send(
          'POST',
          '/auth/logout',
          { body: { refreshToken: tokens.refreshToken } },
          tokens.accessToken,
        ).catch(() => undefined);
      }
      await endSession('logout');
    },
    /** Server allaqachon barcha sessiyalarni bekor qilgan (masalan `/auth/logout/all`) — faqat mahalliy tozalash. */
    async endLocalSession() {
      await endSession('logout');
    },
    hasTokens: async () => (await opts.tokenStore.get()) !== null,
    /** Saqlangan access token (faqat UI qarorlari uchun, masalan 2FA kutilayotganini aniqlash). */
    accessToken: async () => (await opts.tokenStore.get())?.accessToken ?? null,
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;

/** fetch asosidagi transport. 15 s timeout, faqat JSON. */
export function createFetchTransport(baseUrl: string, timeoutMs = 15_000): Transport {
  return async ({ method, path, body, headers }) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${baseUrl}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
        credentials: 'omit',
      });
      const text = await res.text();
      let json: unknown = null;
      if (text) {
        try {
          json = JSON.parse(text);
        } catch {
          json = null;
        }
      }
      return { status: res.status, body: json, retryAfter: res.headers.get('retry-after') };
    } finally {
      clearTimeout(timer);
    }
  };
}
