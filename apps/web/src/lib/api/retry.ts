/**
 * 503 OVERLOADED / 429 Retry-After uchun qayta urinish (siyosat: @zornavo/shared `runWithRetry`).
 * Faqat idempotent so'rovlar takrorlanadi; taslim bo'linganda `onOverloaded` tinglovchilari chaqiriladi
 * (ilova qobig'i `apiErrors.OVERLOADED` matnini toast sifatida ko'rsatadi).
 */
import { runWithRetry, type HttpRetryOptions, type RetryGiveUpInfo } from '@zornavo/shared';

type Listener = (info: RetryGiveUpInfo) => void;
const listeners = new Set<Listener>();

export function onOverloaded(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function notifyOverloaded(info: RetryGiveUpInfo): void {
  for (const l of listeners) l(info);
}

/** Testlar kutishni almashtirishi uchun. */
let retryOverrides: HttpRetryOptions = {};
export function setRetryOptionsForTests(o: HttpRetryOptions): void {
  retryOverrides = o;
}

async function readCode(res: Response): Promise<string | null> {
  if (res.status !== 503 && res.status !== 429) return null;
  try {
    const j: unknown = await res.clone().json();
    return j && typeof j === 'object' && typeof (j as { code?: unknown }).code === 'string'
      ? (j as { code: string }).code
      : null;
  } catch {
    return null;
  }
}

export function fetchWithRetry(
  send: () => Promise<Response>,
  ctx: { method: string; headers?: Record<string, string>; idempotent?: boolean },
): Promise<Response> {
  return runWithRetry(
    send,
    async (res) => ({
      status: res.status,
      code: await readCode(res),
      retryAfter: res.headers.get('retry-after'),
    }),
    { ...retryOverrides, ...ctx, onGiveUp: notifyOverloaded },
  );
}
