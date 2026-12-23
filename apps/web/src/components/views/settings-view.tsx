'use client';

import { AUDIO_QUALITIES, type AudioQuality, type Locale } from '@zornavo/shared';
import { Bell, Check, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useId, useTransition, type ReactNode } from 'react';
import { usePageChrome } from '@/components/layout/page-chrome';
import { AccountLinks } from '@/components/account/account-links';
import { ProfileSection } from '@/components/account/profile-section';
import { SecuritySection } from '@/components/settings/security-section';
import { Button } from '@/components/ui/button';
import { LOCALE_COOKIE, LOCALE_LABELS, locales } from '@/i18n/config';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils/cn';
import { writeCookie } from '@/lib/utils/cookies';
import { useAuth } from '@/stores/auth';
import { useSettings } from '@/stores/settings';
import { toast } from '@/stores/toast';
import { useUi } from '@/stores/ui';

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="rounded-2xl border border-white/[0.06] bg-surface p-5 md:p-6"
    >
      <h2 id={id} className="mb-4 text-lg font-bold">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Switch({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange(v: boolean): void;
  label: string;
  hint?: string;
}) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-6">
      <div>
        <label htmlFor={id} className="font-medium">
          {label}
        </label>
        {hint && (
          <p id={`${id}-hint`} className="mt-1 text-sm text-fg-2">
            {hint}
          </p>
        )}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-describedby={hint ? `${id}-hint` : undefined}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative h-7 w-12 shrink-0 rounded-full transition-colors',
          checked ? 'bg-accent' : 'bg-white/20',
        )}
      >
        <span
          className={cn(
            'absolute top-1 size-5 rounded-full bg-white shadow transition-transform duration-200',
            checked ? 'translate-x-6' : 'translate-x-1',
          )}
        />
      </button>
    </div>
  );
}

export function SettingsView() {
  const t = useTranslations('settings');
  const th = useTranslations('header');
  const ti = useTranslations('inbox');
  const locale = useLocale() as Locale;
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { hideExplicit, audioQuality, setHideExplicit, setAudioQuality } = useSettings();
  const user = useAuth((s) => s.user);
  const setUser = useAuth((s) => s.setUser);
  const logout = useAuth((s) => s.logout);
  usePageChrome(t('title'));

  const changeLocale = (l: Locale) => {
    writeCookie(LOCALE_COOKIE, l);
    document.documentElement.lang = l;
    if (user)
      void api
        .updateMe({ locale: l })
        .then(setUser)
        .catch(() => {});
    startTransition(() => router.refresh());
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

  const shortcuts: Array<[string, string]> = [
    [t('sc.playPause'), 'Space'],
    [t('sc.seek'), '← →'],
    [t('sc.track'), 'Shift + ← →'],
    [t('sc.volume'), 'Shift + ↑ ↓'],
    [t('sc.mute'), 'M'],
    [t('sc.search'), 'Ctrl / ⌘ + K'],
  ];

  return (
    <div className="mx-auto max-w-3xl px-4 pb-12 pt-2 md:px-6 lg:px-8">
      <h1 className="mb-6 text-3xl font-extrabold tracking-tight md:text-4xl">{t('title')}</h1>
      <div className="space-y-4">
        <ProfileSection />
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
                  onClick={() => !active && changeLocale(l)}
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

        <Section title={t('audio')}>
          <p className="-mt-2 mb-4 text-sm text-fg-2">{t('qualityHint')}</p>
          <div role="radiogroup" aria-label={t('quality')} className="space-y-2">
            {AUDIO_QUALITIES.map((q: AudioQuality) => {
              const locked = q === 'high' || q === 'lossless';
              const active = q === audioQuality;
              return (
                <button
                  key={q}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  aria-disabled={locked}
                  onClick={() => !locked && setAudioQuality(q)}
                  className={cn(
                    'flex min-h-14 w-full items-center gap-4 rounded-xl border px-4 py-2 text-left transition-colors',
                    active ? 'border-accent bg-accent/10' : 'border-white/10',
                    locked ? 'cursor-not-allowed opacity-60' : 'hover:border-white/25',
                  )}
                >
                  <span
                    className={cn(
                      'flex size-5 shrink-0 items-center justify-center rounded-full border-2',
                      active ? 'border-accent' : 'border-white/30',
                    )}
                  >
                    {active && <span className="size-2.5 rounded-full bg-accent" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{t(`q.${q}`)}</span>
                    <span className="block text-sm text-fg-2">{t(`qDesc.${q}`)}</span>
                  </span>
                  {locked && (
                    <span className="rounded-full bg-gradient-to-r from-accent to-accent-deep px-2.5 py-0.5 text-[11px] font-bold text-on-accent">
                      {q === 'lossless' ? t('soon') : t('premium')}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </Section>

        <Section title={t('shortcuts')}>
          <dl className="divide-y divide-white/[0.06]">
            {shortcuts.map(([label, keys]) => (
              <div key={label} className="flex items-center justify-between gap-4 py-2.5 text-sm">
                <dt className="text-fg-2">{label}</dt>
                <dd>
                  <kbd className="rounded-md border border-white/10 bg-white/[0.05] px-2 py-1 font-sans text-xs font-semibold">
                    {keys}
                  </kbd>
                </dd>
              </div>
            ))}
          </dl>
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
