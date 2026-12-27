import type { Metadata } from 'next';
import { PlaylistView } from '@/components/views/playlist-view';
import { entityMetadata } from '@/lib/metadata';

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return entityMetadata('playlist', (await params).id);
}

export default async function PlaylistPage({ params }: Props) {
  const { id } = await params;
  return <PlaylistView id={id} />;
}
