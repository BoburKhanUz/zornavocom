'use client';

import type { Locale } from '@zornavo/shared';
import { Bell, Check, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useTransition } from 'react';
import { usePageChrome } from '@/components/layout/page-chrome';
import { useScrollAnchor } from '@/hooks/use-scroll-anchor';
import { LoginMethodsSection } from '@/components/settings/login-methods-section';
import { ShortcutList } from '@/components/player/shortcuts';
import { AudioSection } from '@/components/settings/audio-section';
import { Section, Switch } from '@/components/settings/controls';
import { AccountLinks } from '@/components/account/account-links';
import { ProfileSection } from '@/components/account/profile-section';
import { UsernameSection } from '@/components/account/username-section';
import { SecuritySection } from '@/components/settings/security-section';
import { PrivacySection } from '@/components/settings/privacy-section';
import { Button } from '@/components/ui/button';
import { LOCALE_COOKIE, LOCALE_LABELS, locales } from '@/i18n/config';
import { api } from '@/lib/api';
import { LANG_PARAM } from '@/lib/hreflang';
import { cn } from '@/lib/utils/cn';
import { writeCookie } from '@/lib/utils/cookies';
import { useAuth } from '@/stores/auth';
import { useSettings } from '@/stores/settings';
import { toast } from '@/stores/toast';
import { useUi } from '@/stores/ui';
import { TrialBanner } from '@/components/premium/premium-upsell-sheet';

export function SettingsView() {
  const t = useTranslations('settings');
  const th = useTranslations('header');
  const ti = useTranslations('inbox');
  const locale = useLocale() as Locale;
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { hideExplicit, setHideExplicit } = useSettings();
  const user = useAuth((s) => s.user);
  const setUser = useAuth((s) => s.setUser);
  const logout = useAuth((s) => s.logout);
  usePageChrome(t('title'));
  // Til almashganda sahifa server tomonda qayta render bo'ladi: bosilgan tugma ekranda o'z joyida qoladi
  // (scroll tepaga sakramaydi, yuqoridagi matnlar uzunligi o'zgarsa ham).
  const anchorScroll = useScrollAnchor([locale]);

  const changeLocale = (l: Locale, el?: Element) => {
    if (el) anchorScroll(el);
    writeCookie(LOCALE_COOKIE, l);
    document.documentElement.lang = l;
    if (user)
      void api
        .updateMe({ locale: l })
        .then(setUser)
        .catch(() => {});
    // `?lang=` (hreflang manzili) cookie'dan ustun — tanlov ishlashi uchun URL'dan olib tashlanadi.
    const url = new URL(window.location.href);
    if (url.searchParams.has(LANG_PARAM)) {
      url.searchParams.delete(LANG_PARAM);
      startTransition(() =>
        router.replace(`${url.pathname}${url.search}${url.hash}`, { scroll: false }),
      );
    } else startTransition(() => router.refresh());
  };

  const changeExplicit = (v: boolean) => {
    setHideExplicit(v);
    if (user)
      void api
        .updateMe({ hideExplicit: v })
        .then(setUser)
        .catch(() => toast({ message: t('saved'), tone: 'error' }));
    toast({ message: t('saved') });
  };

  return (
    <div className="mx-auto max-w-3xl px-4 pb-12 pt-2 md:px-6 lg:px-8">
      <h1 className="mb-6 text-3xl font-extrabold tracking-tight md:text-4xl">{t('title')}</h1>
      <div className="space-y-4">
        <TrialBanner />
        <ProfileSection />
        <UsernameSection />
        <Section title={t('language')}>
          <p className="-mt-2 mb-4 text-sm text-fg-2">{t('languageHint')}</p>
          <div
            role="radiogroup"
            aria-label={t('language')}
            aria-busy={pending}
            className="grid gap-2 sm:grid-cols-2"
          >
            {locales.map((l) => {
              const active = l === locale;
              return (
                <button
                  key={l}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  lang={l}
                  onClick={(e) => !active && changeLocale(l, e.currentTarget)}
                  className={cn(
                    'flex h-14 items-center justify-between rounded-xl border px-4 text-left transition-colors',
                    active
                      ? 'border-accent bg-accent/10'
                      : 'border-white/10 hover:border-white/25 hover:bg-white/[0.03]',
                  )}
                >
                  <span>
                    <span className="block font-semibold">{LOCALE_LABELS[l].native}</span>
                  </span>
                  <span
                    className={cn(
                      'flex size-6 items-center justify-center rounded-full',
                      active ? 'bg-accent text-on-accent' : 'border border-white/20',
                    )}
                  >
                    {active && <Check className="size-4" aria-hidden />}
                  </span>
                </button>
              );
            })}
          </div>
        </Section>

        <Section title={t('content')}>
          <Switch
            checked={hideExplicit}
            onChange={changeExplicit}
            label={t('explicit')}
            hint={t('explicitHint')}
          />
        </Section>

        <PrivacySection />

        <AudioSection />

        <Section title={t('shortcuts')}>
          <p className="-mt-2 mb-3 text-sm text-fg-2">{t('shortcutsHint')}</p>
          <ShortcutList />
        </Section>

        {user && (
          <Section title={ti('title')}>
            <Link
              href="/settings/notifications"
              data-testid="settings-notifications-link"
              className="-mx-2 flex items-center gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-white/[0.04]"
            >
              <Bell className="size-5 text-accent" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{ti('settings')}</span>
                <span className="block text-sm text-fg-2">{ti('prefs.hint')}</span>
              </span>
              <ChevronRight className="size-5 text-fg-3" aria-hidden />
            </Link>
          </Section>
        )}

        <LoginMethodsSection />

        <SecuritySection />

        <AccountLinks />

        <Section title={t('account')}>
          {user ? (
            <div className="flex flex-wrap items-center justify-between gap-4">
              <p className="text-sm text-fg-2">{t('signedInAs', { name: user.displayName })}</p>
              <Button
                variant="outline"
                onClick={async () => {
                  await logout();
                  toast({ message: t('loggedOut') });
                }}
              >
                {t('logout')}
              </Button>
            </div>
          ) : (
            <Button onClick={() => useUi.getState().openLogin('generic')}>{th('login')}</Button>
          )}
        </Section>
      </div>
    </div>
  );
}
