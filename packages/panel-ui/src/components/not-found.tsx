'use client';
import Link from 'next/link';
import { BrandLockup } from './brand';
import { Button } from './button';
import { LocaleSwitcher } from './locale-switcher';
import { useI18n } from '../i18n/provider';

/** Brendlangan 404 (admin va studio `app/not-found.tsx`): qora fon, oltin aksent, 4 tilda (`notFound.*`). */
export function NotFoundView({ product, homeHref = '/' }: { product: string; homeHref?: string }) {
  const { t } = useI18n();
  return (
    <div className="flex min-h-dvh flex-col px-5 py-6">
      <div className="flex items-center justify-between">
        <BrandLockup product={product} />
        <LocaleSwitcher />
      </div>
      <main className="mx-auto flex max-w-md flex-1 flex-col items-center justify-center text-center">
        <p className="text-8xl font-black tracking-tighter text-accent" aria-hidden="true">
          404
        </p>
        <h1 className="mt-4 text-2xl font-bold text-fg text-balance">{t('notFound.title')}</h1>
        <p className="mt-2 text-fg-muted text-balance">{t('notFound.body')}</p>
        <Button asChild size="lg" className="mt-8">
          <Link href={homeHref}>{t('notFound.home')}</Link>
        </Button>
      </main>
    </div>
  );
}
