'use client';

import { useEffect } from 'react';
import { ErrorState } from '@/components/ui/states';
import { recoverFromChunkError } from '@/lib/chunk-recovery';
import { reportClientError } from '@/lib/observability';

/** Qobiq (AppShell) yoki kirish sahifalaridagi xato: usiz Next.js inglizcha "Application error" oynasini chiqaradi. */
export default function RootError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => {
    if (!recoverFromChunkError(error)) reportClientError(error);
  }, [error]);
  return (
    <main className="flex min-h-dvh items-center justify-center">
      <ErrorState onRetry={() => window.location.reload()} />
    </main>
  );
}
