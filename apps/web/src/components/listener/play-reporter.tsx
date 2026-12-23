'use client';

import { skipLimitRetryMinutes } from '@zornavo/shared';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { api } from '@/lib/api';
import { createWebPlayReporter } from '@/lib/play-reporting';
import { useAuth } from '@/stores/auth';
import { getPlayerStore, setSkipLimitHandler } from '@/stores/player-instance';
import { toast } from '@/stores/toast';

let reporterRef: ReturnType<typeof createWebPlayReporter> | null = null;

/**
 * Ko'rinmas: pleyer holatidan tinglash hodisalarini yig'adi va `POST /plays` ga yuboradi (oflayn navbat bilan),
 * hamda server skip limiti (`429 SKIP_LIMIT_REACHED`) xabarini ko'rsatadi.
 */
export function PlayReporter() {
  const t = useTranslations('listener.skip');
  const router = useRouter();
  const userId = useAuth((s) => s.user?.id ?? null);

  useEffect(() => {
    setSkipLimitHandler((details) => {
      const minutes = skipLimitRetryMinutes(details);
      toast({
        message: minutes > 0 ? t('limitReached', { minutes }) : t('limitReachedSoon'),
        tone: 'error',
        action: { label: t('premium'), onClick: () => router.push('/premium') },
      });
    });
  }, [t, router]);

  useEffect(() => {
    const reporter = createWebPlayReporter({
      storage: window.localStorage,
      send: (events) => api.listener.recordPlays(events),
      uuid: () => crypto.randomUUID(),
    });
    reporterRef = reporter;
    const store = getPlayerStore();
    reporter.onPlayerState(store.getState(), null);
    const unsub = store.subscribe((s, prev) => reporter.onPlayerState(s, prev));
    const onHide = () => {
      if (document.visibilityState === 'hidden') reporter.persistCurrent();
      else void reporter.flush();
    };
    const onOnline = () => void reporter.flush();
    const onUnload = () => reporter.persistCurrent();
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('online', onOnline);
    window.addEventListener('pagehide', onUnload);
    const interval = window.setInterval(() => void reporter.flush(), 60_000);
    return () => {
      unsub();
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('pagehide', onUnload);
      window.clearInterval(interval);
      reporter.dispose();
      reporterRef = null;
    };
  }, []);

  useEffect(() => {
    void reporterRef?.setUser(userId);
  }, [userId]);

  return null;
}
