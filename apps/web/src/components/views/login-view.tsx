'use client';

import { MotionConfig } from 'motion/react';
import * as m from 'motion/react-m';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect } from 'react';
import { AuthForm } from '@/components/auth/auth-form';
import { Toaster } from '@/components/layout/toaster';
import { Logo } from '@/components/ui/logo';
import { guestAccessAllowed } from '@zornavo/shared';
import { usePublicSettings } from '@/lib/listener-config';
import { useAuth } from '@/stores/auth';
import { safeNextPath } from '@/lib/utils/safe-url';

const COVERS = [1, 2, 5, 3, 8, 10, 6, 11, 9];

export function LoginView({ mode, next }: { mode: 'login' | 'register'; next?: string }) {
  const t = useTranslations('auth');
  const router = useRouter();
  const status = useAuth((s) => s.status);
  const tl = useTranslations('legal');
  // "Faqat akkaunt bilan" rejimi: ilovaga qaytish yo'q (mehmonga yopiq) — faqat kirish va huquqiy hujjatlar.
  const loginOnly = !guestAccessAllowed(usePublicSettings(), 'web');
  // Faqat ichki yo'llarga qaytarish (open redirect'dan himoya: boshqaruv belgilari, `\`, boshqa origin).
  const target = safeNextPath(next);
  useEffect(() => {
    if (status === 'authenticated') router.replace(target);
  }, [status, router, target]);

  return (
    <MotionConfig reducedMotion="user">
      <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        {/* Brend paneli */}
        <div aria-hidden className="relative hidden overflow-hidden bg-surface lg:block">
          <div className="absolute inset-0 bg-[radial-gradient(80%_60%_at_20%_10%,rgb(250_204_21/0.28),transparent_60%),radial-gradient(60%_60%_at_90%_90%,rgb(245_158_11/0.22),transparent_60%)]" />
          <div className="absolute inset-0 grid -rotate-12 scale-125 grid-cols-3 gap-5 p-10 opacity-60">
            {COVERS.map((n, i) => (
              <m.div
                key={n}
                initial={{ opacity: 0, y: 30 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.05 * i, type: 'spring', stiffness: 120, damping: 20 }}
                className="aspect-square overflow-hidden rounded-2xl shadow-2xl"
                style={{ backgroundImage: `url(/covers/album-${n}.svg)`, backgroundSize: 'cover' }}
              />
            ))}
          </div>
          <div className="absolute inset-0 bg-gradient-to-t from-bg via-bg/40 to-transparent" />
          <div className="absolute bottom-12 left-12 right-12">
            <Logo />
            <p className="mt-5 max-w-md text-4xl font-black leading-tight tracking-tight">
              {t('slogan')}
            </p>
          </div>
        </div>

        {/* Shakl */}
        <main className="flex flex-col px-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-[calc(1.5rem+var(--safe-top))] sm:px-10">
          <div className="flex items-center justify-between">
            {loginOnly ? (
              <span />
            ) : (
              <Link
                href="/"
                className="inline-flex h-11 items-center gap-2 rounded-full pr-3 text-sm font-semibold text-fg-2 hover:text-fg"
              >
                <ArrowLeft className="size-5" aria-hidden />
                {t('backToApp')}
              </Link>
            )}
            <Link href="/" aria-label="ZoʻrNavo" className="lg:hidden">
              <Logo compact />
            </Link>
          </div>
          <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-10">
            <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">
              {mode === 'register' ? t('register') : t('title')}
            </h1>
            <p className="mt-2 text-fg-2">{t('subtitle')}</p>
            {loginOnly && (
              <p
                role="note"
                className="mt-4 rounded-xl border border-accent/30 bg-accent/10 px-4 py-3 text-sm text-fg"
                data-testid="login-required-notice"
              >
                {t('loginRequiredNotice')}
              </p>
            )}
            <div className="mt-8">
              <AuthForm initialMode={mode} onSuccess={() => router.replace(target)} />
            </div>
            {loginOnly && (
              <nav
                aria-label={tl('documents')}
                className="mt-8 flex flex-wrap justify-center gap-x-4 gap-y-2 text-xs text-fg-3"
              >
                <Link href="/terms" className="hover:text-fg">
                  {tl('terms')}
                </Link>
                <Link href="/privacy" className="hover:text-fg">
                  {tl('privacy')}
                </Link>
                <Link href="/cookies" className="hover:text-fg">
                  {tl('cookies')}
                </Link>
              </nav>
            )}
          </div>
        </main>
      </div>
      <Toaster />
    </MotionConfig>
  );
}
