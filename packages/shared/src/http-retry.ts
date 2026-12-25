/**
 * Klientlar uchun umumiy qayta urinish siyosati (web, mobil, studio, admin).
 *
 * API to'yinganda `503 OVERLOADED` + `Retry-After` (apps/api common/http/load-shed.ts), limitlarda esa
 * `429` + `Retry-After` qaytaradi. Klientlar faqat IDEMPOTENT so'rovlarni avtomatik qayta yuboradi:
 *  - GET / HEAD / OPTIONS;
 *  - `Idempotency-Key` sarlavhali so'rovlar (masalan `POST /billing/checkout`);
 *  - chaqiruvchi aniq `idempotent: true` degan so'rovlar (masalan `POST /plays` — `clientEventId` bilan).
 * Qolgan (POST/PUT/PATCH/DELETE) so'rovlar hech qachon avtomatik takrorlanmaydi.
 *
 * Kutish: `max(Retry-After, base·2^(n-1)) + jitter`; jami kutish ~10 s dan oshmaydi, ko'pi bilan 3 urinish.
 * Agar navbatdagi kutish byudjetdan oshsa — darhol taslim bo'linadi (oxirgi javob qaytariladi, chaqiruvchi
 * odatdagidek `ApiError` yasaydi va UI `apiErrors.OVERLOADED` matnini ko'rsatadi).
 *
 * Modul DOM/fetch turlariga bog'liq emas (React Native va Node'da ham ishlaydi).
 */

export const HTTP_RETRY_DEFAULTS = {
  /** Jami urinishlar soni (birinchisi bilan). */
  maxAttempts: 3,
  /** Urinishlar orasidagi jami kutish chegarasi. */
  maxTotalWaitMs: 10_000,
  /** Retry-After bo'lmasa eksponensial kutish asosi. */
  baseDelayMs: 500,
  /** Tasodifiy qo'shimcha (thundering herd'ni oldini olish). */
  maxJitterMs: 400,
} as const;

export const OVERLOADED_ERROR_CODE = 'OVERLOADED';

export interface HttpRetryOptions {
  maxAttempts?: number;
  maxTotalWaitMs?: number;
  baseDelayMs?: number;
  maxJitterMs?: number;
  /** Testlar uchun almashtiriladi. */
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  now?: () => number;
}

/** Javobdan qayta urinish qaroriga kerakli ma'lumot. */
export interface RetrySignal {
  status: number;
  /** API xato kodi (`apiErrorSchema.code`), bo'lsa. */
  code?: string | null;
  /** `Retry-After` sarlavhasi xom qiymati. */
  retryAfter?: string | null;
}

export interface RetryGiveUpInfo {
  status: number;
  code: string | null;
  attempts: number;
  /** `true` — so'rov idempotent emas, shuning uchun umuman takrorlanmadi. */
  nonIdempotent: boolean;
}

export interface RetryRequestContext extends HttpRetryOptions {
  method: string;
  headers?: Record<string, string | undefined> | undefined;
  /** Chaqiruvchi so'rov idempotent ekanini aniq bildiradi (masalan `clientEventId` bilan `POST /plays`). */
  idempotent?: boolean;
  /** Qayta urinishlar tugadi (yoki so'rov takrorlanmaydi) va oxirgi javob hali ham 503/429. */
  onGiveUp?: (info: RetryGiveUpInfo) => void;
}

/** `Retry-After`: soniyalar (`"7"`) yoki HTTP sana. Noto'g'ri qiymat — `null`. */
export function parseRetryAfterMs(
  value: string | null | undefined,
  nowMs: number = Date.now(),
): number | null {
  if (value == null) return null;
  const v = value.trim();
  if (!v) return null;
  if (/^\d+(\.\d+)?$/.test(v)) return Math.round(Number(v) * 1000);
  const at = Date.parse(v);
  if (Number.isNaN(at)) return null;
  return Math.max(0, at - nowMs);
}

export function hasIdempotencyKey(headers?: Record<string, string | undefined>): boolean {
  if (!headers) return false;
  return Object.entries(headers).some(
    ([k, v]) => k.toLowerCase() === 'idempotency-key' && typeof v === 'string' && v.length > 0,
  );
}

