'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { cn } from '@/lib/utils/cn';
import { formatDuration } from '@/lib/utils/format';
import { usePlayer } from '@/stores/player-instance';

/** Ijro joyi slayderi: sudrash paytida mahalliy qiymat, qo'yib yuborilganda seek. */
export function ProgressBar({
  className,
  compactTimes,
}: {
  className?: string;
  compactTimes?: boolean;
}) {
  const t = useTranslations('player');
  const position = usePlayer((s) => s.position);
  const duration = usePlayer((s) => s.duration);
  const seek = usePlayer((s) => s.seek);
  const hasTrack = usePlayer((s) => s.index >= 0);
  const [drag, setDrag] = useState<number | null>(null);
  const value = drag ?? position;
  const max = duration || 1;
  const pct = Math.min(100, (value / max) * 100);

  const commit = () => {
    if (drag !== null) seek(drag);
    setDrag(null);
  };

  return (
    <div
      className={cn('flex w-full items-center gap-2 text-[11px] tabular-nums text-fg-3', className)}
    >
      <span className={cn('w-10 text-right', compactTimes && 'hidden')} aria-hidden>
        {formatDuration(value)}
      </span>
      <input
        type="range"
        className="zn-range flex-1"
        min={0}
        max={max}
        step={1}
        value={value}
        disabled={!hasTrack}
        aria-label={t('seek')}
        aria-valuetext={`${formatDuration(value)} / ${formatDuration(duration)}`}
        style={{ '--fill': `${pct}%` } as React.CSSProperties}
        onPointerDown={() => setDrag(position)}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (drag !== null) setDrag(v);
          else seek(v); // klaviatura
        }}
        onPointerUp={commit}
        onPointerCancel={commit}
        onBlur={commit}
      />
      <span className={cn('w-10', compactTimes && 'hidden')} aria-hidden>
        {formatDuration(duration)}
      </span>
    </div>
  );
}
