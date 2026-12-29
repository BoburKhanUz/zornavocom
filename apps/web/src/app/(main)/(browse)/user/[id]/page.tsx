import type { Metadata } from 'next';
import { UserProfileView } from '@/components/social/views';

// Foydalanuvchi profili — shaxsiy ma'lumot: havola orqali ochiladi, qidiruv tizimlari indekslamaydi.
export const metadata: Metadata = { robots: { index: false, follow: true } };

export default async function UserPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <UserProfileView id={id} />;
}
