import type { Metadata } from 'next';
import { getLocale } from 'next-intl/server';
import { PaywallView } from '@/components/billing/paywall-view';
import { billingMessages } from '@/components/billing/i18n';
import { isLocale } from '@/i18n/config';
import { localeAlternates } from '@/lib/hreflang-server';

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  return {
    title: billingMessages[isLocale(locale) ? locale : 'uz-Latn'].paywall.title,
    alternates: await localeAlternates('/premium'),
  };
}

export default function Page() {
  return <PaywallView />;
}
