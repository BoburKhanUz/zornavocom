import { AUTH_COOKIES, userMeSchema, type UserMe } from '@zornavo/shared';
import { readCookie } from '@/lib/utils/cookies';

/**
 * Oxirgi kirgan foydalanuvchining ko'rinishi (ism, rasm): sahifa ochilganda hisob belgisi server javobini kutmaydi.
 * Bu kirish huquqi EMAS — sessiya httpOnly cookie'da, har so'rovni API tekshiradi. Telefon, email va rollar saqlanmaydi.
 */
const USER_KEY = 'zn-session-user';
/** Access token oxirgi marta qachon berilgan (ms): muddati o'tgan bo'lsa so'rovdan oldin yangilanadi. */
const ISSUED_KEY = 'zn-session-at';
/** API `JWT_ACCESS_TTL` (15 daqiqa) dan biroz oldin. Mos kelmasa ham xavfsiz: API 401 qaytaradi va odatdagi yo'l ishlaydi. */
const ACCESS_FRESH_MS = 14 * 60_000;

function safely<T>(fn: () => T): T | null {
  try {
    return fn();
  } catch {
    return null; // maxfiy rejim, to'la xotira yoki buzilgan yozuv
  }
}

/** Refresh bilan bir xil muddatli CSRF cookie — sessiya bo'lishi mumkinligi belgisi. */
export const hasSessionCookie = () => Boolean(readCookie(AUTH_COOKIES.csrf));

export function readCachedUser(): UserMe | null {
  return safely(() => {
    const raw = hasSessionCookie() ? localStorage.getItem(USER_KEY) : null;
    return raw ? (userMeSchema.safeParse(JSON.parse(raw)).data ?? null) : null;
  });
}

export function writeCachedUser(user: UserMe | null): void {
  safely(() => {
    if (!user) {
      localStorage.removeItem(USER_KEY);
      return;
    }
    const view = { ...user, phone: null, email: null, roles: [], preferences: undefined };
    localStorage.setItem(USER_KEY, JSON.stringify(view));
  });
}

export function markAccessIssued(at: number | null = Date.now()): void {
  safely(() =>
    at === null
      ? localStorage.removeItem(ISSUED_KEY)
      : localStorage.setItem(ISSUED_KEY, String(at)),
  );
}

export function accessLikelyExpired(now = Date.now()): boolean {
  const at = safely(() => Number(localStorage.getItem(ISSUED_KEY)));
  return Boolean(at) && now - at! > ACCESS_FRESH_MS && hasSessionCookie();
}
