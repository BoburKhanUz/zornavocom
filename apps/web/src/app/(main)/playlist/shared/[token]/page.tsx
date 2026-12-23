import type { Metadata } from 'next';
import { PlaylistView } from '@/components/views/playlist-view';

// Havola orqali ulashilgan (yopiq) pleylist: qidiruv tizimlari indekslamaydi.
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function SharedPlaylistPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <PlaylistView id={`shared-${token}`} shareToken={token} />;
}
