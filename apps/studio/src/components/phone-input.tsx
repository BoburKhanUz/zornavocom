'use client';
import { forwardRef, type InputHTMLAttributes } from 'react';
import { cn } from '@zornavo/panel-ui';

/**
 * Kiritilgan/joylashtirilgan matndan +998 dan keyingi 9 ta raqam. To'liq raqam ("+998 93 555 01 01") joylashtirilsa
 * 998 prefiksi olib tashlanadi (avval "998935550" bo'lib, SMS boshqa raqamga ketardi). Web/mobil bilan bir xil.
 */
export function extractLocalDigits(input: string): string {
  let d = input.replace(/\D/g, '');
  if (d.length > 9 && d.startsWith('998')) d = d.slice(3);
  return d.slice(0, 9);
}

/** "90 123 45 67" ko'rinishida formatlash; qiymat — faqat 9 ta raqam. */
export function formatUzPhone(digits: string) {
  const d = digits.replace(/\D/g, '').slice(0, 9);
  return [d.slice(0, 2), d.slice(2, 5), d.slice(5, 7), d.slice(7, 9)].filter(Boolean).join(' ');
}

export const PhoneInput = forwardRef<
  HTMLInputElement,
  Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> & {
    value: string;
    onChange: (digits: string) => void;
  }
>(({ value, onChange, className, ...props }, ref) => (
  <div
    className={cn(
      'flex h-12 items-center rounded-lg border border-line-strong bg-bg-raised focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/30 has-[[aria-invalid=true]]:border-danger',
      className,
    )}
  >
    <span className="select-none border-r border-line px-3 text-base font-medium text-fg-muted">
      +998
    </span>
    <input
      ref={ref}
      type="tel"
      inputMode="numeric"
      autoComplete="tel-national"
      placeholder="90 123 45 67"
      value={formatUzPhone(value)}
      onChange={(e) => onChange(extractLocalDigits(e.target.value))}
      className="tabular h-full flex-1 bg-transparent px-3 text-base tracking-wide text-fg outline-none placeholder:text-fg-subtle"
      {...props}
    />
  </div>
));
PhoneInput.displayName = 'PhoneInput';
