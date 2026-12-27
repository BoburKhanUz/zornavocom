import { useQuery } from '@tanstack/react-query';
import type { ClientChartPeriod } from '@zornavo/shared';
import { useAuth } from '@/stores/auth';
import { listenerApi } from './listener';

const useAuthKey = () => useAuth((s) => s.user?.id ?? 'guest');

export const useChart = (period: ClientChartPeriod, enabled = true) => {
  const k = useAuthKey();
  return useQuery({
    queryKey: ['chart', period, k],
    queryFn: () => listenerApi.chart(period),
    enabled,
    staleTime: 5 * 60_000,
  });
};
export const useGenre = (id: string) => {
  const k = useAuthKey();
  return useQuery({
    queryKey: ['genre', id, k],
    queryFn: () => listenerApi.genre(id),
    enabled: Boolean(id),
  });
};
export const useFollowedArtists = () => {
  const authed = useAuth((s) => s.status === 'authed');
  return useQuery({
    queryKey: ['followedArtists', useAuthKey()],
    queryFn: listenerApi.followedArtists,
    enabled: authed,
  });
};
