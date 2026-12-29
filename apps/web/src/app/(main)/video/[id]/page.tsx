import type { Metadata } from 'next';
import { EntityPage } from '@/components/seo/entity-page';
import { entityMetadata } from '@/lib/metadata';
import { VideoView } from '@/components/views/video-view';

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  return entityMetadata('video', (await params).id);
}

export default async function VideoPage({ params }: Props) {
  const { id } = await params;
  return (
    <EntityPage kind="video" id={id}>
      <VideoView id={id} />
    </EntityPage>
  );
}
