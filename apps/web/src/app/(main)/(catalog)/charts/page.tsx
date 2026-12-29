import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { ListPage } from '@/components/seo/list-page';
import { pageMetadata } from '@/lib/metadata';
import { ChartsView } from '@/components/views/charts-view';

export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata('/charts', (await getTranslations('charts'))('title'), 'charts');
}

export default function Page() {
  return (
    <ListPage kind="charts">
      <ChartsView />
    </ListPage>
  );
}
