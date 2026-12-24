import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { SearchView } from '@/components/views/search-view';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('search'))('title'), alternates: { canonical: '/search' } };
}

export default function SearchPage() {
  return (
    <Suspense>
      <SearchView />
    </Suspense>
  );
}
