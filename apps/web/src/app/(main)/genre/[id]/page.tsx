import { GenreView } from '@/components/views/genre-views';

export default async function GenrePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <GenreView id={id} />;
}
