import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { LanguageSettings } from '@/components/views/settings-view';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('settings'))('nav.language'), robots: { index: false } };
}

export default function Page() {
  return <LanguageSettings />;
}
