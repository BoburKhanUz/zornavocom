import { isApiError } from '@/lib/api/errors';

export type SsrResult<T> =
  | { status: 'ok'; data: T; at: number }
  | { status: 'not_found' }
  /** API javob bermadi yoki mehmonga yopiq — sahifa avvalgidek brauzerda yuklanadi. */
  | { status: 'error' };

/**
 * Mehmon ma'lumotining juda qisqa server keshi: metadata va sahifa bitta so'rovni bo'lishadi, bot to'lqini API'ga
 * urilmaydi. Olib tashlangan kontent eng ko'pi shuncha soniya ko'rinishi mumkin (ijro baribir API'da tekshiriladi).
 */
const TTL_MS = { ok: 30_000, not_found: 10_000, error: 3_000 } as const;
const MAX_ENTRIES = 500;

const store = new Map<string, { value: SsrResult<unknown>; until: number }>();
const inflight = new Map<string, Promise<SsrResult<unknown>>>();

export async function ssrLoad<T>(key: string, load: () => Promise<T>): Promise<SsrResult<T>> {
  const hit = store.get(key);
  if (hit && hit.until > Date.now()) return hit.value as SsrResult<T>;
  const pending = inflight.get(key);
  if (pending) return pending as Promise<SsrResult<T>>;
  const run = load()
    .then<SsrResult<T>, SsrResult<T>>(
      (data) => ({ status: 'ok', data, at: Date.now() }),
      (e: unknown) =>
        isApiError(e) && (e.statusCode === 404 || e.statusCode === 400)
          ? { status: 'not_found' }
          : { status: 'error' },
    )
    .then((value) => {
      store.delete(key);
      if (store.size >= MAX_ENTRIES) store.delete(store.keys().next().value!);
      store.set(key, { value, until: Date.now() + TTL_MS[value.status] });
      return value;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, run);
  return run;
}

/** Testlar uchun. */
export function resetSsrCache(): void {
  store.clear();
  inflight.clear();
}
