'use client';

import { useId, type ReactNode } from 'react';
import { cn } from '@/lib/utils/cn';

/**
 * Sozlamalar bo'limi: sarlavha kartadan tashqarida, ichida — chiziq bilan ajratilgan qatorlar.
 * Sahifada bitta bo'lim bo'lsa sarlavha takrorlanmaydi: `label` faqat ekran o'quvchi uchun.
 */
export function Section({
  title,
  label,
  hint,
  children,
  testId,
}: {
  title?: string;
  label?: string;
  hint?: string;
  children: ReactNode;
  testId?: string;
}) {
  const id = useId();
  return (
    <section
      aria-labelledby={title ? id : undefined}
      aria-label={title ? undefined : label}
      data-testid={testId}
    >
      {title && (
        <h2 id={id} className="px-1 text-base font-bold">
          {title}
        </h2>
      )}
      {hint && <p className="mt-0.5 px-1 text-sm text-fg-2">{hint}</p>}
      <div
        className={cn(
          'divide-y divide-white/[0.06] rounded-2xl border border-white/[0.06] bg-surface px-4 md:px-5',
          (title || hint) && 'mt-3',
        )}
      >
        {children}
      </div>
    </section>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange(v: boolean): void;
  label: string;
  hint?: string;
}) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-6 py-4">
      <div className="min-w-0">
        <label htmlFor={id} className="font-medium">
          {label}
        </label>
        {hint && (
          <p id={`${id}-hint`} className="mt-0.5 text-sm text-fg-2">
            {hint}
          </p>
        )}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-describedby={hint ? `${id}-hint` : undefined}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative h-7 w-12 shrink-0 rounded-full transition-colors',
          checked ? 'bg-accent' : 'bg-white/20',
        )}
      >
        <span
          className={cn(
            'absolute left-0 top-1 size-5 rounded-full bg-white shadow transition-transform duration-200',
            checked ? 'translate-x-6' : 'translate-x-1',
          )}
        />
      </button>
    </div>
  );
}

/** Bittasi tanlanadigan qator (sifat, til): butun qator bosiladi. */
export function RadioRow({
  active,
  locked,
  label,
  hint,
  badge,
  onClick,
  lang,
  testId,
}: {
  active: boolean;
  locked?: boolean;
  label: string;
  hint?: string;
  badge?: string;
  onClick(el: HTMLElement): void;
  lang?: string;
  testId?: string;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      aria-disabled={locked}
      lang={lang}
      data-testid={testId}
      onClick={(e) => onClick(e.currentTarget)}
      className={cn(
        '-mx-4 flex min-h-14 w-[calc(100%+2rem)] items-center gap-4 px-4 py-3 text-left transition-colors first:rounded-t-2xl last:rounded-b-2xl md:-mx-5 md:w-[calc(100%+2.5rem)] md:px-5',
        locked ? 'cursor-not-allowed' : 'hover:bg-white/[0.03]',
      )}
    >
      <span className={cn('min-w-0 flex-1', locked && 'opacity-55')}>
        <span className="block font-medium">{label}</span>
        {hint && <span className="mt-0.5 block text-sm text-fg-2">{hint}</span>}
      </span>
      {badge && (
        <span className="shrink-0 rounded-full bg-accent/15 px-2.5 py-0.5 text-xs font-bold text-accent">
          {badge}
        </span>
      )}
      <span
        aria-hidden
        className={cn(
          'flex size-5 shrink-0 items-center justify-center rounded-full border-2',
          active ? 'border-accent' : 'border-white/30',
          locked && 'opacity-40',
        )}
      >
        {active && <span className="size-2.5 rounded-full bg-accent" />}
      </span>
    </button>
  );
}
