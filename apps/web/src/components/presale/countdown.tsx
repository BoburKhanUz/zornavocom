'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils/cn';
import { countdownParts } from './presale-api';

/** Premyeragacha teskari sanoq (har soniyada). SSR'da "—" (gidratsiya farqi bo'lmasligi uchun), keyin jonli. */
export function Countdown({
  target,
  className,
  onDone,
  compact,
}: {
  target: string;
  className?: string;
  onDone?: () => void;
  compact?: boolean;
}) {
  const t = useTranslations('presale');
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const parts = now === null ? null : countdownParts(target, now);
  useEffect(() => {
    if (parts?.done) onDone?.();
  }, [parts?.done, onDone]);
  const cells: [keyof NonNullable<typeof parts>, string][] = [
    ['d', t('units.d')],
    ['h', t('units.h')],
    ['m', t('units.m')],
    ['s', t('units.s')],
  ];
  if (compact) {
    const p2 = (n: number) => String(n).padStart(2, '0');
    return (
      <span className={cn('tabular-nums', className)} role="timer" aria-label={t('premiereIn')}>
        {parts ? `${parts.d} ${t('units.d')} ${p2(parts.h)}:${p2(parts.m)}:${p2(parts.s)}` : '—'}
      </span>
    );
  }
  return (
    <div className={cn('flex gap-2', className)} role="timer" aria-label={t('premiereIn')}>
      {cells.map(([k, label]) => (
        <div
          key={k}
          className="flex min-w-16 flex-col items-center rounded-2xl border border-white/10 bg-white/[0.04] px-3 py-2"
        >
          <span
            className="text-2xl font-extrabold tabular-nums md:text-3xl"
            aria-live={k === 'm' ? 'polite' : undefined}
          >
            {parts ? String(parts[k] as number).padStart(2, '0') : '—'}
          </span>
          <span className="text-[11px] uppercase tracking-wide text-fg-3">{label}</span>
        </div>
      ))}
    </div>
  );
}
