'use client';

import type { Locale } from '@zornavo/shared';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useTransition } from 'react';
import { ProfileSection } from '@/components/account/profile-section';
import { UsernameSection } from '@/components/account/username-section';
import { usePageChrome } from '@/components/layout/page-chrome';
import { ShortcutList } from '@/components/player/shortcuts';
import { TrialBanner } from '@/components/premium/premium-upsell-sheet';
import { AudioSection } from '@/components/settings/audio-section';
import { RadioRow, Section, Switch } from '@/components/settings/controls';
import { LoginMethodsSection } from '@/components/settings/login-methods-section';
import { SecuritySection } from '@/components/settings/security-section';
import { GuestCard, SettingsMenu, SettingsPage } from '@/components/settings/settings-shell';
import { useScrollAnchor } from '@/hooks/use-scroll-anchor';
import { LOCALE_COOKIE, LOCALE_LABELS, locales } from '@/i18n/config';
import { api } from '@/lib/api';
import { LANG_PARAM } from '@/lib/hreflang';
import { writeCookie } from '@/lib/utils/cookies';
import { useAuth } from '@/stores/auth';
import { useSettings } from '@/stores/settings';
import { toast } from '@/stores/toast';

/** `/settings`: telefonda — bo'limlar ro'yxati, kompyuterda — birinchi bo'lim (ro'yxat chapda turadi). */
export function SettingsIndexView() {
  const t = useTranslations('settings');
  const user = useAuth((s) => s.user);
  usePageChrome(t('title'));
  return (
    <>
      <div className="lg:hidden">
        <TrialBanner className="mb-4" />
        <SettingsMenu />
      </div>
      <div className="hidden lg:block">{user ? <ProfileSettings /> : <PlaybackSettings />}</div>
    </>
  );
}

export function ProfileSettings() {
  const t = useTranslations('settings');
  const status = useAuth((s) => s.status);
  return (
    <SettingsPage title={t('nav.profile')}>
      {status === 'anonymous' && <GuestCard />}
      <TrialBanner className="hidden lg:flex" />
      <ProfileSection />
      <UsernameSection />
    </SettingsPage>
  );
}

export function PlaybackSettings() {
  const t = useTranslations('settings');
  const { hideExplicit, setHideExplicit } = useSettings();
  const user = useAuth((s) => s.user);
  const setUser = useAuth((s) => s.setUser);
  const changeExplicit = (v: boolean) => {
    setHideExplicit(v);
    if (!user) return toast({ message: t('saved') });
    void api
      .updateMe({ hideExplicit: v })
      .then((u) => {
        setUser(u);
        toast({ message: t('saved') });
      })
      .catch(() => {
        setHideExplicit(!v);
        toast({ message: t('saveFailed'), tone: 'error' });
      });
  };
  return (
    <SettingsPage title={t('nav.playback')}>
      <AudioSection />
      <Section title={t('content')}>
        <Switch
          checked={hideExplicit}
          onChange={changeExplicit}
          label={t('explicit')}
          hint={t('explicitHint')}
        />
      </Section>
    </SettingsPage>
  );
}

export function LanguageSettings() {
  const t = useTranslations('settings');
  const locale = useLocale() as Locale;
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const user = useAuth((s) => s.user);
  const setUser = useAuth((s) => s.setUser);
  // Til almashganda sahifa server tomonda qayta render bo'ladi: bosilgan tugma ekranda o'z joyida qoladi
  // (scroll tepaga sakramaydi, yuqoridagi matnlar uzunligi o'zgarsa ham).
  const anchorScroll = useScrollAnchor([locale]);

  const changeLocale = (l: Locale, el: Element) => {
    anchorScroll(el);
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

  return (
    <SettingsPage title={t('nav.language')} hint={t('languageHint')}>
      <div role="radiogroup" aria-label={t('language')} aria-busy={pending}>
        <Section label={t('language')}>
          {locales.map((l) => (
            <RadioRow
              key={l}
              lang={l}
              active={l === locale}
              label={LOCALE_LABELS[l].native}
              onClick={(el) => l !== locale && changeLocale(l, el)}
            />
          ))}
        </Section>
      </div>
    </SettingsPage>
  );
}

export function SecuritySettings() {
  const t = useTranslations('settings');
  const status = useAuth((s) => s.status);
  return (
    <SettingsPage title={t('nav.security')}>
      {status === 'anonymous' && <GuestCard />}
      <LoginMethodsSection />
      <SecuritySection />
    </SettingsPage>
  );
}

export function ShortcutsSettings() {
  const t = useTranslations('settings');
  return (
    <SettingsPage title={t('shortcuts')} hint={t('shortcutsHint')}>
      <Section label={t('shortcuts')}>
        <ShortcutList />
      </Section>
    </SettingsPage>
  );
}
