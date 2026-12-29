import type { Metadata } from 'next';
import { EntityPage } from '@/components/seo/entity-page';
import { ArtistView } from '@/components/views/artist-view';
import { entityMetadata } from '@/lib/metadata';

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return entityMetadata('artist', (await params).id);
}

export default async function ArtistPage({ params }: Props) {
  const { id } = await params;
  return (
    <EntityPage kind="artist" id={id}>
      <ArtistView id={id} />
    </EntityPage>
  );
}
