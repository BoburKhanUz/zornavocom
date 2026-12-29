import type { Metadata } from 'next';
import { EntityPage } from '@/components/seo/entity-page';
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
  return (
    <EntityPage kind="genre" id={id}>
      <GenreView id={id} />
    </EntityPage>
  );
}
