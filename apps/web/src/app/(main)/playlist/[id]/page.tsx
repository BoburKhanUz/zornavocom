import type { Metadata } from 'next';
import { PlaylistView } from '@/components/views/playlist-view';
import { entityMetadata } from '@/lib/metadata';

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ collab?: string | string[] }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return entityMetadata('playlist', (await params).id);
}

export default async function PlaylistPage({ params, searchParams }: Props) {
  const { id } = await params;
  const { collab } = await searchParams;
  // Hamkorlik taklif tokeni (`?collab=`): faqat kutilgan format qabul qilinadi
  const token =
    typeof collab === 'string' && /^[A-Za-z0-9_-]{16,32}$/.test(collab) ? collab : undefined;
  return <PlaylistView id={id} collabToken={token} />;
}
