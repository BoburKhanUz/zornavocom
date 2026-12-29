import type { Metadata } from 'next';
import { getLocale } from 'next-intl/server';
import { PaywallView } from '@/components/billing/paywall-view';
import { billingMessages } from '@/components/billing/i18n';
import { isLocale } from '@/i18n/config';
import { pageMetadata } from '@/lib/metadata';

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  const { title, subtitle } = billingMessages[isLocale(locale) ? locale : 'uz-Latn'].paywall;
  return pageMetadata('/premium', title, { description: subtitle }, { absoluteTitle: true });
}

export default function Page() {
  return <PaywallView />;
}
