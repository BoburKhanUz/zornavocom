'use client';

import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils/cn';
import { usePlayer } from '@/stores/player-instance';

const KEY = 'zv-cookie-notice-v1';

/**
 * Cookie haqida xabar (faqat zarur cookie'lar ishlatiladi — rozilik emas, ma'lumot) va Cookie siyosatiga havola.
 * Yopilgani localStorage'da saqlanadi.
 */
export function CookieNotice() {
  const t = useTranslations('legal');
  const [open, setOpen] = useState(false);
  // Mobil mini pleyer (navigatsiya ustida) ochiq bo'lsa xabar uning ustida turadi — pleyerni yopmasin.
  const hasTrack = usePlayer((s) => s.index >= 0);
  useEffect(() => {
    try {
      setOpen(localStorage.getItem(KEY) !== '1');
    } catch {
      setOpen(false);
    }
  }, []);
  if (!open) return null;
  const close = () => {
    try {
      localStorage.setItem(KEY, '1');
    } catch {
      /* saqlab bo'lmasa ham yopiladi */
    }
    setOpen(false);
  };
  return (
    <div
      role="region"
      aria-label={t('cookies')}
      className={cn(
        'fixed inset-x-3 z-50 mx-auto flex max-w-xl flex-wrap items-center gap-3 rounded-2xl border border-line bg-elevated/95 p-4 text-sm text-fg-2 shadow-2xl backdrop-blur md:bottom-[calc(var(--player-h)+16px)] print:hidden',
        hasTrack
          ? 'bottom-[calc(var(--mobile-nav-h)+var(--mini-player-h)+env(safe-area-inset-bottom)+16px)]'
          : 'bottom-[calc(var(--mobile-nav-h)+env(safe-area-inset-bottom)+12px)]',
      )}
    >
      <p className="min-w-0 flex-1">
        {t('cookieNotice')}{' '}
        <Link
          href="/cookies"
          className="font-medium text-accent underline underline-offset-2 hover:text-accent-hover"
        >
          {t('cookieNoticeMore')}
        </Link>
      </p>
      <button
        type="button"
        onClick={close}
        className="rounded-full bg-accent px-4 py-2 font-semibold text-on-accent transition-colors hover:bg-accent-hover"
      >
        {t('cookieNoticeOk')}
      </button>
    </div>
  );
}
