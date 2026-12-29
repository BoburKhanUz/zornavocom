import { dehydrate, HydrationBoundary, QueryClient, type QueryKey } from '@tanstack/react-query';
import type { ReactNode } from 'react';

/** Serverda olingan ma'lumotni klient ko'rinishining `useQuery` keshiga joylaydi — ko'rinish kodi o'zgarmaydi. */
export function HydratedData({
  queryKey,
  data,
  at,
  children,
}: {
  queryKey: QueryKey;
  data: unknown;
  at: number;
  children: ReactNode;
}) {
  const client = new QueryClient();
  client.setQueryData(queryKey, data, { updatedAt: at });
  return <HydrationBoundary state={dehydrate(client)}>{children}</HydrationBoundary>;
}
