import { AUTH_HEADERS, clientPublicSettingsSchema } from '@zornavo/shared';
import { readServerRuntimeConfig, serverApiBaseUrl } from './runtime-config';

/** Server tomonda (middleware, sitemap) `guest_access_web` keshi — API'ni har so'rovda so'ramaslik uchun. */
const TTL_MS = 30_000;
const TIMEOUT_MS = 1500;
/** API javob bermasa shuncha vaqt qayta so'ralmaydi — aks holda har bir sahifa o'tishi TIMEOUT_MS kutadi. */
const RETRY_MS = 5_000;
let cache: { apiUrl: string; value: boolean; at: number } | null = null;
let pending: { apiUrl: string; promise: Promise<boolean> } | null = null;

/**
 * Mehmonlarga ochiqmi — server tomondagi yagona kirish nuqtasi (middleware, sitemap, hreflang).
 * API ichki manzildan (`API_INTERNAL_URL`) so'raladi: productionda web konteyneri internetga chiqmaydi,
 * ommaviy manzil bilan so'rov har safar timeout bo'lardi.
 */
export async function guestAccessWebOpen(): Promise<boolean> {
  if (readServerRuntimeConfig().useMocks) return true;
  return fetchGuestAccessWeb(serverApiBaseUrl());
}

/**
 * Mehmonlar web saytdan foydalana oladimi (`GET /settings/public` → `guest_access_web`).
 * API ishlamasa yoki javob noto'g'ri bo'lsa — oxirgi ma'lum qiymat, u ham bo'lmasa `true` (sayt bloklanmaydi;
 * API o'zi baribir yopiq doirada mehmonga `401 LOGIN_REQUIRED` qaytaradi).
 */
export async function fetchGuestAccessWeb(apiUrl: string, now = Date.now()): Promise<boolean> {
  if (!apiUrl) return true;
  if (cache && cache.apiUrl === apiUrl && now - cache.at < TTL_MS) return cache.value;
  // Bir vaqtdagi so'rovlar (sahifa + prefetch'lar) API'ga bitta murojaatni kutadi.
  if (pending?.apiUrl === apiUrl) return pending.promise;
  const promise = load(apiUrl, now).finally(() => {
    if (pending?.promise === promise) pending = null;
  });
  pending = { apiUrl, promise };
  return promise;
}

async function load(apiUrl: string, now: number): Promise<boolean> {
  try {
    const res = await fetch(`${apiUrl}/settings/public`, {
      headers: { Accept: 'application/json', [AUTH_HEADERS.clientPlatform]: 'web' },
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const value = clientPublicSettingsSchema.parse(await res.json()).guest_access_web;
    cache = { apiUrl, value, at: now };
    return value;
  } catch {
    const value = cache?.apiUrl === apiUrl ? cache.value : true;
    cache = { apiUrl, value, at: now - TTL_MS + RETRY_MS };
    return value;
  }
}

/** Testlar uchun. */
export function resetGuestAccessCache(): void {
  cache = null;
  pending = null;
}
