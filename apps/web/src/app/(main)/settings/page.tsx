import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { SettingsIndexView } from '@/components/views/settings-view';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('settings'))('title') };
}

export default function Page() {
  return <SettingsIndexView />;
}
