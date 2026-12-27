import { UserProfileView } from '@/components/social/views';

export default async function UserPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <UserProfileView id={id} />;
}
