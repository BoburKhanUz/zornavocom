'use client';

import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils/cn';

/** Hozir ijro etilayotgan trek belgisi (animatsiyali ustunchalar). */
export function Equalizer({ playing, className }: { playing: boolean; className?: string }) {
  const t = useTranslations('a11y');
  return (
    <span
      role="img"
      aria-label={t('nowPlayingIndicator')}
      className={cn('inline-flex h-3.5 items-end gap-[2px]', !playing && 'eq-paused', className)}
    >
      {[0, 0.25, 0.5, 0.15].map((d, i) => (
        <span
          key={i}
          className="eq-bar block h-full w-[3px] rounded-full bg-accent"
          style={{ animationDelay: `-${d}s`, animationDuration: `${0.8 + i * 0.12}s` }}
        />
      ))}
    </span>
  );
}
