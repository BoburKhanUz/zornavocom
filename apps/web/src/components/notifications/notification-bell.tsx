'use client';

import { Bell } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useUnreadCount } from '@/hooks/use-notifications';
import { cn } from '@/lib/utils/cn';

/** Sarlavhadagi qo'ng'iroqcha: o'qilmaganlar soni (99+), bosilganda — inbox sahifasi. */
export function NotificationBell({ className }: { className?: string }) {
  const t = useTranslations('inbox');
  const { data: unread = 0 } = useUnreadCount();
  const active = usePathname()?.startsWith('/notifications');
  const label = unread > 0 ? t('bellUnread', { count: unread }) : t('bell');
  return (
    <Link
      href="/notifications"
      aria-label={label}
      title={label}
      data-testid="notification-bell"
      aria-current={active ? 'page' : undefined}
      className={cn(
        'relative inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-black/40 text-fg-2 transition hover:scale-105 hover:bg-black/60 hover:text-fg',
        active && 'text-accent hover:text-accent',
        className,
      )}
    >
      <Bell className="size-[22px]" aria-hidden />
      {unread > 0 && (
        <span
          data-testid="notification-badge"
          aria-hidden
          className="absolute right-1 top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-accent px-1 text-[11px] font-bold leading-none text-on-accent ring-2 ring-[#09090b]"
        >
          {unread > 99 ? '99+' : unread}
        </span>
      )}
    </Link>
  );
}
