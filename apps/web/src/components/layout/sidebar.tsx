'use client';

import {
  BarChart3,
  Clock,
  Crown,
  Heart,
  Home,
  LayoutGrid,
  Library,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import type { LucideIcon } from 'lucide-react';
import { usePremiumNavLabel } from '@/components/billing/shared';
import { CoverImage } from '@/components/ui/cover-image';
import { Logo, LogoMark } from '@/components/ui/logo';
import { useIsAuthed, useMyPlaylists } from '@/hooks/use-library';
import { useFlag } from '@/lib/listener-config';
import { cn } from '@/lib/utils/cn';
import { useSettings } from '@/stores/settings';
import { useUi } from '@/stores/ui';
import { usePlayer } from '@/stores/player-instance';

function NavItem({
  href,
  icon: Icon,
  label,
  collapsed,
  exact,
}: {
  href: string;
  icon: LucideIcon;
  label: string;
  collapsed: boolean;
  exact?: boolean;
}) {
  const pathname = usePathname();
  const active = exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
  return (
    <Link
      href={href}
      // Asosiy menyu sahifalari to'liq oldindan yuklanadi — bosilganda server kutilmaydi.
      prefetch
      aria-current={active ? 'page' : undefined}
      title={collapsed ? label : undefined}
      className={cn(
        'group relative flex h-11 items-center gap-3.5 rounded-lg text-[15px] font-medium transition-colors',
        collapsed ? 'justify-center px-0' : 'px-3',
        active ? 'bg-accent/10 text-accent' : 'text-fg-2 hover:bg-white/[0.05] hover:text-fg',
      )}
    >
      {active && (
        <span
          aria-hidden
          className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-accent"
        />
      )}
      <Icon className="size-[22px] shrink-0" aria-hidden strokeWidth={active ? 2.4 : 2} />
      <span className={cn('truncate', collapsed && 'sr-only')}>{label}</span>
    </Link>
  );
}

function GroupLabel({ children, collapsed }: { children: string; collapsed: boolean }) {
  return collapsed ? (
    <div className="mx-auto my-3 h-px w-8 bg-white/10" role="separator" />
  ) : (
    <div className="mb-1 mt-6 px-3 text-[11px] font-bold uppercase tracking-[0.12em] text-fg-3">
      {children}
    </div>
  );
}

export function Sidebar() {
  const t = useTranslations('nav');
  const premiumLabel = usePremiumNavLabel();
  const userCollapsed = useSettings((s) => s.sidebarCollapsed);
  const toggle = useSettings((s) => s.toggleSidebar);
  const authed = useIsAuthed();
  const chartsOn = useFlag('listener.charts');
  const { data: playlists } = useMyPlaylists();
  const pathname = usePathname();
  const contextId = usePlayer((s) => (s.isPlaying ? s.contextId : null));
  const openCreate = useUi((s) => s.openCreatePlaylist);
  const openLogin = useUi((s) => s.openLogin);

  // md: doim ixcham; lg+: foydalanuvchi tanlovi
  const collapsedLg = userCollapsed;

  const content = (collapsed: boolean) => (
    <>
      <div
        className={cn(
          'flex h-[var(--header-h)] shrink-0 items-center pt-[var(--safe-top)]',
          collapsed ? 'justify-center' : 'px-5',
        )}
      >
        <Link href="/" aria-label="ZoʻrNavo" className="rounded-lg">
          {collapsed ? <LogoMark /> : <Logo />}
        </Link>
      </div>
      <nav
        aria-label={t('main')}
        className={cn('no-scrollbar flex-1 overflow-y-auto pb-4', collapsed ? 'px-3' : 'px-3')}
      >
        <div className="space-y-0.5">
          <NavItem href="/" icon={Home} label={t('home')} collapsed={collapsed} exact />
          <NavItem href="/search" icon={Search} label={t('search')} collapsed={collapsed} />
        </div>
        <GroupLabel collapsed={collapsed}>{t('discover')}</GroupLabel>
        <div className="space-y-0.5">
          <NavItem href="/genres" icon={LayoutGrid} label={t('genres')} collapsed={collapsed} />
          {chartsOn && (
            <NavItem href="/charts" icon={BarChart3} label={t('charts')} collapsed={collapsed} />
          )}
          <NavItem href="/premium" icon={Crown} label={premiumLabel} collapsed={collapsed} />
        </div>
        <GroupLabel collapsed={collapsed}>{t('yourLibrary')}</GroupLabel>
        <div className="space-y-0.5">
          <NavItem
            href="/library"
            icon={Library}
            label={t('library')}
            collapsed={collapsed}
            exact
          />
          <NavItem href="/library/liked" icon={Heart} label={t('liked')} collapsed={collapsed} />
          <NavItem
            href="/library/history"
            icon={Clock}
            label={t('history')}
            collapsed={collapsed}
          />
        </div>
        <div
          className={cn(
            'mt-6 flex items-center',
            collapsed ? 'justify-center' : 'justify-between px-3',
          )}
        >
          {!collapsed && (
            <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-fg-3">
              {t('playlists')}
            </span>
          )}
          <button
            type="button"
            onClick={() => (authed ? openCreate() : openLogin('library'))}
            aria-label={t('createPlaylist')}
            title={t('createPlaylist')}
            className="inline-flex size-9 items-center justify-center rounded-full text-fg-2 transition hover:bg-white/8 hover:text-fg active:scale-90"
          >
            <Plus className="size-5" aria-hidden />
          </button>
        </div>
        {authed && playlists && (
          <ul className="mt-1 space-y-0.5">
            {playlists.map((p) => {
              const active = pathname === `/playlist/${p.id}`;
              return (
                <li key={p.id}>
                  <Link
                    href={`/playlist/${p.id}`}
                    title={p.title}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'flex items-center gap-3 rounded-lg p-1.5 transition-colors hover:bg-white/[0.05]',
                      collapsed && 'justify-center',
                      active && 'bg-white/[0.06]',
                    )}
                  >
                    <CoverImage src={p.coverUrl} alt="" className="size-9 shrink-0" rounded="sm" />
                    {!collapsed && (
                      <span className="min-w-0 flex-1">
                        <span
                          className={cn(
                            'block truncate text-sm font-medium',
                            contextId === p.id ? 'text-accent' : 'text-fg',
                          )}
                        >
                          {p.title}
                        </span>
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </nav>
      <div
        className={cn('shrink-0 border-t border-white/[0.06] py-2', collapsed ? 'px-3' : 'px-3')}
      >
        <NavItem href="/settings" icon={Settings} label={t('settings')} collapsed={collapsed} />
        <button
          type="button"
          onClick={toggle}
          aria-label={collapsed ? t('expandSidebar') : t('collapseSidebar')}
          title={collapsed ? t('expandSidebar') : t('collapseSidebar')}
          className={cn(
            'mt-0.5 hidden h-11 w-full items-center gap-3.5 rounded-lg text-[15px] font-medium text-fg-2 transition-colors hover:bg-white/[0.05] hover:text-fg lg:flex',
            collapsed ? 'justify-center' : 'px-3',
          )}
        >
          {collapsed ? (
            <PanelLeftOpen className="size-[22px]" aria-hidden />
          ) : (
            <PanelLeftClose className="size-[22px]" aria-hidden />
          )}
          {!collapsed && <span>{t('collapseSidebar')}</span>}
        </button>
      </div>
    </>
  );

  return (
    <>
      {/* Planshet: ikonkali panel */}
      <aside className="print:hidden fixed bottom-[var(--player-h)] left-0 top-0 z-30 hidden w-[var(--sidebar-w-collapsed)] flex-col border-r border-white/[0.06] bg-bg md:flex lg:hidden">
        {content(true)}
      </aside>
      {/* Desktop */}
      <aside
        className={cn(
          'print:hidden fixed bottom-[var(--player-h)] left-0 top-0 z-30 hidden flex-col border-r border-white/[0.06] bg-bg transition-[width] duration-300 ease-out lg:flex',
          collapsedLg ? 'w-[var(--sidebar-w-collapsed)]' : 'w-[var(--sidebar-w)]',
        )}
      >
        {content(collapsedLg)}
      </aside>
    </>
  );
}
