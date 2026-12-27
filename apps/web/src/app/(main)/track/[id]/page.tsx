import type { Metadata } from 'next';
import { TrackView } from '@/components/views/track-view';
import { entityMetadata } from '@/lib/metadata';

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return entityMetadata('track', (await params).id);
}

export default async function TrackPage({ params }: Props) {
  const { id } = await params;
  return <TrackView id={id} />;
}
