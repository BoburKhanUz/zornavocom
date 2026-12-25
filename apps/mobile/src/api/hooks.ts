import { QueryClient, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useAuth } from '@/stores/auth';
import { api } from './index';
import { isApiError } from './errors';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      gcTime: 10 * 60_000,
      retry: (count, err) =>
        !(isApiError(err) && err.statusCode >= 400 && err.statusCode < 500) && count < 2,
      refetchOnWindowFocus: false,
    },
  },
});

/** Kirish holati o'zgarganda (layk belgilari) kesh qayta yuklanadi. */
const useAuthKey = () => useAuth((s) => s.user?.id ?? 'guest');

export const useHome = () => {
  const k = useAuthKey();
  return useQuery({ queryKey: ['home', k], queryFn: api.catalog.home });
};
export const useGenres = () =>
  useQuery({ queryKey: ['genres'], queryFn: api.catalog.genres, staleTime: 3600_000 });
export const useTrack = (id: string | undefined) =>
  useQuery({
    queryKey: ['track', id],
    queryFn: () => api.catalog.track(id!),
    enabled: Boolean(id),
  });
export const useArtist = (id: string) => {
  const k = useAuthKey();
  return useQuery({ queryKey: ['artist', id, k], queryFn: () => api.catalog.artist(id) });
};
export const useAlbum = (id: string) =>
  useQuery({ queryKey: ['album', id], queryFn: () => api.catalog.album(id) });
export const useCollection = (id: string) =>
  useQuery({
    queryKey: ['collection', id],
    queryFn: () => api.catalog.collection(id),
    enabled: id !== 'liked' && !id.startsWith('local-'),
  });

export function useDebounced<T>(value: T, ms = 250): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const h = setTimeout(() => setV(value), ms);
    return () => clearTimeout(h);
  }, [value, ms]);
  return v;
}

export const useSearch = (q: string) => {
  const query = q.trim();
  return useQuery({
    queryKey: ['search', query],
    queryFn: () => api.catalog.search(query),
    enabled: query.length > 0,
    placeholderData: (prev) => prev,
  });
};
