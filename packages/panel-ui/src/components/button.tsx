'use client';
import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { Loader2 } from 'lucide-react';
import { cn } from '../lib/cn';

export const buttonVariants = cva(
  'inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-semibold transition-colors disabled:pointer-events-none disabled:opacity-50 [@media(pointer:coarse)]:min-h-[44px] [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        primary: 'bg-accent text-accent-fg hover:bg-accent-hover active:bg-accent-deep',
        secondary: 'border border-line-strong bg-bg-overlay text-fg hover:bg-white/10',
        outline: 'border border-line-strong bg-transparent text-fg hover:bg-bg-hover',
        ghost: 'bg-transparent text-fg-muted hover:bg-bg-hover hover:text-fg',
        danger: 'bg-danger-strong text-white hover:brightness-95',
        'danger-ghost': 'bg-transparent text-red-400 hover:bg-danger/10',
        link: 'h-auto px-0 text-accent underline-offset-4 hover:underline',
      },
      size: {
        sm: 'h-8 px-3 text-xs',
        md: 'h-10 px-4',
        lg: 'h-12 px-6 text-base',
        icon: 'size-10 p-0',
        'icon-sm': 'size-8 p-0',
      },
    },
    defaultVariants: { variant: 'primary', size: 'md' },
  },
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  loading?: boolean;
}

/**
 * Faqat ikonkali tugma (`size="icon" | "icon-sm"`) uchun tooltip: `title` berilmagan bo'lsa `aria-label` dan olinadi —
 * sichqoncha bilan ishlovchilar ham tugma vazifasini ko'radi (ekran o'quvchi uchun `aria-label` o'zi yetarli).
 */
export function iconButtonTitle(
  size: ButtonProps['size'],
  ariaLabel: unknown,
  title: unknown,
): string | undefined {
  if (typeof title === 'string') return title;
  if ((size === 'icon' || size === 'icon-sm') && typeof ariaLabel === 'string') return ariaLabel;
  return undefined;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild, loading, disabled, children, title, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        ref={ref}
        className={cn(buttonVariants({ variant, size }), className)}
        disabled={disabled || loading}
        aria-busy={loading || undefined}
        title={iconButtonTitle(size, props['aria-label'], title)}
        {...props}
      >
        {asChild ? (
          children
        ) : (
          <>
            {loading && <Loader2 className="animate-spin" aria-hidden />}
            {children}
          </>
        )}
      </Comp>
    );
  },
);
Button.displayName = 'Button';
