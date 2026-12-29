import type { ReactNode } from 'react';
import { preloadList } from '@/lib/require-entity';

export default async function Layout({ children }: { children: ReactNode }) {
  await preloadList('genres');
  return children;
}
