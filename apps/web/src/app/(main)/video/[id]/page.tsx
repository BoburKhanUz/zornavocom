import type { Metadata } from 'next';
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
  return <VideoView id={id} />;
}
