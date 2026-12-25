import type { Metadata } from 'next';
import { getLocale } from 'next-intl/server';
import { Suspense } from 'react';
import { PresaleReturnView } from '@/components/presale/presale-return-view';
import { presaleMessages } from '@/components/presale/i18n';
import { isLocale } from '@/i18n/config';

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  return {
    title: presaleMessages[isLocale(locale) ? locale : 'uz-Latn'].return.title,
    robots: { index: false },
  };
}

export default function Page() {
  return (
    <Suspense>
      <PresaleReturnView />
    </Suspense>
  );
}
