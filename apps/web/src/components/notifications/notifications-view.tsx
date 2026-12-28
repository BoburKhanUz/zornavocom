'use client';

import type { NotificationType, NotificationView } from '@zornavo/shared';
import {
  BarChart3,
  Bell,
  BellOff,
  Building2,
  CheckCheck,
  CreditCard,
  Crown,
  Disc3,
  FileText,
  Heart,
  Info,
  LifeBuoy,
  Megaphone,
  MessageCircle,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserPlus,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { usePageChrome } from '@/components/layout/page-chrome';
import { Button, buttonClass } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { Skel } from '@/components/ui/skeletons';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { Tabs, tabPanelProps } from '@/components/ui/tabs';
import {
  useNotificationActions,
  useNotificationsList,
  useUnreadCount,
} from '@/hooks/use-notifications';
import { notificationHref } from '@/lib/notification-links';
import { notificationText, relativeTime } from '@/lib/notifications';
import { cn } from '@/lib/utils/cn';
import { useAuth } from '@/stores/auth';
import { useUi } from '@/stores/ui';

const TYPE_ICON: Record<NotificationType, LucideIcon> = {
  new_release: Disc3,
  comment_reply: MessageCircle,
  comment_like: Heart,
  new_follower: UserPlus,
  moderation_result: ShieldCheck,
  contract_required: FileText,
  label_invitation: Building2,
  subscription: Crown,
  payment: CreditCard,
  payout: Wallet,
  royalty_statement: BarChart3,
  artist_weekly: BarChart3,
  support: LifeBuoy,
  system: Info,
  marketing: Megaphone,
};

const iconFor = (n: NotificationView) =>
  n.titleKey.startsWith('notifications.security.') ? ShieldAlert : (TYPE_ICON[n.type] ?? Bell);

function Row({ n }: { n: NotificationView }) {
  const tn = useTranslations('notifications');
  const t = useTranslations('inbox');
  const locale = useLocale();
  const router = useRouter();
  const { markRead, remove } = useNotificationActions();
  const { title, body } = notificationText(n, tn, locale);
  const link = notificationHref(n);
  const rel = relativeTime(n.createdAt, locale);
  const when =
    rel.kind === 'justNow'
      ? t('justNow')
      : rel.kind === 'yesterday'
        ? t('ago.yesterday')
        : rel.kind === 'date'
          ? rel.text
          : t(`ago.${rel.kind}`, { count: rel.count });
  const Icon = iconFor(n);

  const open = () => {
    if (!n.read) markRead.mutate([n.id]);
    if (!link) return;
    if (link.external) window.open(link.href, '_blank', 'noopener,noreferrer');
    else router.push(link.href);
  };

  return (
    <li
      data-testid="notification-item"
      data-read={n.read ? 'true' : 'false'}
      className={cn(
        'group relative flex items-start gap-3 rounded-xl px-3 py-3 transition-colors sm:gap-4 sm:px-4',
        n.read ? 'hover:bg-white/[0.04]' : 'bg-accent/[0.06] hover:bg-accent/[0.09]',
      )}
    >
      <button
        type="button"
        onClick={open}
        className="flex min-w-0 flex-1 items-start gap-3 text-left outline-offset-4 sm:gap-4"
      >
        <span
          className={cn(
            'mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-full ring-1',
            n.read
              ? 'bg-white/[0.05] text-fg-2 ring-white/10'
              : 'bg-accent/15 text-accent ring-accent/30',
          )}
        >
          <Icon className="size-5" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span
              className={cn(
                'line-clamp-2 text-[15px] leading-snug',
                n.read ? 'font-medium text-fg' : 'font-bold text-fg',
              )}
            >
              {title}
            </span>
          </span>
          {body && (
            <span className="mt-1 line-clamp-3 block text-sm leading-relaxed text-fg-2">
              {body}
            </span>
          )}
          <time dateTime={n.createdAt} className="mt-1.5 block text-xs text-fg-3">
            {when}
          </time>
        </span>
        {!n.read && (
          <span
            className="mt-2 size-2.5 shrink-0 rounded-full bg-accent"
            role="img"
            aria-label={t('unreadDot')}
          />
        )}
      </button>
      <div className="flex shrink-0 items-center gap-0.5 sm:opacity-0 sm:transition-opacity sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
        {!n.read && (
          <IconButton size="sm" label={t('markRead')} onClick={() => markRead.mutate([n.id])}>
            <CheckCheck className="size-[18px]" aria-hidden />
          </IconButton>
        )}
        <IconButton
          size="sm"
          label={t('delete')}
          onClick={() => remove.mutate(n)}
          data-testid="notification-delete"
        >
          <Trash2 className="size-[18px]" aria-hidden />
        </IconButton>
      </div>
    </li>
  );
}

function ListSkeleton() {
  return (
    <ul className="space-y-1" aria-hidden>
      {Array.from({ length: 6 }, (_, i) => (
        <li key={i} className="flex items-start gap-4 px-4 py-3">
          <Skel className="size-10 rounded-full" />
          <span className="flex-1 space-y-2">
            <Skel className="h-4 w-2/3" />
            <Skel className="h-3 w-5/6" />
            <Skel className="h-3 w-16" />
          </span>
        </li>
      ))}
    </ul>
  );
}

export function NotificationsView() {
  const t = useTranslations('inbox');
  const th = useTranslations('header');
  const status = useAuth((s) => s.status);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const list = useNotificationsList(filter);
  const { data: unread = 0 } = useUnreadCount();
  const { markAllRead } = useNotificationActions();
  const sentinel = useRef<HTMLDivElement>(null);
  usePageChrome(t('title'));

  const { hasNextPage, isFetchingNextPage, fetchNextPage } = list;
  // Ro'yxat oxiriga yetganda keyingi sahifa (tugma ham bor — klaviatura/eski brauzerlar uchun).
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasNextPage || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (e) => {
        if (e[0]?.isIntersecting && !isFetchingNextPage) void fetchNextPage();
      },
      { rootMargin: '400px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  const items = list.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <div className="mx-auto max-w-3xl px-4 pb-12 pt-2 md:px-6 lg:px-8">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-extrabold tracking-tight md:text-4xl">{t('title')}</h1>
        {status === 'authenticated' && (
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="sm"
              disabled={unread === 0 || markAllRead.isPending}
              onClick={() => markAllRead.mutate()}
              data-testid="mark-all-read"
            >
              <CheckCheck className="size-4" aria-hidden />
              <span className="hidden sm:inline">{t('markAllRead')}</span>
            </Button>
            <Link
              href="/settings/notifications"
              aria-label={t('settings')}
              title={t('settings')}
              className={buttonClass({ variant: 'ghost', size: 'sm', className: 'px-3' })}
            >
              <Settings2 className="size-4" aria-hidden />
            </Link>
          </div>
        )}
      </div>

      {status === 'unknown' ? (
        <ListSkeleton />
      ) : status === 'anonymous' ? (
        <EmptyState
          icon={Bell}
          title={t('loginTitle')}
          description={t('loginHint')}
          action={{ label: th('login'), onClick: () => useUi.getState().openLogin('generic') }}
          className="py-24"
        />
      ) : (
        <>
          <Tabs
            idBase="notif"
            value={filter}
            onChange={setFilter}
            label={t('title')}
            items={[
              { value: 'all', label: t('all') },
              {
                value: 'unread',
                label:
                  unread > 0 ? `${t('unread')} · ${unread > 99 ? '99+' : unread}` : t('unread'),
              },
            ]}
            className="mb-4"
          />
          <div {...tabPanelProps('notif', filter)} className="outline-none">
            {list.isLoading ? (
              <ListSkeleton />
            ) : list.isError ? (
              <ErrorState onRetry={() => void list.refetch()} />
            ) : items.length === 0 ? (
              <EmptyState
                icon={filter === 'unread' ? CheckCheck : BellOff}
                title={filter === 'unread' ? t('emptyUnread') : t('empty')}
                description={filter === 'unread' ? undefined : t('emptyHint')}
              />
            ) : (
              <>
                <ul className="space-y-1" aria-label={t('title')} data-testid="notification-list">
                  {items.map((n) => (
                    <Row key={n.id} n={n} />
                  ))}
                </ul>
                <div ref={sentinel} />
                {hasNextPage && (
                  <div className="mt-6 flex justify-center">
                    <Button
                      variant="secondary"
                      onClick={() => void fetchNextPage()}
                      disabled={isFetchingNextPage}
                    >
                      {t('loadMore')}
                    </Button>
                  </div>
                )}
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}
