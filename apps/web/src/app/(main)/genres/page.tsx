import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { localeAlternates } from '@/lib/hreflang-server';
import { GenresView } from '@/components/views/genre-views';

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: (await getTranslations('genres'))('title'),
    alternates: await localeAlternates('/genres'),
  };
}

export default function Page() {
  return <GenresView />;
}
