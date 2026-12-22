import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { ChartsView } from '@/components/views/charts-view';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('charts'))('title') };
}

export default function Page() {
  return <ChartsView />;
}
