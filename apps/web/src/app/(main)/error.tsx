'use client';

import { useEffect } from 'react';
import { ErrorState } from '@/components/ui/states';
import { reportClientError } from '@/lib/observability';

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  // Xato chegarasi ushlagan xato global handler'ga yetmaydi — kuzatuv tizimiga shu yerdan (SDK o'chiq bo'lsa no-op).
  useEffect(() => reportClientError(error), [error]);
  return <ErrorState onRetry={reset} className="py-24" />;
}
