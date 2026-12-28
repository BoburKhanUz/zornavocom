'use client';

import { isAppStoreUrl, type AppStorePlatform } from '@zornavo/shared';
import { X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { buttonClass } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import {
  PROMO_PLAYS_KEY,
  PROMO_SNOOZE_KEY,
  promoView,
  readNumber,
  storeUrlFor,
  writeNumber,
  type PromoView,
} from '@/lib/app-promo';
import { usePublicSettings } from '@/lib/listener-config';
import { detectMobileOs } from '@/lib/media/media';
import { externalLinkProps } from '@/lib/utils/safe-url';
import { getPlayerStore } from '@/stores/player-instance';

const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

/** Ilova belgisi: brend belgisi, atrofi bezaksiz. */
const AppIcon = ({ className }: { className: string }) => (
  // eslint-disable-next-line @next/next/no-img-element
  <img src="/icons/icon-192.png" alt="" className={className} />
);

/**
 * Telefonda "Ilovani yuklab oling" (`settings.app_promo`): tepadagi oltin chiziq yoki to'liq oyna — hech qachon birga
 * emas. Qaror sahifa almashganda qabul qilinadi, shuning uchun tinglash paytida sahifa siljimaydi va oyna chiqmaydi.
 */
export function AppPromo() {
  const t = useTranslations('appPromo');
  const promo = usePublicSettings().app_promo;
  const pathname = usePathname() ?? '/';
  const [os, setOs] = useState<AppStorePlatform | null>(null);
  const [view, setView] = useState<PromoView>('none');
  const closed = useRef(false);

  // Tinglangan qo'shiqlar soni (faqat shu brauzerda; serverga yuborilmaydi).
  useEffect(() => {
    let last: string | null = null;
    return getPlayerStore().subscribe((s) => {
      const id = s.isPlaying ? (s.queue[s.index]?.track.id ?? null) : null;
      if (!id || id === last) return;
      last = id;
      writeNumber(PROMO_PLAYS_KEY, Math.min(readNumber(PROMO_PLAYS_KEY) + 1, 1000));
    });
  }, []);

  useEffect(() => {
    const detected = detectMobileOs(navigator.userAgent, navigator.maxTouchPoints);
    const mobile = detected === 'ios' || detected === 'android' ? detected : null;
    setOs(mobile);
    const next = closed.current
      ? 'none'
      : promoView({
          promo,
          os: mobile,
          standalone: isStandalone(),
          snoozedUntil: readNumber(PROMO_SNOOZE_KEY),
          now: Date.now(),
          plays: readNumber(PROMO_PLAYS_KEY),
          playing: getPlayerStore().getState().isPlaying,
          pathname,
        });
    if (next !== 'sheet') {
      setView(next);
      return;
    }
    // Sahifa ochilib ulgursin; shu orada musiqa boshlansa yoki boshqa oyna ochilsa — bu safar chiqmaydi.
    setView('none');
    const timer = setTimeout(() => {
      if (!getPlayerStore().getState().isPlaying && !document.querySelector('[aria-modal="true"]'))
        setView('sheet');
    }, 1500);
    return () => clearTimeout(timer);
  }, [promo, pathname]);

  const close = useCallback(() => {
    closed.current = true;
    writeNumber(PROMO_SNOOZE_KEY, Date.now() + promo.snoozeDays * 86_400_000);
    setView('none');
  }, [promo.snoozeDays]);

  const url = storeUrlFor(promo, os);
  if (!url) return null;
  return (
    <>
      {view === 'strip' && (
        <aside
          aria-label={t('region')}
          data-testid="app-promo-strip"
          className="flex items-center gap-2.5 bg-accent py-1.5 pl-3 pr-1 text-on-accent print:hidden"
        >
          <AppIcon className="size-9 shrink-0 rounded-[9px]" />
          <p className="min-w-0 flex-1 text-sm font-bold leading-tight">
            {t('stripTitle')}
            <span className="block text-xs font-medium">
              {t(os === 'ios' ? 'inAppStore' : 'inPlay')}
            </span>
          </p>
          <a
            href={url}
            {...externalLinkProps}
            onClick={close}
            className="inline-flex min-h-11 shrink-0 items-center rounded-full bg-bg px-4 text-sm font-bold text-accent"
          >
            {t('open')}
          </a>
          <button
            type="button"
            onClick={close}
            aria-label={t('close')}
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-full"
          >
            <X className="size-5" aria-hidden />
          </button>
        </aside>
      )}
      <Modal
        open={view === 'sheet'}
        onClose={close}
        title={t('sheetTitle')}
        description={t('sheetText')}
        hideTitle
      >
        <div data-testid="app-promo-sheet" className="flex flex-col items-center text-center">
          <AppIcon className="mt-2 size-[76px] rounded-[19px] border border-white/10" />
          <p aria-hidden className="mt-4 text-2xl font-extrabold leading-tight">
            {t('sheetTitle')}
          </p>
          <p aria-hidden className="mt-2 text-[15px] text-fg-2">
            {t('sheetText')}
          </p>
          <a
            href={url}
            {...externalLinkProps}
            onClick={close}
            data-autofocus
            className={buttonClass({ size: 'lg', className: 'mt-6 w-full' })}
          >
            {t(os === 'ios' ? 'getAppStore' : 'getPlay')}
          </a>
          <button
            type="button"
            onClick={close}
            className={buttonClass({ variant: 'ghost', className: 'mt-1 w-full' })}
          >
            {t('stay')}
          </button>
        </div>
      </Modal>
    </>
  );
}

/** Futerdagi do'kon havolalari (kompyuterda ham); havola kiritilmagan bo'lsa ko'rinmaydi. */
export function AppStoreLinks() {
  const t = useTranslations('appPromo');
  const promo = usePublicSettings().app_promo;
  const links = [
    { url: promo.androidUrl, os: 'android', label: 'Google Play' },
    { url: promo.iosUrl, os: 'ios', label: 'App Store' },
  ] as const;
  const shown = links.filter((l) => l.url && isAppStoreUrl(l.os, l.url));
  if (!shown.length) return null;
  return (
    <p className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1">
      <span>{t('footer')}:</span>
      {shown.map((l) => (
        <a
          key={l.os}
          href={l.url}
          {...externalLinkProps}
          className="inline-flex min-h-11 items-center font-medium text-fg-2 transition-colors hover:text-fg hover:underline"
        >
          {l.label}
        </a>
      ))}
    </p>
  );
}
