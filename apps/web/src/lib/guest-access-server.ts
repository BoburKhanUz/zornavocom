import { AUTH_HEADERS, clientPublicSettingsSchema } from '@zornavo/shared';

/** Server tomonda (middleware, sitemap) `guest_access_web` keshi — API'ni har so'rovda so'ramaslik uchun. */
const TTL_MS = 30_000;
const TIMEOUT_MS = 1500;
let cache: { apiUrl: string; value: boolean; at: number } | null = null;

/**
 * Mehmonlar web saytdan foydalana oladimi (`GET /settings/public` → `guest_access_web`).
 * API ishlamasa yoki javob noto'g'ri bo'lsa — oxirgi ma'lum qiymat, u ham bo'lmasa `true` (sayt bloklanmaydi;
 * API o'zi baribir yopiq doirada mehmonga `401 LOGIN_REQUIRED` qaytaradi).
 */
export async function fetchGuestAccessWeb(apiUrl: string, now = Date.now()): Promise<boolean> {
  if (!apiUrl) return true;
  if (cache && cache.apiUrl === apiUrl && now - cache.at < TTL_MS) return cache.value;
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
    if (cache && cache.apiUrl === apiUrl) {
      cache = { ...cache, at: now - TTL_MS + 5_000 }; // 5 s dan keyin qayta urinish
      return cache.value;
    }
    return true;
  }
}

/** Testlar uchun. */
export function resetGuestAccessCache(): void {
  cache = null;
}
