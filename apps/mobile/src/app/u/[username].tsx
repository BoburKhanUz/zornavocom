import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { usernameKeys, usernamesApi } from '@/account/usernames';
import { DetailError, DetailSkeleton } from '@/components/DetailSkeleton';
import { sk } from '@/social/hooks';
import { useAuth } from '@/stores/auth';
import { UserProfileView } from '@/social/UserProfile';

/**
 * `/u/<username>` (deep link / universal link `zornavo.com/u/<nom>`): nom bo'yicha profil (W35).
 * Eski nom (yo'naltirish oynasi ichida) — joriy nomga almashtiriladi; profil keshga yoziladi.
 */
export default function UsernameScreen() {
  const { username } = useLocalSearchParams<{ username: string }>();
  const qc = useQueryClient();
  const uid = useAuth((s) => s.user?.id ?? 'guest');
  const q = useQuery({
    queryKey: usernameKeys.profile(username),
    queryFn: () => usernamesApi.profile(username),
    retry: false,
  });
  const data = q.data;
  useEffect(() => {
    if (!data) return;
    const { redirected, ...profile } = data;
    qc.setQueryData(sk.user(data.id, uid), profile);
    if (redirected && data.username) router.setParams({ username: data.username });
  }, [data, qc, uid]);
  if (q.isPending) return <DetailSkeleton />;
  if (q.isError) return <DetailError error={q.error} onRetry={() => void q.refetch()} />;
  return <UserProfileView id={q.data.id} />;
}
