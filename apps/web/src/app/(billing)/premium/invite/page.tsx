import type { Metadata } from 'next';
import { getLocale } from 'next-intl/server';
import { Suspense } from 'react';
import { InviteView } from '@/components/billing/invite-view';
import { billingMessages } from '@/components/billing/i18n';
import { isLocale } from '@/i18n/config';

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  return {
    title: billingMessages[isLocale(locale) ? locale : 'uz-Latn'].invite.title,
    robots: { index: false },
  };
}

export default function Page() {
  return (
    <Suspense>
      <InviteView />
    </Suspense>
  );
}
