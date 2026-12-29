import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { pageMetadata } from '@/lib/metadata';
import { Suspense } from 'react';
import { SearchView } from '@/components/views/search-view';

/** Ichki qidiruv natijalari indekslanmaydi, lekin ulardagi havolalar kuzatiladi. */
export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata('/search', (await getTranslations('search'))('title'), 'search', {
    index: false,
  });
}

export default function SearchPage() {
  return (
    <Suspense>
      <SearchView />
    </Suspense>
  );
}
