import { UsernameProfileView } from '@/components/social/views';

/** Ommaviy profil `@username` bo'yicha: `zornavo.com/u/<nom>` (eski nomlar joriy nomga yo'naltiriladi). */
export default async function UsernamePage({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  return <UsernameProfileView username={decodeURIComponent(username)} />;
}
