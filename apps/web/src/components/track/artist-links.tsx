import type { ArtistSummary } from '@zornavo/shared';
import Link from 'next/link';
import { Fragment } from 'react';
import { cn } from '@/lib/utils/cn';

export function ArtistLinks({
  artists,
  className,
  linkClassName,
}: {
  artists: ArtistSummary[];
  className?: string;
  linkClassName?: string;
}) {
  return (
    <span className={cn('truncate', className)}>
      {artists.map((a, i) => (
        <Fragment key={a.id}>
          {i > 0 && ', '}
          <Link
            href={`/artist/${a.id}`}
            onClick={(e) => e.stopPropagation()}
            className={cn('hover:text-fg hover:underline', linkClassName)}
          >
            {a.name}
          </Link>
        </Fragment>
      ))}
    </span>
  );
}
