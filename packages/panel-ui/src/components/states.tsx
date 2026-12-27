'use client';
import type { ReactNode } from 'react';
import { AlertTriangle, Inbox } from 'lucide-react';
import { Button } from './button';
import { useI18n } from '../i18n/provider';
import { cn } from '../lib/cn';

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn('flex flex-col items-center justify-center px-6 py-12 text-center', className)}
    >
      <div className="mb-4 flex size-12 items-center justify-center rounded-full bg-accent/10 text-accent [&_svg]:size-6">
        {icon ?? <Inbox />}
      </div>
      <h3 className="text-base font-semibold text-fg text-balance">{title}</h3>
      {description && (
        <p className="mt-1 max-w-sm text-sm text-fg-muted text-balance">{description}</p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorState({
  onRetry,
  title,
  description,
  className,
}: {
  onRetry?: () => void;
  title?: ReactNode;
  description?: ReactNode;
  className?: string;
}) {
  const { t } = useI18n();
  return (
    <div
      role="alert"
      className={cn('flex flex-col items-center justify-center px-6 py-12 text-center', className)}
    >
      <div className="mb-4 flex size-12 items-center justify-center rounded-full bg-danger/10 text-red-400">
        <AlertTriangle className="size-6" />
      </div>
      <h3 className="text-base font-semibold text-fg">{title ?? t('common.error')}</h3>
      <p className="mt-1 max-w-sm text-sm text-fg-muted">{description ?? t('common.errorHint')}</p>
      {onRetry && (
        <Button variant="secondary" className="mt-5" onClick={onRetry}>
          {t('common.retry')}
        </Button>
      )}
    </div>
  );
}

export function PageHeader({
  title,
  description,
  actions,
  breadcrumb,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  breadcrumb?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between',
        className,
      )}
    >
      <div className="min-w-0">
        {breadcrumb && <div className="mb-1.5 text-sm text-fg-subtle">{breadcrumb}</div>}
        <h1 className="text-2xl font-bold tracking-tight text-fg sm:text-[28px] text-balance">
          {title}
        </h1>
        {description && <p className="mt-1 max-w-2xl text-sm text-fg-muted">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Callout({
  tone = 'info',
  title,
  children,
  icon,
  className,
}: {
  tone?: 'info' | 'warning' | 'danger' | 'success' | 'accent';
  title?: ReactNode;
  children?: ReactNode;
  icon?: ReactNode;
  className?: string;
}) {
  const tones = {
    info: 'border-blue-400/25 bg-blue-500/10 text-blue-100',
    warning: 'border-amber-400/25 bg-amber-500/10 text-amber-100',
    danger: 'border-red-400/25 bg-red-500/10 text-red-100',
    success: 'border-emerald-400/25 bg-emerald-500/10 text-emerald-100',
    accent: 'border-accent/25 bg-accent/10 text-amber-50',
  } as const;
  return (
    <div className={cn('flex gap-3 rounded-xl border px-4 py-3 text-sm', tones[tone], className)}>
      {icon && <div className="mt-0.5 shrink-0 [&_svg]:size-5">{icon}</div>}
      <div className="min-w-0">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={cn('opacity-90', title && 'mt-0.5')}>{children}</div>}
      </div>
    </div>
  );
}
