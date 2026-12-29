import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { ListPage } from '@/components/seo/list-page';
import { pageMetadata } from '@/lib/metadata';
import { GenresView } from '@/components/views/genre-views';

export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata('/genres', (await getTranslations('genres'))('title'), 'genres');
}

export default function Page() {
  return (
    <ListPage kind="genres">
      <GenresView />
    </ListPage>
  );
}
