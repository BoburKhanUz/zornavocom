'use client';

import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { cn } from '@/lib/utils/cn';

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  size?: 'sm' | 'md' | 'lg';
  active?: boolean;
}

/** Faqat ikonkali tugma: aria-label majburiy, teginish maydoni kamida 40–44px. */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, size = 'md', active, className, children, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      title={label}
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center rounded-full text-fg-2 transition-[color,background-color,transform] duration-150 hover:bg-white/8 hover:text-fg active:scale-90 disabled:opacity-40 disabled:hover:bg-transparent',
        size === 'sm' && 'size-9',
        size === 'md' && 'size-11',
        size === 'lg' && 'size-12',
        active && 'text-accent hover:text-accent',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
});
