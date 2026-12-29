import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { NotificationPreferencesView } from '@/components/notifications/notification-preferences-view';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('inbox'))('prefs.title'), robots: { index: false } };
}

export default function Page() {
  return <NotificationPreferencesView />;
}
