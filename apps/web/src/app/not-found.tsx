import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { Logo } from '@/components/ui/logo';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('errors'))('notFoundTitle') };
}

export default async function NotFound() {
  const t = await getTranslations('errors');
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-6 text-center">
      <Logo />
      <p className="mt-10 text-8xl font-black tracking-tighter text-accent">404</p>
      <h1 className="mt-4 text-2xl font-bold">{t('notFoundTitle')}</h1>
      <p className="mt-2 text-fg-2">{t('notFoundText')}</p>
      <Link
        href="/"
        className="mt-8 inline-flex h-11 items-center rounded-full bg-white px-6 font-semibold text-bg hover:bg-white/90"
      >
        {t('goHome')}
      </Link>
    </main>
  );
}
