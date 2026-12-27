'use client';
import { useRef, type ClipboardEvent, type KeyboardEvent } from 'react';
import { cn } from '../lib/cn';

/** 6 xonali kod kiritish: avtomatik keyingi katakka o'tish, nusxa qo'yish, SMS autofill. */
export function OtpInput({
  value,
  onChange,
  length = 6,
  autoFocus,
  invalid,
  label,
  disabled,
  onComplete,
}: {
  value: string;
  onChange: (v: string) => void;
  length?: number;
  autoFocus?: boolean;
  invalid?: boolean;
  label: string;
  disabled?: boolean;
  onComplete?: (v: string) => void;
}) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const digits = Array.from({ length }, (_, i) => value[i] ?? '');
  const set = (next: string) => {
    const clean = next.replace(/\D/g, '').slice(0, length);
    onChange(clean);
    if (clean.length === length) onComplete?.(clean);
  };
  const onKey = (i: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !digits[i] && i > 0) {
      refs.current[i - 1]?.focus();
      set(value.slice(0, i - 1));
      e.preventDefault();
    } else if (e.key === 'ArrowLeft' && i > 0) refs.current[i - 1]?.focus();
    else if (e.key === 'ArrowRight' && i < length - 1) refs.current[i + 1]?.focus();
  };
  const onPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const text = e.clipboardData.getData('text');
    set(text);
    refs.current[Math.min(text.replace(/\D/g, '').length, length - 1)]?.focus();
  };
  return (
    <div role="group" aria-label={label} className="flex gap-2">
      {digits.map((d, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          value={d}
          disabled={disabled}
          inputMode="numeric"
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          autoFocus={autoFocus && i === 0}
          aria-label={`${label} ${i + 1}`}
          aria-invalid={invalid || undefined}
          maxLength={length}
          onKeyDown={(e) => onKey(i, e)}
          onPaste={onPaste}
          onChange={(e) => {
            const v = e.target.value.replace(/\D/g, '');
            if (!v) return set(value.slice(0, i) + value.slice(i + 1));
            if (v.length > 1) {
              set(value.slice(0, i) + v);
              refs.current[Math.min(i + v.length, length - 1)]?.focus();
              return;
            }
            set((value.slice(0, i) + v + value.slice(i + 1)).slice(0, length));
            if (i < length - 1) refs.current[i + 1]?.focus();
          }}
          className={cn(
            'tabular h-12 w-11 rounded-lg border bg-bg-raised text-center text-xl font-semibold text-fg transition-colors focus-visible:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 sm:h-14 sm:w-12',
            invalid ? 'border-danger' : 'border-line-strong',
          )}
        />
      ))}
    </div>
  );
}
