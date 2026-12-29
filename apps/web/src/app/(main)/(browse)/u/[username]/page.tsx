import type { Metadata } from 'next';
import { UsernameProfileView } from '@/components/social/views';

// Foydalanuvchi profili — shaxsiy ma'lumot: havola orqali ochiladi, qidiruv tizimlari indekslamaydi.
export const metadata: Metadata = { robots: { index: false, follow: true } };

/** Ommaviy profil `@username` bo'yicha: `zornavo.com/u/<nom>` (eski nomlar joriy nomga yo'naltiriladi). */
export default async function UsernamePage({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  return <UsernameProfileView username={decodeURIComponent(username)} />;
}
