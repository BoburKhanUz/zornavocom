'use client';

import {
  Bell,
  ChevronLeft,
  ChevronRight,
  Crown,
  Headphones,
  Keyboard,
  Languages,
  LifeBuoy,
  LogOut,
  ShieldCheck,
  Lock,
  UserRound,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import type { Locale } from '@zornavo/shared';
import { Avatar } from '@/components/account/avatar';
import { usePageChrome } from '@/components/layout/page-chrome';
import { Button } from '@/components/ui/button';
import { LOCALE_LABELS } from '@/i18n/config';
import { cn } from '@/lib/utils/cn';
import { useAuth } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { useUi } from '@/stores/ui';

type NavId =
  | 'profile'
  | 'subscription'
  | 'notifications'
  | 'playback'
  | 'language'
  | 'shortcuts'
  | 'security'
  | 'privacy'
  | 'support';

interface NavEntry {
  id: NavId;
  href: string;
  icon: LucideIcon;
  /** Mehmonga ko'rinmaydi. */
  auth?: boolean;
}

/** Guruhlar tartibi: hisob → ilova → xavfsizlik va yordam. */
const GROUPS: NavEntry[][] = [
  [
    { id: 'profile', href: '/settings/profile', icon: UserRound, auth: true },
    { id: 'subscription', href: '/account/subscription', icon: Crown, auth: true },
    { id: 'notifications', href: '/settings/notifications', icon: Bell, auth: true },
  ],
  [
    { id: 'playback', href: '/settings/playback', icon: Headphones },
    { id: 'language', href: '/settings/language', icon: Languages },
    { id: 'shortcuts', href: '/settings/shortcuts', icon: Keyboard },
  ],
  [
    { id: 'security', href: '/settings/security', icon: Lock, auth: true },
    { id: 'privacy', href: '/settings/privacy', icon: ShieldCheck, auth: true },
    { id: 'support', href: '/support', icon: LifeBuoy, auth: true },
  ],
];

const visibleGroups = (signedIn: boolean) =>
  GROUPS.map((g) => g.filter((e) => signedIn || !e.auth)).filter((g) => g.length > 0);

function useLogout() {
  const t = useTranslations('settings');
  const logout = useAuth((s) => s.logout);
  return async () => {
    await logout();
    toast({ message: t('loggedOut') });
  };
}

/** Kompyuterda chapdagi doimiy ro'yxat. `/settings` ning o'zi — birinchi bo'lim. */
function SideNav() {
  const t = useTranslations('settings');
  const pathname = usePathname();
  const user = useAuth((s) => s.user);
  const logout = useLogout();
  const groups = visibleGroups(Boolean(user));
  const current = pathname === '/settings' ? groups[0]?.[0]?.href : pathname;
  return (
    <nav aria-label={t('title')} className="sticky top-[4.5rem] hidden self-start lg:block">
      <p className="mb-6 px-3 text-xl font-extrabold leading-9 tracking-tight">{t('title')}</p>
      {groups.map((g, i) => (
        <ul key={i} className={cn(i > 0 && 'mt-3 border-t border-white/[0.06] pt-3')}>
          {g.map(({ id, href, icon: Icon }) => {
            const active = current === href || current?.startsWith(`${href}/`);
            return (
              <li key={id}>
                <Link
                  href={href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex min-h-10 items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors',
                    active
                      ? 'bg-white/[0.08] text-fg'
                      : 'text-fg-2 hover:bg-white/[0.04] hover:text-fg',
                  )}
                >
                  <Icon
                    className={cn('size-[18px] shrink-0', active && 'text-accent')}
                    aria-hidden
                  />
                  {t(`nav.${id}`)}
                </Link>
              </li>
            );
          })}
        </ul>
      ))}
      {user && (
        <button
          type="button"
          onClick={() => void logout()}
          className="mt-3 flex min-h-10 w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm font-medium text-fg-2 transition-colors hover:bg-white/[0.04] hover:text-danger"
        >
          <LogOut className="size-[18px] shrink-0" aria-hidden /> {t('logout')}
        </button>
      )}
    </nav>
  );
}

