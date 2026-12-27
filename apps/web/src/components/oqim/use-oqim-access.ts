'use client';

import { useQuery } from '@tanstack/react-query';
import { useIsAuthed } from '@/hooks/use-library';
import { api } from '@/lib/api';
import { qk } from '@/lib/query-keys';

/** Oqim huquqlari (`GET /player/entitlements` → `oqimCanPlay`, `oqimCanTune`). Mehmon — boshlashda kirish oynasi. */
export function useOqimAccess(): {
  authed: boolean;
  loading: boolean;
  canPlay: boolean;
  canTune: boolean;
} {
  const authed = useIsAuthed();
  const { data, isLoading } = useQuery({
    queryKey: qk.entitlements,
    queryFn: () => api.entitlements(),
    enabled: authed,
    staleTime: 5 * 60_000,
  });
  if (!authed) return { authed, loading: false, canPlay: true, canTune: true };
  return {
    authed,
    loading: isLoading,
    canPlay: data?.oqimCanPlay ?? false,
    canTune: data?.oqimCanTune ?? false,
  };
}
