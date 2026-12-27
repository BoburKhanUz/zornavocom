'use client';
import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '../lib/cn';
import { useI18n } from '../i18n/provider';

export type Tone = 'neutral' | 'info' | 'warning' | 'success' | 'danger' | 'accent' | 'purple';

const TONES: Record<Tone, string> = {
  neutral: 'bg-white/[0.07] text-slate-300 ring-white/10',
  info: 'bg-blue-500/15 text-blue-300 ring-blue-400/20',
  warning: 'bg-amber-500/15 text-amber-300 ring-amber-400/20',
  success: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/20',
  danger: 'bg-red-500/15 text-red-300 ring-red-400/20',
  accent: 'bg-accent/15 text-accent ring-accent/25',
  purple: 'bg-violet-500/15 text-violet-300 ring-violet-400/20',
};
const DOTS: Record<Tone, string> = {
  neutral: 'bg-slate-400',
  info: 'bg-blue-400',
  warning: 'bg-amber-400',
  success: 'bg-emerald-400',
  danger: 'bg-red-400',
  accent: 'bg-accent',
  purple: 'bg-violet-400',
};

export function Badge({
  tone = 'neutral',
  dot,
  className,
  children,
  ...props
}: HTMLAttributes<HTMLSpanElement> & { tone?: Tone; dot?: boolean; pulse?: boolean }) {
  return (
    <span
      className={cn(
        'inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-xs font-medium ring-1 ring-inset',
        TONES[tone],
        className,
      )}
      {...props}
    >
      {dot && <span className={cn('size-1.5 rounded-full', DOTS[tone])} aria-hidden />}
      {children}
    </span>
  );
}

/** Barcha holatlar uchun yagona rang xaritasi (ikkala panelda bir xil). */
export const STATUS_TONES: Record<string, Tone> = {
  draft: 'neutral',
  processing: 'info',
  in_review: 'warning',
  rejected: 'danger',
  scheduled: 'purple',
  published: 'success',
  taken_down: 'neutral',
  pending: 'warning',
  approved: 'success',
  active: 'success',
  inactive: 'neutral',
  invited: 'info',
  blocked: 'danger',
  signed: 'success',
  superseded: 'neutral',
  open: 'info',
  paid: 'success',
  calculated: 'info',
  failed: 'danger',
  succeeded: 'success',
  refunded: 'purple',
  paused: 'warning',
  ended: 'neutral',
  resolved: 'success',
  closed: 'neutral',
  expired: 'neutral',
  declined: 'neutral',
  accepted: 'success',
  revoked: 'neutral',
  new: 'info',
  in_progress: 'warning',
  completed: 'success',
  excluded: 'danger',
  dismissed: 'neutral',
  received: 'info',
  content_hidden: 'warning',
  disputed: 'purple',
  upheld: 'danger',
  awaiting_approval: 'warning',
  preview: 'info',
  healthy: 'success',
  degraded: 'warning',
  down: 'danger',
  left: 'neutral',
  high: 'danger',
  normal: 'neutral',
  low: 'neutral',
};

export function StatusBadge({
  status,
  label,
  className,
}: {
  status: string;
  label?: ReactNode;
  className?: string;
}) {
  const { t } = useI18n();
  const key = `status.${status}`;
  const translated = t(key);
  return (
    <Badge tone={STATUS_TONES[status] ?? 'neutral'} dot className={className}>
      {label ?? (translated === key ? status : translated)}
    </Badge>
  );
}
