'use client';

import { useQuery } from '@tanstack/react-query';
import { useLocale } from 'next-intl';
import {
  DEFAULT_PUBLIC_SETTINGS,
  resolveListenerFlag,
  type ClientPublicSettings,
  type ListenerFlagKey,
} from '@zornavo/shared';
import { api } from './api';

/**
 * Admin "Flags" va ommaviy sozlamalar (`GET /flags`, `GET /settings/public`).
 * Server 30 s keshlaydi; klient 5 daqiqa yangi deb hisoblaydi va oyna fokusida yangilaydi.
 * Xato yoki yuklanayotganda — standart qiymatlar (imkoniyatlar yoqiq), ilova bloklanmaydi.
 */
export const LISTENER_CONFIG_STALE_MS = 5 * 60_000;

export const listenerConfigKeys = {
  flags: (locale: string) => ['listener', 'flags', locale] as const,
  settings: ['listener', 'public-settings'] as const,
};

export function useFlags(): Record<string, boolean> | null {
  const locale = useLocale();
  const { data } = useQuery({
    queryKey: listenerConfigKeys.flags(locale),
    queryFn: () => api.listener.flags({ locale }),
    staleTime: LISTENER_CONFIG_STALE_MS,
    retry: 1,
  });
  return data ?? null;
}

/** Bayroq qiymati. Server javobi kelguncha `LISTENER_FLAGS` dagi standart qiymat. */
export function useFlag(key: ListenerFlagKey): boolean {
  return resolveListenerFlag(useFlags(), key);
}

export function usePublicSettings(): ClientPublicSettings {
  const { data } = useQuery({
    queryKey: listenerConfigKeys.settings,
    queryFn: () => api.listener.publicSettings(),
    staleTime: LISTENER_CONFIG_STALE_MS,
    retry: 1,
  });
  return data ?? DEFAULT_PUBLIC_SETTINGS;
}
