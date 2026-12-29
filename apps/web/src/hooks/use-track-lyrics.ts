'use client';

import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useFlag } from '@/lib/listener-config';
import { qk } from '@/lib/query-keys';

/**
 * Qo'shiq matni. Matn yo'q yoki admin `listener.lyrics` bayrog'ini o'chirgan bo'lsa `null`:
 * matnga oid tugma va bo'limlar umuman ko'rsatilmaydi.
 */
export function useTrackLyrics(trackId: string | undefined) {
  const on = useFlag('listener.lyrics') && Boolean(trackId);
  const { data } = useQuery({
    queryKey: qk.track(trackId ?? ''),
    queryFn: () => api.track(trackId!),
    enabled: on,
  });
  return on ? (data?.lyrics ?? null) : null;
}
