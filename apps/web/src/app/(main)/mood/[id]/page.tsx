import { MoodView } from '@/components/social/views';

export default async function MoodPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <MoodView id={id} />;
}
