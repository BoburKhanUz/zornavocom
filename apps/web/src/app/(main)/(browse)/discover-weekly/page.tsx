import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { DiscoverWeeklyView } from '@/components/social/views';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('social'))('discoverWeekly'), robots: { index: false } };
}

export default function DiscoverWeeklyPage() {
  return <DiscoverWeeklyView />;
}
