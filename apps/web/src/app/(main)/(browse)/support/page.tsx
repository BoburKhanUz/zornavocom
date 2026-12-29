import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { SupportListView } from '@/components/account/support-views';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('account.support'))('title'), robots: { index: false } };
}

export default function Page() {
  return <SupportListView />;
}
