'use client';
import Link from 'next/link';
import { ShieldAlert } from 'lucide-react';
import { BrandLockup, Button, LocaleSwitcher } from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { getApi } from '@/lib/api';
import { useSessionQueries } from '@/components/session';

export default function AccessDeniedPage() {
  const { t } = useT();
  const { me } = useSessionQueries();
  const api = getApi();
  return (
    <div className="flex min-h-dvh flex-col px-5 py-6">
      <div className="flex items-center justify-between">
        <BrandLockup product="Studio" />
        <LocaleSwitcher />
      </div>
      <main className="mx-auto flex max-w-md flex-1 flex-col items-center justify-center text-center">
        <div className="mb-6 flex size-16 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-300">
          <ShieldAlert className="size-8" />
        </div>
        <h1 className="text-2xl font-bold text-fg text-balance">{t('denied.title')}</h1>
        <p className="mt-3 text-fg-muted">
          {t('denied.body', { name: me.data?.displayName ?? '' })}
        </p>
        <div className="mt-8 flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
          <Button asChild size="lg">
            <Link href="/onboarding">{t('denied.apply')}</Link>
          </Button>
          <Button
            size="lg"
            variant="secondary"
            onClick={async () => {
              await api.logout().catch(() => undefined);
              window.location.href = '/login';
            }}
          >
            {t('denied.signOut')}
          </Button>
        </div>
      </main>
    </div>
  );
}
