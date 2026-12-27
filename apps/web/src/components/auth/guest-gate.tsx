'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { guestAccessAllowed } from '@zornavo/shared';
import { Loader2 } from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect } from 'react';
import { Logo } from '@/components/ui/logo';
import { api } from '@/lib/api';
import { onLoginRequired } from '@/lib/api/http';
import { isGuestOpenPath, loginPathFor } from '@/lib/guest-access';
import { LISTENER_CONFIG_STALE_MS, listenerConfigKeys } from '@/lib/listener-config';
import { useAuth } from '@/stores/auth';

export type GuestGateState = 'open' | 'checking' | 'redirect';

/** Sof qaror (testlanadi): mehmon kirishi yopiq va foydalanuvchi kirmagan bo'lsa, ochiq bo'lmagan sahifa ko'rsatilmaydi. */
export function guestGateState(o: {
  guestAccessWeb: boolean | undefined;
  status: 'unknown' | 'authenticated' | 'anonymous';
  pathname: string;
}): GuestGateState {
  if (o.guestAccessWeb !== false || isGuestOpenPath(o.pathname) || o.status === 'authenticated')
    return 'open';
  return o.status === 'unknown' ? 'checking' : 'redirect';
}

/**
 * "Faqat akkaunt bilan" (`guest_access_web = false`) — klient qatlami. Middleware cookie bo'yicha birinchi
 * yo'naltirishni qiladi; bu hook haqiqiy holatni (`/me`) hal qiladi: sessiya tugagan, chiqib ketgan yoki API
 * `401 LOGIN_REQUIRED` qaytargan mehmon `/login?next=...` ga yuboriladi.
 */
export function useGuestGate(): GuestGateState {
  const qc = useQueryClient();
  const router = useRouter();
  const pathname = usePathname() ?? '/';
  const status = useAuth((s) => s.status);
  const { data } = useQuery({
    queryKey: listenerConfigKeys.settings,
    queryFn: () => api.listener.publicSettings(),
    staleTime: LISTENER_CONFIG_STALE_MS,
    retry: 1,
  });
  const state = guestGateState({
    guestAccessWeb: data ? guestAccessAllowed(data, 'web') : undefined,
    status,
    pathname,
  });

  // Server rejimni yopgan, klient keshi esa eski: API javobi sozlamalarni darhol yangilatadi.
  useEffect(
    () =>
      onLoginRequired(() => void qc.invalidateQueries({ queryKey: listenerConfigKeys.settings })),
    [qc],
  );

  useEffect(() => {
    if (state === 'redirect')
      router.replace(
        loginPathFor(pathname, typeof window === 'undefined' ? '' : window.location.search),
      );
  }, [state, pathname, router]);

  return state;
}

/** Yo'naltirish/tekshiruv paytidagi ekran: katalog ko'rinmaydi va so'ralmaydi. */
export function GuestGateScreen() {
  const t = useTranslations('auth');
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-dvh flex-col items-center justify-center gap-5 px-6 text-center"
      data-testid="guest-gate"
    >
      <Logo />
      <Loader2 className="size-6 animate-spin text-accent" aria-hidden />
      <p className="max-w-sm text-sm text-fg-2">{t('loginRequiredRedirecting')}</p>
    </div>
  );
}
