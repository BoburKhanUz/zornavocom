'use client';

import { ChevronLeft, LogOut, Search, Settings, User } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { NotificationBell } from '@/components/notifications/notification-bell';
import { buttonClass } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { brand } from '@zornavo/brand';
import { usernamePath } from '@zornavo/shared';
import { LogoMark, Wordmark } from '@/components/ui/logo';
import { cn } from '@/lib/utils/cn';
import { useAuth } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { useUi } from '@/stores/ui';

function useScrollY() {
  const [y, setY] = useState(0);
  useEffect(() => {
    let raf = 0;
    const on = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setY(window.scrollY));
    };
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => {
      window.removeEventListener('scroll', on);
      cancelAnimationFrame(raf);
    };
  }, []);
  return y;
}

function AccountMenu() {
  const t = useTranslations('header');
  const ts = useTranslations('settings');
  const user = useAuth((s) => s.user)!;
  const logout = useAuth((s) => s.logout);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const router = useRouter();

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (
        e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)
      )
        setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  // Faqat harf bilan boshlanadigan ism uchun bosh harf; telefon raqam kabi ismlarda ikonka
  const initials = user.displayName
    .replace(/[^\p{L}]/gu, '')
    .slice(0, 1)
    .toUpperCase();
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t('account')}
        onClick={() => setOpen((v) => !v)}
        className="flex size-11 items-center justify-center rounded-full bg-black/40 p-1 transition hover:scale-105 hover:bg-black/60"
      >
        <span className="flex size-8 items-center justify-center rounded-full bg-gradient-to-br from-accent to-accent-deep text-sm font-bold text-on-accent">
          {initials || <User className="size-4" aria-hidden />}
        </span>
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 top-12 z-50 w-60 rounded-xl border border-white/10 bg-elevated p-1.5 shadow-pop"
        >
          <div className="truncate px-3 pb-2 pt-1.5 text-sm">
            <div className="truncate font-semibold">{user.displayName}</div>
            <div className="truncate text-xs text-fg-3">{user.phone ?? user.email}</div>
          </div>
          <div className="my-1 h-px bg-white/8" />
          <Link
            role="menuitem"
            href={user.username ? usernamePath(user.username) : `/user/${user.id}`}
            data-testid="menu-profile"
            onClick={() => setOpen(false)}
            className="flex h-10 items-center gap-3 rounded-lg px-3 text-sm hover:bg-white/8"
          >
            <User className="size-4 text-fg-2" aria-hidden /> {t('profile')}
          </Link>
          <Link
            role="menuitem"
            href="/settings"
            onClick={() => setOpen(false)}
            className="flex h-10 items-center gap-3 rounded-lg px-3 text-sm hover:bg-white/8"
          >
            <Settings className="size-4 text-fg-2" aria-hidden /> {ts('title')}
          </Link>
          <button
            role="menuitem"
            type="button"
            onClick={async () => {
              setOpen(false);
              await logout();
              toast({ message: ts('loggedOut') });
              router.refresh();
            }}
            className="flex h-10 w-full items-center gap-3 rounded-lg px-3 text-sm hover:bg-white/8"
          >
            <LogOut className="size-4 text-fg-2" aria-hidden /> {t('logout')}
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Yopishqoq sarlavha: tepada shaffof, aylantirilganda fon (sahifa rangi bilan) va sahifa nomi paydo bo'ladi.
 */
