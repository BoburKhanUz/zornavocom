'use client';

import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { cn } from '@/lib/utils/cn';

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  size?: 'sm' | 'md' | 'lg';
  active?: boolean;
  /** Ko'rinadigan maslahat joyi (sichqoncha ustida va klaviatura fokusida). `none` — maslahatsiz. */
  tooltip?: 'top' | 'bottom' | 'none';
  /** Maslahatni tugmaning o'ng chetiga tekislash (ekran o'ng chetidagi tugmalar uchun — maslahat kesilmasin). */
  tooltipAlign?: 'center' | 'end';
}

/**
 * Faqat ikonkali tugma: aria-label majburiy, teginish maydoni kamida 40–44px.
 * Maslahat (tooltip) — hover va klaviatura fokusida ko'rinadi (CSS, `aria-hidden`: ekran o'quvchi aria-label'ni o'qiydi).
 */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  {
    label,
    size = 'md',
    active,
    className,
    children,
    type = 'button',
    tooltip = 'top',
    tooltipAlign = 'center',
    ...rest
  },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      data-tooltip={tooltip === 'none' ? undefined : tooltip}
      data-tooltip-align={tooltip !== 'none' && tooltipAlign === 'end' ? 'end' : undefined}
      className={cn(
        'zn-tip relative inline-flex shrink-0 items-center justify-center rounded-full text-fg-2 transition-[color,background-color,transform] duration-150 hover:bg-white/8 hover:text-fg active:scale-90 disabled:opacity-40 disabled:hover:bg-transparent',
        size === 'sm' && 'size-9',
        size === 'md' && 'size-11',
        size === 'lg' && 'size-12',
        active && 'text-accent hover:text-accent',
        className,
      )}
      {...rest}
    >
      {children}
      {tooltip !== 'none' && (
        <span aria-hidden className="zn-tip-label">
          {label}
        </span>
      )}
    </button>
  );
});
