'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LazyMotion } from 'motion/react';
import { useEffect, useState, type ReactNode } from 'react';
import { isApiError } from '@/lib/api';
import { onMfaRequired } from '@/lib/auth/mfa';
import { setObservabilityUser } from '@/lib/observability';
import { setClientRuntimeConfig, type RuntimeConfig } from '@/lib/runtime-config';
import { useAuth } from '@/stores/auth';
import { useSettings } from '@/stores/settings';

const motionFeatures = () => import('@/lib/motion-features').then((m) => m.default);

export function Providers({ children, runtime }: { children: ReactNode; runtime: RuntimeConfig }) {
  // Render paytida (effektdan oldin) o'rnatiladi: bolalar komponentlar API'ga murojaat qilishidan avval
  setClientRuntimeConfig(runtime);
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            refetchOnWindowFocus: false,
            // 4xx va 503 OVERLOADED qayta so'ralmaydi: HTTP qatlami (lib/api/retry.ts) Retry-After bo'yicha
            // allaqachon takrorlagan — bu yerda yana urinish yukni ko'paytiradi.
            retry: (count, e) =>
              !(
                isApiError(e) &&
                ((e.statusCode >= 400 && e.statusCode < 500) || e.code === 'OVERLOADED')
              ) && count < 2,
          },
        },
      }),
  );

  useEffect(() => {
    void useSettings.persist.rehydrate();
    void useAuth.getState().bootstrap();
    // SEC2-N01: istalgan so'rov `403 MFA_REQUIRED` qaytarsa — 2FA oynasi (MfaModal / kirish shaklidagi bosqich).
    return onMfaRequired(() => useAuth.getState().requireMfa());
  }, []);

  // Kirgan foydalanuvchida 18+ sozlamasi profildan olinadi
  const user = useAuth((s) => s.user);
  useEffect(() => {
    if (user) useSettings.getState().setHideExplicit(user.hideExplicit);
  }, [user]);
  // Xatolarni kuzatish: faqat ichki foydalanuvchi id (telefon/email emas).
  const userId = user?.id;
  useEffect(() => setObservabilityUser(userId ?? null), [userId]);

  return (
    <QueryClientProvider client={client}>
      <LazyMotion features={motionFeatures} strict>
        {children}
      </LazyMotion>
    </QueryClientProvider>
  );
}
