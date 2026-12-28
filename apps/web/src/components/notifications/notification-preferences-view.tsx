'use client';

import {
  NOTIFICATION_TYPES,
  notificationDefaultEnabled,
  USER_NOTIFICATION_CHANNELS,
  type NotificationType,
} from '@zornavo/shared';
import { Bell, ChevronLeft, Lock } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { TelegramIcon } from '@/components/auth/social-buttons';
import { usePageChrome } from '@/components/layout/page-chrome';
import { Skel } from '@/components/ui/skeletons';
import { EmptyState, ErrorState } from '@/components/ui/states';
import {
  useNotificationPreferences,
  useUpdateNotificationPreference,
} from '@/hooks/use-notifications';
import { cn } from '@/lib/utils/cn';
import { useAuth } from '@/stores/auth';
import { useUi } from '@/stores/ui';
import { TelegramCard, useTelegramStatus } from './telegram-card';

type Channel = (typeof USER_NOTIFICATION_CHANNELS)[number];
/** `system` — o'chirib bo'lmaydi (API `NOTIFICATION_TYPE_LOCKED`), alohida qulflangan qatorda. */
const EDITABLE_TYPES = NOTIFICATION_TYPES.filter(
  (x): x is Exclude<NotificationType, 'system'> => x !== 'system',
);

function Toggle({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange?: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-disabled={disabled || undefined}
      disabled={disabled}
      onClick={() => onChange?.(!checked)}
      className={cn(
        'relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed',
        checked ? 'bg-accent' : 'bg-white/20',
        disabled && 'opacity-60',
      )}
    >
      <span
        className={cn(
          'absolute left-0 top-1 size-5 rounded-full bg-white shadow transition-transform duration-200',
          checked ? 'translate-x-6' : 'translate-x-1',
        )}
      />
    </button>
  );
}

export function NotificationPreferencesView() {
  const t = useTranslations('inbox');
  const th = useTranslations('header');
  const status = useAuth((s) => s.status);
  const prefs = useNotificationPreferences();
  const update = useUpdateNotificationPreference();
  usePageChrome(t('prefs.title'));
  // Telegram ustuni faqat bot ulanganda (aks holda tugmalar hech narsa qilmaydi).
  const telegram = useTelegramStatus().data;
  const channels = USER_NOTIFICATION_CHANNELS.filter(
    (c) => c !== 'telegram' || (telegram?.available && telegram.linked && !telegram.blocked),
  );
  const grid = cn(
    'grid items-center gap-x-3 px-4 sm:gap-x-8 sm:px-6',
    // Uchta tugma yonida tor ekranda nomga joy qolmaydi — u alohida qatorda.
    channels.length === 3
      ? 'grid-cols-3 gap-y-2 max-sm:justify-items-center max-sm:[&>:first-child]:col-span-3 max-sm:[&>:first-child]:justify-self-start sm:grid-cols-[1fr_auto_auto_auto]'
      : 'grid-cols-[1fr_auto_auto]',
  );

  const enabled = (type: NotificationType, channel: Channel) =>
    prefs.data?.find((p) => p.type === type && p.channel === channel)?.enabled ??
    notificationDefaultEnabled(type, channel);

  return (
    <div className="mx-auto max-w-3xl px-4 pb-12 pt-2 md:px-6 lg:px-8">
      <Link
        href="/notifications"
        className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-fg-2 hover:text-fg"
      >
        <ChevronLeft className="size-4" aria-hidden /> {t('prefs.back')}
      </Link>
      <h1 className="text-3xl font-extrabold tracking-tight md:text-4xl">{t('prefs.title')}</h1>
      <p className="mb-6 mt-2 max-w-xl text-sm text-fg-2">{t('prefs.hint')}</p>

      {status === 'anonymous' ? (
        <EmptyState
          icon={Bell}
          title={t('loginTitle')}
          action={{ label: th('login'), onClick: () => useUi.getState().openLogin('generic') }}
        />
      ) : prefs.isError ? (
        <ErrorState onRetry={() => void prefs.refetch()} />
      ) : (
        <>
          <TelegramCard />
          <section
            className="overflow-hidden rounded-2xl border border-white/[0.06] bg-surface"
            aria-label={t('prefs.title')}
          >
            <div
              className={cn(
                grid,
                'border-b border-white/[0.06] py-3 text-xs font-semibold uppercase tracking-wider text-fg-3',
              )}
            >
              <span>{t('prefs.type')}</span>
              {channels.map((c) =>
                c === 'telegram' ? (
                  <span
                    key={c}
                    className="flex w-12 justify-center"
                    role="img"
                    aria-label="Telegram"
                  >
                    {TelegramIcon}
                  </span>
                ) : (
                  <span key={c} className="w-12 text-center">
                    {t(`prefs.${c}`)}
                  </span>
                ),
              )}
            </div>
            <ul className="divide-y divide-white/[0.06]" data-testid="notification-prefs">
              {EDITABLE_TYPES.map((type) => (
                <li key={type} className={cn(grid, 'py-3')}>
                  <span className="text-[15px] font-medium">{t(`types.${type}`)}</span>
                  {channels.map((channel) =>
                    prefs.isLoading || status !== 'authenticated' ? (
                      <Skel key={channel} className="h-7 w-12 rounded-full" />
                    ) : (
                      <Toggle
                        key={channel}
                        checked={enabled(type, channel)}
                        label={t('prefs.toggle', {
                          type: t(`types.${type}`),
                          channel: t(`prefs.${channel}`),
                        })}
                        onChange={(v) => update.mutate({ type, channel, enabled: v })}
                      />
                    ),
                  )}
                </li>
              ))}
              <li
                className={cn(grid, 'bg-white/[0.02] py-3')}
                data-testid="notification-prefs-system"
              >
                <span>
                  <span className="flex items-center gap-2 text-[15px] font-medium">
                    <Lock className="size-4 text-fg-3" aria-hidden /> {t('prefs.systemTitle')}
                  </span>
                  <span className="mt-0.5 block text-xs text-fg-3">{t('prefs.systemLocked')}</span>
                </span>
                {channels.map((channel) => (
                  <Toggle
                    key={channel}
                    checked
                    disabled
                    label={t('prefs.toggle', {
                      type: t('prefs.systemTitle'),
                      channel: t(`prefs.${channel}`),
                    })}
                  />
                ))}
              </li>
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
