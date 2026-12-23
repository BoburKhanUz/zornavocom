import type { Metadata } from 'next';
import { PlaylistView } from '@/components/views/playlist-view';

type Props = { params: Promise<{ token: string }> };

export const metadata: Metadata = { robots: { index: false, follow: false } };

/** Maxfiy havola orqali ochilgan pleylist (`/playlist/shared/:token`) — qidiruvga indekslanmaydi. */
export default async function SharedPlaylistPage({ params }: Props) {
  const { token } = await params;
  return <PlaylistView id={`shared:${token}`} shareToken={token} />;
}
