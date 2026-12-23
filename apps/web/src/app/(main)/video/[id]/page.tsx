import { VideoView } from '@/components/views/video-view';

type Props = { params: Promise<{ id: string }> };

export default async function VideoPage({ params }: Props) {
  const { id } = await params;
  return <VideoView id={id} />;
}
