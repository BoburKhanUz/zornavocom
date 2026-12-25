'use client';
import { Badge, PageHeader, StatusBadge, formatDateTime } from '@zornavo/panel-ui';
import { Sparkles, Star } from 'lucide-react';
import { useT } from '@/lib/i18n';
import { ResourceTable } from '@/components/resource-table';

export default function PremieresPage() {
  const { t, locale } = useT();
  return (
    <>
      <PageHeader title={t('premieres.title')} description={t('premieres.subtitle')} />
      <ResourceTable
        resource="premieres"
        label={t('premieres.title')}
        searchText={(p) => `${p.title} ${p.artist}`}
        filters={[
          {
            id: 'kind',
            label: t('cols.type'),
            options: [
              { value: 'premiere', label: t('premieres.premiere') },
              { value: 'featured', label: t('premieres.featured') },
            ],
            predicate: (p, v) => p.kind === v,
          },
        ]}
        initialSort={{ id: 'start', dir: 'asc' }}
        columns={[
          {
            id: 'title',
            header: t('cols.title'),
            primary: true,
            sortValue: (p) => p.title,
            cell: (p) => <span className="font-medium text-fg">{p.title}</span>,
          },
          { id: 'artist', header: t('cols.artist'), cell: (p) => p.artist },
          {
            id: 'kind',
            header: t('cols.type'),
            cell: (p) => (
              <Badge tone={p.kind === 'premiere' ? 'accent' : 'info'}>
                {p.kind === 'premiere' ? (
                  <Sparkles className="size-3" />
                ) : (
                  <Star className="size-3" />
                )}{' '}
                {p.kind === 'premiere' ? t('premieres.premiere') : t('premieres.featured')}
              </Badge>
            ),
          },
          {
            id: 'slot',
            header: t('premieres.slot'),
            align: 'right',
            sortValue: (p) => p.slot,
            cell: (p) => p.slot,
            hideOnMobile: true,
          },
          {
            id: 'start',
            header: t('ads.start'),
            sortValue: (p) => p.startsAt,
            cell: (p) => formatDateTime(p.startsAt, locale),
          },
          {
            id: 'end',
            header: t('ads.end'),
            sortValue: (p) => p.endsAt,
            cell: (p) => formatDateTime(p.endsAt, locale),
            hideOnMobile: true,
          },
          {
            id: 'status',
            header: t('cols.status'),
            cell: (p) => <StatusBadge status={p.status} />,
          },
        ]}
      />
    </>
  );
}
