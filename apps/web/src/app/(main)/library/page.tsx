import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { LibraryView } from '@/components/views/library-views';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('library'))('title') };
}

export default function Page() {
  return <LibraryView />;
}
