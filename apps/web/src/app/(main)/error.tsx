'use client';

import { useEffect } from 'react';
import { ErrorState } from '@/components/ui/states';
import { isChunkLoadError, recoverFromChunkError } from '@/lib/chunk-recovery';
import { reportClientError } from '@/lib/observability';

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  // Xato chegarasi ushlagan xato global handler'ga yetmaydi — kuzatuv tizimiga shu yerdan (SDK o'chiq bo'lsa no-op).
  useEffect(() => {
    if (!recoverFromChunkError(error)) reportClientError(error);
  }, [error]);
  // Kelmagan JS bo'lagi `reset` bilan tiklanmaydi (React rad etilgan yuklashni eslab qoladi) — sahifa yangilanadi.
  const retry = isChunkLoadError(error) ? () => window.location.reload() : reset;
  return <ErrorState onRetry={retry} className="py-24" />;
}
