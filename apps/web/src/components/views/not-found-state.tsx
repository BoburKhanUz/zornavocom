'use client';

import { SearchX } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { EmptyState } from '@/components/ui/states';

export function NotFoundState() {
  const t = useTranslations('errors');
  return (
    <EmptyState
      icon={SearchX}
      title={t('notFoundTitle')}
      description={t('notFoundText')}
      action={{ label: t('goHome'), href: '/' }}
      className="py-24"
    />
  );
}
