'use client';

import type { LucideIcon } from 'lucide-react';
import { AlertTriangle } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils/cn';
import { Button, buttonClass } from './button';

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description?: string;
  action?: { label: string; href?: string; onClick?: () => void };
  className?: string;
}

export function EmptyState({ icon: Icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div className={cn('flex flex-col items-center px-6 py-14 text-center', className)}>
      <div className="mb-5 flex size-16 items-center justify-center rounded-full bg-gradient-to-br from-accent/20 to-accent/5 ring-1 ring-accent/20">
        <Icon className="size-7 text-accent" aria-hidden />
      </div>
      <h2 className="text-lg font-bold text-fg">{title}</h2>
      {description && (
        <p className="mt-2 max-w-sm text-sm leading-relaxed text-fg-2">{description}</p>
      )}
      {action &&
        (action.href ? (
          <Link
            href={action.href}
            className={buttonClass({ variant: 'secondary', className: 'mt-6' })}
          >
            {action.label}
          </Link>
        ) : (
          <Button variant="secondary" className="mt-6" onClick={action.onClick}>
            {action.label}
          </Button>
        ))}
    </div>
  );
}

export function ErrorState({
  onRetry,
  className,
  children,
}: {
  onRetry?: () => void;
  className?: string;
  children?: ReactNode;
}) {
  const t = useTranslations('errors');
  const c = useTranslations('common');
  return (
    <div
      role="alert"
      className={cn('flex flex-col items-center px-6 py-16 text-center', className)}
    >
      <div className="mb-5 flex size-16 items-center justify-center rounded-full bg-danger/10 ring-1 ring-danger/25">
        <AlertTriangle className="size-7 text-danger" aria-hidden />
      </div>
      <h2 className="text-lg font-bold">{t('title')}</h2>
      <p className="mt-2 max-w-sm text-sm text-fg-2">{t('description')}</p>
      {children}
      {onRetry && (
        <Button variant="secondary" className="mt-6" onClick={onRetry}>
          {c('retry')}
        </Button>
      )}
    </div>
  );
}
