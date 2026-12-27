'use client';
import { Ban, X } from 'lucide-react';
import {
  Button,
  PageHeader,
  StatusBadge,
  cn,
  formatNumber,
  formatRelative,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { useUpdateRow } from '@/lib/hooks';
import { ResourceTable } from '@/components/resource-table';

export default function FraudPage() {
  const { t, locale } = useT();
  const upd = useUpdateRow('fraud');
  const undo = t('common.undo');
  return (
    <>
      <PageHeader title={t('fraud.title')} description={t('fraud.subtitle')} />
      <ResourceTable
        resource="fraud"
        label={t('fraud.title')}
        searchText={(f) => `${f.trackTitle} ${f.artistName}`}
        initialSort={{ id: 'score', dir: 'desc' }}
        filters={[
          {
            id: 'status',
            label: t('cols.status'),
            options: ['open', 'excluded', 'dismissed'].map((s) => ({
              value: s,
              label: t(`status.${s as 'open'}`),
            })),
            predicate: (f, v) => f.status === v,
          },
        ]}
        bulkActions={(sel, clear) => (
          <Button
            size="sm"
            variant="danger"
            onClick={() => {
              sel.forEach((f) => upd(f.id, { status: 'excluded' }));
              clear();
            }}
          >
            <Ban /> {t('fraud.exclude')} ({sel.length})
          </Button>
        )}
        columns={[
          {
            id: 'score',
            header: t('fraud.score'),
            sortValue: (f) => f.score,
            cell: (f) => (
              <span className="flex items-center gap-2">
                <span
                  className={cn(
                    'w-8 text-right font-semibold tabular',
                    f.score >= 85
                      ? 'text-red-300'
                      : f.score >= 65
                        ? 'text-amber-300'
                        : 'text-fg-muted',
                  )}
                >
                  {f.score}
                </span>
                <span className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-white/10 sm:block">
                  <span
                    className={cn(
                      'block h-full',
                      f.score >= 85 ? 'bg-red-400' : f.score >= 65 ? 'bg-amber-400' : 'bg-white/40',
                    )}
                    style={{ width: `${f.score}%` }}
                  />
                </span>
              </span>
            ),
          },
          {
            id: 'track',
            header: t('cols.target'),
            primary: true,
            sortValue: (f) => f.trackTitle,
            cell: (f) => (
              <span className="flex flex-col">
                <span className="font-medium text-fg">{f.trackTitle}</span>
                <span className="text-xs text-fg-subtle">{f.artistName}</span>
              </span>
            ),
          },
          {
            id: 'pattern',
            header: t('fraud.signals'),
            cell: (f) => t(`fraud.signalTypes.${f.pattern}`),
          },
          {
            id: 'streams',
            header: t('fraud.streams'),
            align: 'right',
            sortValue: (f) => f.suspiciousStreams,
            cell: (f) => formatNumber(f.suspiciousStreams, locale),
          },
          {
            id: 'dev',
            header: `${t('cols.device')} / IP`,
            align: 'right',
            cell: (f) => `${f.devices} / ${f.ips}`,
            hideOnMobile: true,
          },
          {
            id: 'at',
            header: t('cols.date'),
            sortValue: (f) => f.detectedAt,
            cell: (f) => formatRelative(f.detectedAt, locale),
            hideOnMobile: true,
          },
          {
            id: 'status',
            header: t('cols.status'),
            cell: (f) => <StatusBadge status={f.status} />,
          },
        ]}
        rowActions={(f) =>
          f.status === 'open' && (
            <span className="flex gap-1">
              <Button
                size="sm"
                variant="danger-ghost"
                onClick={() =>
                  upd(
                    f.id,
                    { status: 'excluded' },
                    { message: t('fraud.excluded'), undoLabel: undo, before: { status: 'open' } },
                  )
                }
              >
                <Ban /> {t('fraud.exclude')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  upd(
                    f.id,
                    { status: 'dismissed' },
                    {
                      message: t('fraud.dismissedMsg'),
                      undoLabel: undo,
                      before: { status: 'open' },
                    },
                  )
                }
              >
                <X /> {t('fraud.dismiss')}
              </Button>
            </span>
          )
        }
      />
    </>
  );
}