export function isIdempotentRequest(
  method: string,
  headers?: Record<string, string | undefined>,
  explicit?: boolean,
): boolean {
  const m = method.toUpperCase();
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return true;
  if (explicit === true) return true;
  return hasIdempotencyKey(headers);
}

/** Umumiy (throttler) `429` kodi. Boshqa kodli 429 — biznes kvotasi, server bandligi emas. */
export const GENERIC_RATE_LIMIT_CODE = 'TOO_MANY_REQUESTS';

/**
 * Javob qayta urinishga loyiqmi: `503 OVERLOADED` (yoki Retry-After'li 503) va Retry-After'li umumiy `429`.
 * O'z kodi bor 429 (`SKIP_LIMIT_REACHED`, OTP/izoh limitlari ...) — kvota: qayta yuborish foyda bermaydi va
 * "server band" deb ko'rsatilmaydi (chaqiruvchi o'z xabarini ko'rsatadi).
 */
export function isRetryableSignal(s: RetrySignal, nowMs: number = Date.now()): boolean {
  const retryAfter = parseRetryAfterMs(s.retryAfter, nowMs);
  if (s.status === 503) return s.code === OVERLOADED_ERROR_CODE || retryAfter !== null;
  if (s.status === 429)
    return retryAfter !== null && (s.code == null || s.code === GENERIC_RATE_LIMIT_CODE);
  return false;
}

/** `failedAttempts` — shu paytgacha muvaffaqiyatsiz urinishlar soni (1 dan). */
export function computeRetryDelayMs(
  failedAttempts: number,
  retryAfterMs: number | null,
  opts: HttpRetryOptions = {},
): number {
  const base = opts.baseDelayMs ?? HTTP_RETRY_DEFAULTS.baseDelayMs;
  const jitter = opts.maxJitterMs ?? HTTP_RETRY_DEFAULTS.maxJitterMs;
  const random = opts.random ?? Math.random;
  const backoff = base * 2 ** Math.max(0, failedAttempts - 1);
  return Math.max(retryAfterMs ?? 0, backoff) + Math.floor(random() * jitter);
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * `send` ni siyosat bo'yicha takrorlaydi va oxirgi javobni qaytaradi (xato tashlamaydi — chaqiruvchi
 * javobni odatdagidek qayta ishlaydi). `inspect` javobdan status/kod/Retry-After ni oladi.
 */
export async function runWithRetry<R>(
  send: (attempt: number) => Promise<R>,
  inspect: (res: R) => RetrySignal | Promise<RetrySignal>,
  ctx: RetryRequestContext,
): Promise<R> {
  const maxAttempts = Math.max(1, ctx.maxAttempts ?? HTTP_RETRY_DEFAULTS.maxAttempts);
  const budget = ctx.maxTotalWaitMs ?? HTTP_RETRY_DEFAULTS.maxTotalWaitMs;
  const sleep = ctx.sleep ?? defaultSleep;
  const now = ctx.now ?? Date.now;
  const idempotent = isIdempotentRequest(ctx.method, ctx.headers, ctx.idempotent);
  let waited = 0;
  for (let attempt = 1; ; attempt++) {
    const res = await send(attempt);
    const signal = await inspect(res);
    if (!isRetryableSignal(signal, now())) return res;
    const giveUp = () => {
      ctx.onGiveUp?.({
        status: signal.status,
        code: signal.code ?? null,
        attempts: attempt,
        nonIdempotent: !idempotent,
      });
      return res;
    };
    if (!idempotent || attempt >= maxAttempts) return giveUp();
    const delay = computeRetryDelayMs(attempt, parseRetryAfterMs(signal.retryAfter, now()), ctx);
    if (waited + delay > budget) return giveUp();
    await sleep(delay);
    waited += delay;
  }
}

/** Javob tanasidan (JSON) API xato kodini xavfsiz o'qish. */
export function errorCodeOf(body: unknown): string | null {
  if (body && typeof body === 'object' && typeof (body as { code?: unknown }).code === 'string')
    return (body as { code: string }).code;
  return null;
}