/** Sozlamalar sahifalari qobig'i: kompyuterda boshqa sahifalardek chapdan boshlanadigan ikki ustun, telefonda — bitta. */
export function SettingsShell({ children }: { children: ReactNode }) {
  return (
    <div className="max-w-6xl px-4 pb-12 pt-2 md:px-6 lg:grid lg:grid-cols-[13.5rem_minmax(0,1fr)] lg:gap-10 lg:px-8">
      <SideNav />
      <div className="mx-auto w-full min-w-0 max-w-2xl lg:mx-0 lg:max-w-none">{children}</div>
    </div>
  );
}

/** Bitta bo'lim: telefonda "Sozlamalar" ga qaytish havolasi, sarlavha va mazmun. */
export function SettingsPage({
  title,
  hint,
  action,
  children,
  testId,
}: {
  title: string;
  hint?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  testId?: string;
}) {
  const t = useTranslations('settings');
  usePageChrome(title);
  return (
    <div data-testid={testId}>
      <Link
        href="/settings"
        className="-ml-1 mb-1 inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-fg-2 hover:text-fg lg:hidden"
      >
        <ChevronLeft className="size-4" aria-hidden /> {t('title')}
      </Link>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-extrabold tracking-tight md:text-3xl">{title}</h1>
          {hint && <p className="mt-1.5 text-sm text-fg-2">{hint}</p>}
        </div>
        {action}
      </div>
      <div className="space-y-8">{children}</div>
    </div>
  );
}

/** Mehmonga: kirsangiz qanday sozlamalar ochilishini bildiradi. */
export function GuestCard() {
  const t = useTranslations('settings');
  const th = useTranslations('header');
  return (
    <div className="flex flex-col gap-4 rounded-2xl border border-white/[0.06] bg-surface p-5 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-sm text-fg-2">{t('guestHint')}</p>
      <Button className="shrink-0" onClick={() => useUi.getState().openLogin('generic')}>
        {th('login')}
      </Button>
    </div>
  );
}

/** Telefonda `/settings`: profil kartasi va guruhlangan bo'limlar. */
export function SettingsMenu() {
  const t = useTranslations('settings');
  const locale = useLocale() as Locale;
  const user = useAuth((s) => s.user);
  const status = useAuth((s) => s.status);
  const logout = useLogout();
  const row =
    'flex min-h-14 w-full items-center gap-3.5 px-4 py-3 text-left transition-colors active:bg-white/[0.05]';
  return (
    <div className="space-y-4">
      <h1 className="mb-5 text-3xl font-extrabold tracking-tight">{t('title')}</h1>
      {user ? (
        <Link
          href="/settings/profile"
          className="flex items-center gap-4 rounded-2xl border border-white/[0.06] bg-surface p-4 active:bg-white/[0.05]"
        >
          <Avatar name={user.displayName} url={user.avatarUrl} size={56} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-lg font-bold">{user.displayName}</span>
            <span className="block truncate text-sm text-fg-2">
              {user.username ? `@${user.username}` : t('editProfile')}
            </span>
          </span>
          <ChevronRight className="size-5 shrink-0 text-fg-3" aria-hidden />
        </Link>
      ) : (
        status !== 'unknown' && <GuestCard />
      )}
      {visibleGroups(Boolean(user)).map((g, i) => (
        <ul
          key={i}
          className="divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/[0.06] bg-surface"
        >
          {g
            // Profil — yuqoridagi karta; klaviatura yorliqlari telefonda kerak emas.
            .filter((e) => e.id !== 'profile')
            .map(({ id, href, icon: Icon }) => (
              <li key={id} className={cn(id === 'shortcuts' && 'pointer-coarse:hidden')}>
                <Link href={href} className={row}>
                  <Icon className="size-5 shrink-0 text-fg-2" aria-hidden />
                  <span className="min-w-0 flex-1 font-medium">{t(`nav.${id}`)}</span>
                  {id === 'language' && (
                    <span className="shrink-0 text-sm text-fg-3">
                      {LOCALE_LABELS[locale].native}
                    </span>
                  )}
                  <ChevronRight className="size-5 shrink-0 text-fg-3" aria-hidden />
                </Link>
              </li>
            ))}
        </ul>
      ))}
      {user && (
        <div className="overflow-hidden rounded-2xl border border-white/[0.06] bg-surface">
          <button type="button" onClick={() => void logout()} className={cn(row, 'text-danger')}>
            <LogOut className="size-5 shrink-0" aria-hidden />
            <span className="font-medium">{t('logout')}</span>
          </button>
        </div>
      )}
    </div>
  );
}
