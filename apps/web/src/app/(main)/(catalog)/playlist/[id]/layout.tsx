import type { ReactNode } from 'react';
import { requireEntity } from '@/lib/require-entity';

type Props = { children: ReactNode; params: Promise<{ id: string }> };

export default async function Layout({ children, params }: Props) {
  await requireEntity('playlist', (await params).id);
  return children;
}
