import type { Metadata } from 'next';
import { entityMetadata } from '@/lib/metadata';
import { GenreView } from '@/components/views/genre-views';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  return entityMetadata('genre', (await params).id);
}

export default async function GenrePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <GenreView id={id} />;
}
