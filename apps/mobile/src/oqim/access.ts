import { useQuery } from '@tanstack/react-query';
import { api } from '@/api';
import { useAuth } from '@/stores/auth';

/** Oqim huquqlari (`GET /player/entitlements` → `oqimCanPlay`/`oqimCanTune`). Mehmon — boshlashda kirish ekrani. */
export function useOqimAccess() {
  const authed = useAuth((s) => s.status === 'authed');
  const ent = useQuery({
    queryKey: ['entitlements'],
    queryFn: api.player.entitlements,
    enabled: authed,
    staleTime: 5 * 60_000,
  });
  if (!authed) return { authed, loading: false, canPlay: true, canTune: true };
  return {
    authed,
    loading: ent.isPending,
    canPlay: ent.data?.oqimCanPlay ?? false,
    canTune: ent.data?.oqimCanTune ?? false,
  };
}
