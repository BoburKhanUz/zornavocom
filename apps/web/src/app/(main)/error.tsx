'use client';

import { ErrorState } from '@/components/ui/states';

export default function Error({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <ErrorState onRetry={reset} className="py-24" />;
}
