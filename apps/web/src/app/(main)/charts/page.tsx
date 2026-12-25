import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { localeAlternates } from '@/lib/hreflang-server';
import { ChartsView } from '@/components/views/charts-view';

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: (await getTranslations('charts'))('title'),
    alternates: await localeAlternates('/charts'),
  };
}

export default function Page() {
  return <ChartsView />;
}
