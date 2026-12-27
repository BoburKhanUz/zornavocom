'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, type ClipboardEvent, type KeyboardEvent } from 'react';
import { cn } from '@/lib/utils/cn';

interface OtpInputProps {
  value: string;
  onChange(v: string): void;
  onComplete?(v: string): void;
  length?: number;
  invalid?: boolean;
  disabled?: boolean;
  labelledBy?: string;
  autoFocus?: boolean;
}

/** 6 xonali kod: avtomatik o'tish, Backspace, joylashtirish va SMS avto-to'ldirish (one-time-code). */
export function OtpInput({
  value,
  onChange,
  onComplete,
  length = 6,
  invalid,
  disabled,
  labelledBy,
  autoFocus = true,
}: OtpInputProps) {
  const t = useTranslations('auth');
  const refs = useRef<Array<HTMLInputElement | null>>([]);
  const digits = Array.from({ length }, (_, i) => value[i] ?? '');

  // Kod bosqichi ochilganda birinchi katakka fokus — foydalanuvchi darhol yoza oladi
  useEffect(() => {
    if (autoFocus) refs.current[0]?.focus();
  }, [autoFocus]);

  const setAt = (i: number, d: string) => {
    const arr = digits.slice();
    arr[i] = d;
    const next = arr.join('').slice(0, length);
    onChange(next);
    // Barcha kataklar to'lganda avtomatik tasdiqlash
    if (arr.every(Boolean) && next.length === length) onComplete?.(next);
  };

  const fill = (raw: string, from = 0) => {
    const clean = raw.replace(/\D/g, '').slice(0, length - from);
    if (!clean) return;
    const arr = digits.slice();
    for (let k = 0; k < clean.length; k++) arr[from + k] = clean[k]!;
    const next = arr.join('');
    onChange(next);
    refs.current[Math.min(from + clean.length, length - 1)]?.focus();
    if (next.length === length) onComplete?.(next);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>, i: number) => {
    if (e.key === 'Backspace') {
      e.preventDefault();
      if (digits[i]) setAt(i, '');
      else if (i > 0) {
        setAt(i - 1, '');
        refs.current[i - 1]?.focus();
      }
    } else if (e.key === 'ArrowLeft' && i > 0) refs.current[i - 1]?.focus();
    else if (e.key === 'ArrowRight' && i < length - 1) refs.current[i + 1]?.focus();
  };

  return (
    <div role="group" aria-labelledby={labelledBy} className="flex justify-between gap-2">
      {digits.map((d, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          value={d}
          disabled={disabled}
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          maxLength={i === 0 ? length : 1}
          aria-label={t('codeDigit', { index: i + 1 })}
          aria-invalid={invalid || undefined}
          data-autofocus={i === 0 ? '' : undefined}
          onFocus={(e) => e.target.select()}
          onKeyDown={(e) => onKeyDown(e, i)}
          onPaste={(e: ClipboardEvent<HTMLInputElement>) => {
            e.preventDefault();
            fill(e.clipboardData.getData('text'), i);
          }}
          onChange={(e) => {
            const v = e.target.value.replace(/\D/g, '');
            if (v.length > 1) return fill(v, i); // SMS avto-to'ldirish
            setAt(i, v);
            if (v && i < length - 1) refs.current[i + 1]?.focus();
          }}
          className={cn(
            'h-14 w-full min-w-0 max-w-14 rounded-xl border bg-white/[0.04] text-center text-2xl font-bold tabular-nums text-fg outline-none transition-colors focus:border-accent focus:bg-white/[0.07] focus-visible:outline-none',
            invalid ? 'border-danger' : d ? 'border-white/25' : 'border-white/10',
          )}
        />
      ))}
    </div>
  );
}
