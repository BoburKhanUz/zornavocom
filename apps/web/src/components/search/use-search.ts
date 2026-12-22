'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { qk } from '@/lib/query-keys';

export function useDebounced<T>(value: T, ms = 200): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

export function useSearch(query: string, limit = 20) {
  const q = useDebounced(query.trim(), 180);
  const result = useQuery({
    queryKey: [...qk.search(q), limit],
    queryFn: () => api.search(q, { limit }),
    enabled: q.length > 0,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });
  return { ...result, debouncedQuery: q, pending: query.trim() !== q || result.isFetching };
}
