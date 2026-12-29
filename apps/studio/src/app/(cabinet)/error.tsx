'use client';

import { PageError } from '@zornavo/panel-ui';
import { reportClientError } from '@/lib/observability';

export default function Error(props: { error: Error & { digest?: string }; reset: () => void }) {
  return <PageError {...props} report={reportClientError} />;
}
