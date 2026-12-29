'use client';

import { useEffect } from 'react';
import { isChunkLoadError, recoverFromChunkError } from '../lib/chunk-recovery';
import { ErrorState } from './states';

/**
 * Sahifa xatosi (`error.tsx`): menyu joyida qoladi. Yangi versiya chiqqanda ochiq turgan eski varaq bir marta o'zi
 * yangilanadi; boshqa xatoda "Qayta urinish" tugmasi chiqadi va xato kuzatuv tizimiga yuboriladi.
 */
export function PageError({
  error,
  reset,
  report,
}: {
  error: Error & { digest?: string };
  reset: () => void;
  report?: (error: unknown) => void;
}) {
  useEffect(() => {
    if (!recoverFromChunkError(error)) report?.(error);
  }, [error, report]);
  return (
    <ErrorState
      onRetry={isChunkLoadError(error) ? () => window.location.reload() : reset}
      className="py-24"
    />
  );
}
