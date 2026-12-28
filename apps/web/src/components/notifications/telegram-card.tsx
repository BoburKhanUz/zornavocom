'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { TelegramIcon } from '@/components/auth/social-buttons';
import { Button, buttonClass } from '@/components/ui/button';
import { api } from '@/lib/api';
import { qk } from '@/lib/query-keys';
import { useAuth } from '@/stores/auth';
import { toast } from '@/stores/toast';

/** Telegram bildirishnomalari holati. `waiting` — odam botda Start bosishi kutilmoqda (tez-tez tekshiriladi). */
export function useTelegramStatus(waiting = false) {
  const authed = useAuth((s) => s.status === 'authenticated');
  return useQuery({
    queryKey: qk.telegram,
    queryFn: () => api.notifications.telegram(),
    enabled: authed,
    refetchInterval: (q) => (waiting && !q.state.data?.linked ? 3000 : false),
    refetchOnWindowFocus: 'always',
  });
}

/** Bildirishnoma sozlamalari tepasidagi "Telegram'ga ulash" kartasi. Bot sozlanmagan bo'lsa ko'rinmaydi. */
export function TelegramCard() {
  const t = useTranslations('inbox');
  const qc = useQueryClient();
  const [url, setUrl] = useState<string | null>(null);
  const { data } = useTelegramStatus(Boolean(url));
  const onError = () => toast({ message: t('error'), tone: 'error' });
  const link = useMutation({
    mutationFn: () => api.notifications.telegramLink(),
    onSuccess: (r) => setUrl(r.url),
    onError,
  });
  const unlink = useMutation({
    mutationFn: () => api.notifications.telegramUnlink(),
    onSuccess: (s) => {
      setUrl(null);
      qc.setQueryData(qk.telegram, s);
    },
    onError,
  });
  if (!data?.available) return null;
  const hint = data.blocked
    ? t('telegram.blocked')
    : data.linked
      ? data.username
        ? `@${data.username}`
        : t('telegram.linked')
      : url
        ? t('telegram.waiting')
        : t('telegram.hint');
  return (
    <section
      className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl border border-white/[0.06] bg-surface p-4 sm:px-6"
      aria-label="Telegram"
      data-testid="telegram-card"
    >
      <span className="[&>svg]:size-9">{TelegramIcon}</span>
      <div className="min-w-0 flex-1 basis-40">
        <p className="text-[15px] font-semibold">
          {data.linked && !data.blocked ? t('telegram.linked') : t('telegram.title')}
        </p>
        <p className="text-sm text-fg-2" aria-live="polite">
          {hint}
        </p>
      </div>
      {data.linked && !data.blocked ? (
        <Button
          variant="outline"
          className="w-full sm:w-auto"
          loading={unlink.isPending}
          onClick={() => unlink.mutate()}
        >
          {t('telegram.disconnect')}
        </Button>
      ) : url ? (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonClass({ className: 'w-full sm:w-auto' })}
        >
          {t('telegram.open')}
        </a>
      ) : (
        <Button className="w-full sm:w-auto" loading={link.isPending} onClick={() => link.mutate()}>
          {t('telegram.connect')}
        </Button>
      )}
    </section>
  );
}
