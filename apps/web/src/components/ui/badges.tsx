'use client';

import { BadgeCheck } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils/cn';

export function ExplicitBadge({ className }: { className?: string }) {
  const t = useTranslations('common');
  return (
    <span
      role="img"
      aria-label={t('explicit')}
      title={t('explicit')}
      className={cn(
        'inline-flex size-4 shrink-0 items-center justify-center rounded-[3px] bg-white/25 text-[10px] font-bold leading-none text-bg',
        className,
      )}
    >
      E
    </span>
  );
}

/** AI artist yoki AI yaratgan qo'shiq. */
export function AiBadge({
  kind = 'track',
  className,
}: {
  kind?: 'track' | 'artist';
  className?: string;
}) {
  const t = useTranslations('common');
  const label = t(kind === 'artist' ? 'aiArtist' : 'aiTrack');
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={cn(
        'inline-flex h-4 shrink-0 items-center justify-center rounded-[3px] border border-white/40 px-1 text-[10px] font-bold leading-none tracking-normal text-fg',
        className,
      )}
    >
      AI
    </span>
  );
}

export function VerifiedBadge({ className }: { className?: string }) {
  const t = useTranslations('artist');
  return (
    <BadgeCheck
      role="img"
      aria-label={t('verified')}
      className={cn('size-5 shrink-0 fill-sky-500 text-white', className)}
    />
  );
}
