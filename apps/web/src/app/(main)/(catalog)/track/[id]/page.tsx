import type { Metadata } from 'next';
import { EntityPage } from '@/components/seo/entity-page';
import { TrackView } from '@/components/views/track-view';
import { entityMetadata } from '@/lib/metadata';

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return entityMetadata('track', (await params).id);
}

export default async function TrackPage({ params }: Props) {
  const { id } = await params;
  return (
    <EntityPage kind="track" id={id}>
      <TrackView id={id} />
    </EntityPage>
  );
}
