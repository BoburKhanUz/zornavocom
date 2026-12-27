import { create } from 'zustand';
import { validateDeepLink } from '@/lib/deeplink';
import type { AuthStatus } from '@/stores/auth';

/**
 * "Faqat akkaunt bilan" (`guest_access_mobile = false`): mehmon faqat auth stekini ko'radi.
 * Auth stekidagi ekranlar (kirish, kod, captcha, email/parol tiklash, 2FA, ism) — doim ochiq.
 */
export const GUEST_OPEN_ROUTES = ['/login', '/otp', '/captcha', '/email', '/mfa', '/name'] as const;

export const isGuestOpenRoute = (pathname: string) =>
  (GUEST_OPEN_ROUTES as readonly string[]).includes(pathname);

export type GuestGateDecision = 'allow' | 'wait' | 'redirect';

/** Sof qaror (testlanadi). `loading` — sessiya hali tiklanmoqda: kontent ko'rsatilmaydi, yo'naltirilmaydi. */
export function guestGateDecision(o: {
  closed: boolean;
  status: AuthStatus;
  pathname: string;
}): GuestGateDecision {
  if (!o.closed || o.status === 'authed' || isGuestOpenRoute(o.pathname)) return 'allow';
  return o.status === 'loading' ? 'wait' : 'redirect';
}

/**
 * Qaytish manzili: yo'l + so'rov parametrlari (dinamik segment qiymatlari yo'lning o'zida — takrorlanmaydi).
 * Deep link tekshiruvidan o'tmagani — bosh sahifa.
 */
export function returnTargetOf(
  pathname: string,
  params: Record<string, string | string[] | undefined> = {},
): string {
  const segments = new Set(
    pathname
      .split('/')
      .filter(Boolean)
      .map((s) => decodeURIComponent(s)),
  );
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    const value = Array.isArray(v) ? v[0] : v;
    if (value === undefined || segments.has(value)) continue;
    q.set(k, value);
  }
  const qs = q.toString();
  return validateDeepLink(qs ? `${pathname}?${qs}` : pathname) ?? '/';
}

interface GuestReturnState {
  /** Mehmon ochmoqchi bo'lgan sahifa (deep link, ulashilgan havola) — kirgandan keyin shu yerga. */
  target: string | null;
  remember(target: string): void;
  /** Manzilni bir marta oladi va tozalaydi. */
  take(): string | null;
}

export const useGuestReturn = create<GuestReturnState>()((set, get) => ({
  target: null,
  remember: (target) => set({ target: target === '/' ? null : target }),
  take: () => {
    const t = get().target;
    set({ target: null });
    return t;
  },
}));
