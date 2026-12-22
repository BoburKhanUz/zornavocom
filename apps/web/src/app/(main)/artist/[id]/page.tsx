import type { Metadata } from 'next';
import { ArtistView } from '@/components/views/artist-view';
import { entityMetadata } from '@/lib/metadata';

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return entityMetadata('artist', (await params).id);
}

export default async function ArtistPage({ params }: Props) {
  const { id } = await params;
  return <ArtistView id={id} />;
}
