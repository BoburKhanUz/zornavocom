'use client';

import { motion } from 'motion/react';
import { useId, useRef, type KeyboardEvent } from 'react';
import { cn } from '@/lib/utils/cn';

interface TabsProps<T extends string> {
  value: T;
  onChange(v: NoInfer<T>): void;
  items: Array<{ value: NoInfer<T>; label: string }>;
  label: string;
  className?: string;
  idBase?: string;
}

/** WAI-ARIA tablist: strelkalar bilan yurish, faol tab ostida siljuvchi chiziq. */
export function Tabs<T extends string>({
  value,
  onChange,
  items,
  label,
  className,
  idBase,
}: TabsProps<T>) {
  const auto = useId();
  const base = idBase ?? auto;
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const onKey = (e: KeyboardEvent, i: number) => {
    let next = -1;
    if (e.key === 'ArrowRight') next = (i + 1) % items.length;
    if (e.key === 'ArrowLeft') next = (i - 1 + items.length) % items.length;
    if (e.key === 'Home') next = 0;
    if (e.key === 'End') next = items.length - 1;
    if (next >= 0) {
      e.preventDefault();
      refs.current[next]?.focus();
      onChange(items[next]!.value);
    }
  };
  return (
    <div
      role="tablist"
      aria-label={label}
      className={cn('no-scrollbar flex gap-2 overflow-x-auto', className)}
    >
      {items.map((it, i) => {
        const active = it.value === value;
        return (
          <button
            key={it.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            role="tab"
            type="button"
            id={`${base}-tab-${it.value}`}
            aria-selected={active}
            aria-controls={`${base}-panel-${it.value}`}
            tabIndex={active ? 0 : -1}
            onKeyDown={(e) => onKey(e, i)}
            onClick={() => onChange(it.value)}
            className={cn(
              'relative h-9 shrink-0 whitespace-nowrap rounded-full px-4 text-sm font-semibold transition-colors',
              active ? 'text-on-accent' : 'bg-white/[0.07] text-fg hover:bg-white/[0.12]',
            )}
          >
            {active && (
              <motion.span
                layoutId={`${base}-pill`}
                className="absolute inset-0 rounded-full bg-accent"
                transition={{ type: 'spring', stiffness: 500, damping: 38 }}
              />
            )}
            <span className="relative">{it.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export const tabPanelProps = (base: string, value: string) => ({
  role: 'tabpanel' as const,
  id: `${base}-panel-${value}`,
  'aria-labelledby': `${base}-tab-${value}`,
  tabIndex: 0,
});
