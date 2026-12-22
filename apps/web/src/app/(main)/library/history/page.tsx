import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { HistoryView } from '@/components/views/library-views';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('library'))('history') };
}

export default function Page() {
  return <HistoryView />;
}
