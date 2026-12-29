import type { Metadata } from 'next';
import { EntityPage } from '@/components/seo/entity-page';
import { AlbumView } from '@/components/views/album-view';
import { entityMetadata } from '@/lib/metadata';

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return entityMetadata('album', (await params).id);
}

export default async function AlbumPage({ params }: Props) {
  const { id } = await params;
  return (
    <EntityPage kind="album" id={id}>
      <AlbumView id={id} />
    </EntityPage>
  );
}
