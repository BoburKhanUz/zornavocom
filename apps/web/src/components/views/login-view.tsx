'use client';

import { MotionConfig, motion } from 'motion/react';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect } from 'react';
import { AuthForm } from '@/components/auth/auth-form';
import { Toaster } from '@/components/layout/toaster';
import { Logo } from '@/components/ui/logo';
import { useAuth } from '@/stores/auth';

const COVERS = [1, 2, 5, 3, 8, 10, 6, 11, 9];

/** Faqat ichki yo'llarga qaytarish (open redirect'dan himoya). */
const safeNext = (next?: string) =>
  next && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\') ? next : '/';

export function LoginView({ mode, next }: { mode: 'login' | 'register'; next?: string }) {
  const t = useTranslations('auth');
  const router = useRouter();
  const status = useAuth((s) => s.status);
  const target = safeNext(next);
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
              <motion.div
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
              Zoʻr navolar shu yerda.
            </p>
          </div>
        </div>

        {/* Shakl */}
        <main className="flex flex-col px-5 py-6 sm:px-10">
          <div className="flex items-center justify-between">
            <Link
              href="/"
              className="inline-flex h-11 items-center gap-2 rounded-full pr-3 text-sm font-semibold text-fg-2 hover:text-fg"
            >
              <ArrowLeft className="size-5" aria-hidden />
              {t('backToApp')}
            </Link>
            <Link href="/" aria-label="Zornavo" className="lg:hidden">
              <Logo compact />
            </Link>
          </div>
          <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-10">
            <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">
              {mode === 'register' ? t('register') : t('title')}
            </h1>
            <p className="mt-2 text-fg-2">{t('subtitle')}</p>
            <div className="mt-8">
              <AuthForm initialMode={mode} onSuccess={() => router.replace(target)} />
            </div>
          </div>
        </main>
      </div>
      <Toaster />
    </MotionConfig>
  );
}
