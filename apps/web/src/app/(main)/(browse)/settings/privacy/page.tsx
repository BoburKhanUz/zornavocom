import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PrivacyView } from '@/components/account/privacy-view';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('account.privacy'))('title'), robots: { index: false } };
}

export default function Page() {
  return <PrivacyView />;
}