export function Header() {
  const t = useTranslations('header');
  const router = useRouter();
  const pathname = usePathname();
  const status = useAuth((s) => s.status);
  const chrome = useUi((s) => s.chrome);
  const setPalette = useUi((s) => s.setPalette);
  const openLogin = useUi((s) => s.openLogin);
  const y = useScrollY();
  const solid = y > 12;
  const showTitle = Boolean(chrome.title) && y > 260;
  const isHome = pathname === '/';
  const isSearch = pathname === '/search';
  const [isMac, setIsMac] = useState(false);
  useEffect(() => setIsMac(/Mac|iPhone|iPad/.test(navigator.platform)), []);

  return (
    <header
      className={cn(
        'print:hidden sticky top-0 z-20 flex h-[var(--header-h)] items-center gap-2 px-3 pt-[var(--safe-top)] transition-[background-color,box-shadow,backdrop-filter] duration-300 sm:px-4 md:px-6 lg:px-8',
        solid ? 'shadow-[0_1px_0_rgb(255_255_255/0.05)] backdrop-blur-xl' : 'bg-transparent',
      )}
      style={
        solid
          ? {
              backgroundColor: chrome.color
                ? `color-mix(in srgb, ${chrome.color} 55%, rgb(9 9 11 / 0.92))`
                : 'rgb(9 9 11 / 0.85)',
            }
          : undefined
      }
    >
      {/* Mobil: logotip (belgi + yozuv; 360px dan tor ekranda faqat belgi) yoki orqaga */}
      <div className="flex items-center md:hidden">
        {isHome ? (
          <Link
            href="/"
            aria-label={brand.name}
            className="flex items-center gap-2 rounded-lg"
            data-testid="header-logo"
          >
            <LogoMark className="size-8" />
            <Wordmark height={14} decorative className="max-[359px]:hidden" />
          </Link>
        ) : (
          <IconButton
            tooltip="bottom"
            label={t('back')}
            onClick={() => router.back()}
            className="-ml-1 bg-black/30"
          >
            <ChevronLeft className="size-6" aria-hidden />
          </IconButton>
        )}
      </div>
      <IconButton
        tooltip="bottom"
        label={t('back')}
        onClick={() => router.back()}
        size="sm"
        className={cn('hidden bg-black/30', !isHome && 'md:inline-flex')}
      >
        <ChevronLeft className="size-5" aria-hidden />
      </IconButton>

      {/* Sahifa nomi (aylantirilganda) */}
      <div
        className={cn(
          'min-w-0 flex-1 truncate text-lg font-bold transition-all duration-300 md:flex-none md:max-w-[30%]',
          showTitle ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-1 opacity-0',
        )}
        aria-hidden={!showTitle}
      >
        {chrome.title}
      </div>

      {/* Qidiruv (Ctrl/⌘+K) */}
      {/* Qidiruv sahifasida o'z maydoni bor — takrorlanmasin (joy saqlanadi) */}
      <div className={cn('hidden flex-1 justify-center md:flex', isSearch && 'invisible')}>
        <button
          type="button"
          onClick={() => setPalette(true)}
          // Nom — ko'rinadigan matndan (WCAG 2.5.3 "label in name"); tezkor tugma aria-keyshortcuts orqali.
          aria-keyshortcuts={isMac ? 'Meta+K' : 'Control+K'}
          className="group flex h-11 w-full max-w-md items-center gap-3 rounded-full border border-white/[0.08] bg-black/35 px-4 text-left text-[15px] text-fg-2 backdrop-blur-md transition hover:border-white/15 hover:bg-black/45"
        >
          <Search className="size-5 text-fg-2 group-hover:text-fg" aria-hidden />
          <span className="flex-1 truncate">{t('searchPlaceholder')}</span>
          <kbd className="hidden rounded-md border border-white/10 bg-black/30 px-1.5 py-0.5 font-sans text-[11px] font-semibold text-fg-3 lg:inline">
            {isMac ? '⌘ K' : 'Ctrl K'}
          </kbd>
        </button>
      </div>

      <div className="ml-auto flex items-center gap-1.5 md:ml-0">
        <IconButton
          tooltip="bottom"
          label={t('searchShortcut', { shortcut: 'Ctrl+K' })}
          onClick={() => setPalette(true)}
          className={cn('md:hidden', isSearch && 'hidden')}
        >
          <Search className="size-[22px]" aria-hidden />
        </IconButton>
        {status === 'authenticated' ? (
          <>
            <NotificationBell />
            <AccountMenu />
          </>
        ) : status === 'anonymous' ? (
          <>
            <Link
              href="/login?mode=register"
              className={buttonClass({
                variant: 'ghost',
                size: 'sm',
                className: 'hidden sm:inline-flex',
              })}
            >
              {t('register')}
            </Link>
            <button
              type="button"
              onClick={() => openLogin('generic')}
              className={buttonClass({ variant: 'secondary', size: 'sm', className: 'h-10 px-5' })}
            >
              {t('login')}
            </button>
          </>
        ) : (
          <span className="skeleton size-10 rounded-full" aria-hidden />
        )}
      </div>
    </header>
  );
}
