import type { Locale } from '@zornavo/shared';
import { getLocale } from 'next-intl/server';
import type { ReactNode } from 'react';
import { isGuestRequest } from '@/lib/metadata';
import { loadList, type ListKind } from '@/lib/ssr/loaders';
import { HydratedData } from './hydrated-data';

/** Bosh sahifa, chart va janrlar: mehmonga ro'yxat HTML'da tayyor keladi (`EntityPage` bilan bir xil qoida). */
export async function ListPage({ kind, children }: { kind: ListKind; children: ReactNode }) {
  if (!(await isGuestRequest())) return children;
  const { key, result } = await loadList(kind, (await getLocale()) as Locale);
  if (result.status !== 'ok') return children;
  return (
    <HydratedData queryKey={key} data={result.data} at={result.at}>
      {children}
    </HydratedData>
  );
}
