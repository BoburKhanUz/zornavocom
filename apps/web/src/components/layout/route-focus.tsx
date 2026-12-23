'use client';

import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';

/**
 * Sahifa almashganda fokusni asosiy kontentga o'tkazadi va ekran o'quvchiga yangi sahifa sarlavhasini e'lon qiladi
 * (SPA navigatsiyasida brauzer buni o'zi qilmaydi). Birinchi yuklanishda ishlamaydi.
 */
export function RouteFocus() {
  const t = useTranslations('a11y');
  const pathname = usePathname();
  const first = useRef(true);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const focusTimer = setTimeout(() => {
      const main = document.getElementById('main');
      // Dialog ochiq bo'lsa (masalan, to'liq pleyer) fokusni o'g'irlamaymiz
      if (!main || document.activeElement?.closest('[role="dialog"]')) return;
      main.focus({ preventScroll: true });
    }, 60);
    // Sarlavha ma'lumot yuklangach paydo bo'ladi — biroz kutamiz
    const announceTimer = setTimeout(() => {
      const h1 = document.querySelector('#main h1')?.textContent?.trim();
      setMessage(h1 ? t('pageChanged', { title: h1 }) : '');
    }, 700);
    return () => {
      clearTimeout(focusTimer);
      clearTimeout(announceTimer);
    };
  }, [pathname, t]);

  return (
    <div aria-live="polite" aria-atomic="true" className="sr-only" data-testid="route-announcer">
      {message}
    </div>
  );
}
