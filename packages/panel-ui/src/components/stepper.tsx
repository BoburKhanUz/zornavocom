'use client';
import { Check } from 'lucide-react';
import { cn } from '../lib/cn';
import { useI18n } from '../i18n/provider';

export interface Step {
  id: string;
  label: string;
  /** Qadamda xato bor (masalan majburiy maydonlar to'ldirilmagan). */
  invalid?: boolean;
}

export function Stepper({
  steps,
  current,
  onStepClick,
  completed,
}: {
  steps: Step[];
  current: number;
  onStepClick?: (i: number) => void;
  completed: Set<number>;
}) {
  const { t } = useI18n();
  return (
    <nav aria-label={t('common.progress')} className="overflow-x-auto">
      <ol className="flex min-w-max items-center gap-1 sm:gap-2">
        {steps.map((s, i) => {
          const isCurrent = i === current;
          const done = completed.has(i) && !isCurrent;
          return (
            <li key={s.id} className="flex items-center gap-1 sm:gap-2">
              <button
                type="button"
                onClick={() => onStepClick?.(i)}
                aria-current={isCurrent ? 'step' : undefined}
                className={cn(
                  'flex min-h-10 items-center gap-2 rounded-full py-1 pl-1 pr-3 text-sm font-medium transition-colors',
                  isCurrent
                    ? 'bg-accent/10 text-fg'
                    : 'text-fg-muted hover:bg-bg-hover hover:text-fg',
                )}
              >
                <span
                  className={cn(
                    'flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-bold',
                    isCurrent
                      ? 'bg-accent text-accent-fg'
                      : done
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : s.invalid
                          ? 'bg-red-500/20 text-red-300'
                          : 'bg-white/10 text-fg-muted',
                  )}
                >
                  {done ? <Check className="size-4" strokeWidth={3} /> : i + 1}
                </span>
                <span className={cn(!isCurrent && 'hidden md:inline')}>{s.label}</span>
              </button>
              {i < steps.length - 1 && (
                <span className="h-px w-4 bg-line-strong sm:w-6" aria-hidden />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
