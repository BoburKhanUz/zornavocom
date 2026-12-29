import type { Metadata } from 'next';
import { EntityPage } from '@/components/seo/entity-page';
import { entityMetadata } from '@/lib/metadata';
import { MoodView } from '@/components/social/views';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  return entityMetadata('mood', (await params).id);
}

export default async function MoodPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <EntityPage kind="mood" id={id}>
      <MoodView id={id} />
    </EntityPage>
  );
}
