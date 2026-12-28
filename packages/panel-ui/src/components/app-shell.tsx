'use client';
import { useEffect, useState, type ComponentType, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { ChevronDown, Menu, PanelLeftClose, PanelLeftOpen, Search, X } from 'lucide-react';
import { cn } from '../lib/cn';
import { useI18n } from '../i18n/provider';
import { useLocalStorage } from '../hooks/use-local-storage';
import { Tooltip } from './menu';
import { Kbd } from './card';
import { CommandPalette, type CommandItem } from './command-palette';

export interface NavItem {
  href: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  badge?: number | string;
  /** Faol holat uchun aniq moslik. */
  exact?: boolean;
  keywords?: string;
}
export interface NavGroup {
  id: string;
  label?: string;
  items: NavItem[];
  collapsible?: boolean;
}

function isActive(pathname: string, item: NavItem) {
  if (item.exact || item.href === '/') return pathname === item.href;
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

function NavList({
  groups,
  collapsed,
  onNavigate,
}: {
  groups: NavGroup[];
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const [closedGroups, setClosedGroups] = useLocalStorage<string[]>('zn.nav.closed', []);
  const { t } = useI18n();
  return (
    <nav className="flex flex-col gap-4" aria-label={t('common.mainNav')}>
      {groups.map((g) => {
        const groupActive = g.items.some((i) => isActive(pathname, i));
        const open = collapsed || !g.collapsible || groupActive || !closedGroups.includes(g.id);
        return (
          <div key={g.id}>
            {g.label && !collapsed && (
              <button
                type="button"
                disabled={!g.collapsible}
                onClick={() =>
                  setClosedGroups((c) =>
                    c.includes(g.id) ? c.filter((x) => x !== g.id) : [...c, g.id],
                  )
                }
                aria-expanded={open}
                className="mb-1 flex w-full items-center justify-between rounded px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-fg-subtle enabled:hover:text-fg-muted"
              >
                {g.label}
                {g.collapsible && (
                  <ChevronDown
                    className={cn('size-3.5 transition-transform', !open && '-rotate-90')}
                    aria-hidden
                  />
                )}
              </button>
            )}
            {collapsed && g.label && <div className="mx-auto mb-2 h-px w-6 bg-line" aria-hidden />}
            {open && (
              <ul className="flex flex-col gap-0.5">
                {g.items.map((item) => {
                  // Ichki sahifaning o'z bandi bo'lsa (Katalog → Qo'shiq qo'shish), faqat shu band yonadi
                  const active =
                    isActive(pathname, item) &&
                    !groups.some((x) =>
                      x.items.some(
                        (o) => o.href.length > item.href.length && isActive(pathname, o),
                      ),
                    );
                  const Icon = item.icon;
                  const link = (
                    <Link
                      href={item.href}
                      onClick={onNavigate}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'group relative flex min-h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors [@media(pointer:coarse)]:min-h-[44px]',
                        active
                          ? 'bg-white/[0.08] text-fg'
                          : 'text-fg-muted hover:bg-white/[0.04] hover:text-fg',
                        collapsed && 'justify-center px-0',
                      )}
                    >
                      {active && (
                        <span
                          className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r bg-accent"
                          aria-hidden
                        />
                      )}
                      <Icon
                        className={cn(
                          'size-[18px] shrink-0',
                          active ? 'text-accent' : 'text-fg-subtle group-hover:text-fg-muted',
                        )}
                      />
                      {/* Uzun tarjimalar (uz-Cyrl/ru) kesilmasin — ikki qatorga o'tadi */}
                      {!collapsed && (
                        <span className="min-w-0 py-1.5 leading-tight [overflow-wrap:anywhere]">
                          {item.label}
                        </span>
                      )}
                      {!collapsed && item.badge !== undefined && item.badge !== 0 && (
                        <span className="tabular ml-auto rounded-full bg-accent/15 px-2 py-0.5 text-[11px] font-semibold text-accent">
                          {item.badge}
                        </span>
                      )}
                      {collapsed && item.badge !== undefined && item.badge !== 0 && (
                        <span
                          className="absolute right-2 top-2 size-2 rounded-full bg-accent"
                          aria-hidden
                        />
                      )}
                    </Link>
                  );
                  return (
                    <li key={item.href}>
                      {collapsed ? (
                        <Tooltip content={item.label} side="right">
                          {link}
                        </Tooltip>
                      ) : (
                        link
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        );
      })}
    </nav>
  );
}

export function AppShell({
  groups,
  brand,
  brandCollapsed,
  topbarRight,
  sidebarFooter,
  children,
  banner,
  commands = [],
}: {
  groups: NavGroup[];
  brand: ReactNode;
  brandCollapsed?: ReactNode;
  topbarRight?: ReactNode;
  sidebarFooter?: ReactNode;
  children: ReactNode;
  banner?: ReactNode;
  commands?: CommandItem[];
}) {
  const { t } = useI18n();
  const [collapsed, setCollapsed] = useLocalStorage('zn.sidebar.collapsed', false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const pathname = usePathname();
  useEffect(() => setMobileOpen(false), [pathname]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);
  const navCommands: CommandItem[] = groups.flatMap((g) =>
    g.items.map((i) => ({
      id: i.href,
      label: i.label,
      group: g.label ?? '',
      href: i.href,
      icon: i.icon,
      keywords: i.keywords,
    })),
  );

  return (
    <div className="min-h-dvh bg-bg">
      <a
        href="#main"
        className="sr-only z-[100] rounded-lg bg-accent px-4 py-2 font-semibold text-accent-fg focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        {t('common.skipToContent')}
      </a>
      {/* Desktop sidebar */}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-line bg-bg transition-[width] duration-200 lg:flex',
          collapsed ? 'w-[72px]' : 'w-64',
        )}
      >
        <div
          className={cn(
            'flex h-16 shrink-0 items-center border-b border-line',
            collapsed ? 'justify-center px-2' : 'px-5',
          )}
        >
          {collapsed ? (brandCollapsed ?? brand) : brand}
        </div>
        <div className={cn('flex-1 overflow-y-auto py-4', collapsed ? 'px-3' : 'px-3')}>
          <NavList groups={groups} collapsed={collapsed} />
        </div>
        <div className="shrink-0 border-t border-line p-3">
          {!collapsed && sidebarFooter}
          <button
            type="button"
            onClick={() => setCollapsed(!collapsed)}
            className={cn(
              'mt-1 flex min-h-10 w-full items-center gap-3 rounded-lg px-3 text-sm text-fg-subtle hover:bg-white/[0.04] hover:text-fg',
              collapsed && 'justify-center px-0',
            )}
            aria-label={collapsed ? t('common.expandSidebar') : t('common.collapseSidebar')}
          >
            {collapsed ? (
              <PanelLeftOpen className="size-[18px]" />
            ) : (
              <PanelLeftClose className="size-[18px]" />
            )}
            {!collapsed && t('common.collapseSidebar')}
          </button>
        </div>
      </aside>

      {/* Mobil drawer */}
      <DialogPrimitive.Root open={mobileOpen} onOpenChange={setMobileOpen}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-black/70 animate-fade-in lg:hidden" />
          <DialogPrimitive.Content className="fixed inset-y-0 left-0 z-50 flex w-[86vw] max-w-xs flex-col border-r border-line bg-bg animate-slide-in-left lg:hidden">
            <DialogPrimitive.Title className="sr-only">
              {t('common.openMenu')}
            </DialogPrimitive.Title>
            <DialogPrimitive.Description className="sr-only">
              {t('common.openMenu')}
            </DialogPrimitive.Description>
            <div className="flex h-16 items-center justify-between border-b border-line px-4">
              {brand}
              <DialogPrimitive.Close
                className="inline-flex size-11 items-center justify-center rounded-lg text-fg-muted hover:bg-bg-hover"
                aria-label={t('common.closeMenu')}
              >
                <X className="size-5" />
              </DialogPrimitive.Close>
            </div>
            <div className="flex-1 overflow-y-auto px-3 py-4">
              <NavList groups={groups} collapsed={false} onNavigate={() => setMobileOpen(false)} />
            </div>
            {sidebarFooter && <div className="border-t border-line p-3">{sidebarFooter}</div>}
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>

      <div
        className={cn(
          'flex min-h-dvh flex-col transition-[padding] duration-200',
          // `--sidebar-w` — `position: fixed` panellar (masalan, sozlamalardagi saqlash paneli) menyu ostida qolmasin.
          collapsed ? 'lg:pl-[72px] lg:[--sidebar-w:72px]' : 'lg:pl-64 lg:[--sidebar-w:16rem]',
        )}
      >
        {banner}
        <header className="sticky top-0 z-20 flex h-16 shrink-0 items-center gap-2 border-b border-line bg-bg/85 px-3 backdrop-blur-md sm:px-6">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="inline-flex size-11 items-center justify-center rounded-lg text-fg-muted hover:bg-bg-hover lg:hidden"
            aria-label={t('common.openMenu')}
          >
            <Menu className="size-5" />
          </button>
          <div className="lg:hidden">{brandCollapsed ?? brand}</div>
          <button
            type="button"
            onClick={() => setCmdOpen(true)}
            className="ml-auto flex h-10 items-center gap-2 rounded-lg border border-line bg-bg-raised px-3 text-sm text-fg-subtle hover:border-line-strong hover:text-fg-muted max-sm:size-11 max-sm:justify-center max-sm:px-0 sm:w-72 lg:ml-0"
          >
            {/* Nom ko'rinadigan matndan olinadi (WCAG 2.5.3 label-in-name); mobil — faqat ikonka, nom sr-only. */}
            <Search className="size-4 shrink-0" aria-hidden />
            <span className="sr-only sm:hidden">{t('common.commandHint')}</span>
            <span className="hidden flex-1 text-left sm:inline">{t('common.commandHint')}…</span>
            <span className="hidden gap-0.5 sm:flex" aria-hidden>
              <Kbd>⌘</Kbd>
              <Kbd>K</Kbd>
            </span>
          </button>
          <div className="flex items-center gap-1 sm:ml-auto">{topbarRight}</div>
        </header>
        <main
          id="main"
          tabIndex={-1}
          className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-6 outline-none sm:px-6 lg:px-8 lg:py-8"
        >
          {children}
        </main>
      </div>
      <CommandPalette
        open={cmdOpen}
        onOpenChange={setCmdOpen}
        items={[...navCommands, ...commands]}
      />
    </div>
  );
}
