/**
 * Yangi versiya chiqqach ochiq qolgan eski varaq o'chirilgan JS bo'lagini so'raydi va `ChunkLoadError` bilan yiqiladi.
 * Davosi — sahifani bir marta qayta yuklash. Cheksiz aylanmasligi uchun oxirgi urinish vaqti sessionStorage'da.
 */
const KEY = 'zn-chunk-reload';
const COOLDOWN_MS = 60_000;

export function isChunkLoadError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return (
    error.name === 'ChunkLoadError' ||
    /Loading (CSS )?chunk \S+ failed|dynamically imported module|Importing a module script failed/i.test(
      error.message,
    )
  );
}

/** Bo'lak xatosi bo'lsa va yaqinda urinilmagan bo'lsa sahifani qayta yuklaydi. `true` — qayta yuklash boshlandi. */
export function recoverFromChunkError(
  error: unknown,
  reload: () => void = () => window.location.reload(),
  now = Date.now(),
): boolean {
  if (!isChunkLoadError(error)) return false;
  try {
    if (now - Number(sessionStorage.getItem(KEY) ?? 0) < COOLDOWN_MS) return false;
    sessionStorage.setItem(KEY, String(now));
  } catch {
    return false; // sessionStorage yopiq — cheksiz qayta yuklash xavfi bor, foydalanuvchi o'zi bosadi
  }
  reload();
  return true;
}
