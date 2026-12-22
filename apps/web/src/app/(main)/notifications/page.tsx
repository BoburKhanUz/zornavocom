import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { NotificationsView } from '@/components/notifications/notifications-view';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('inbox'))('title'), robots: { index: false } };
}

export default function Page() {
  return <NotificationsView />;
}
