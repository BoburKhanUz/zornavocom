'use client';
import { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import type { EditHistoryEntry } from '@zornavo/shared';
import { Badge, Button, ConfirmDialog, PageHeader, formatDateTime, toast } from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { getApi } from '@/lib/api';
import { useInvalidate } from '@/lib/hooks';
import { useSession } from '@/components/session';
import { ResourceTable } from '@/components/resource-table';

export default function HistoryPage() {
  const { t, locale } = useT();
  const { can } = useSession();
  const api = getApi();
  const invalidate = useInvalidate();
  const [revert, setRevert] = useState<EditHistoryEntry | null>(null);
  return (
    <>
      <PageHeader title={t('history.title')} description={t('history.subtitle')} />
      <ResourceTable
        resource="history"
        label={t('history.title')}
        searchText={(h) => `${h.entityTitle} ${h.actor} ${h.diff.map((d) => d.field).join(' ')}`}
        filters={[
          {
            id: 'type',
            label: t('cols.type'),
            options: ['track', 'album', 'artist'].map((v) => ({ value: v, label: v })),
            predicate: (h, v) => h.entityType === v,
          },
        ]}
        initialSort={{ id: 'at', dir: 'desc' }}
        columns={[
          {
            id: 'entity',
            header: t('cols.target'),
            primary: true,
            sortValue: (h) => h.entityTitle,
            cell: (h) => (
              <span className="flex items-center gap-2">
                <Badge>{h.entityType}</Badge>
                <span className="font-medium text-fg">{h.entityTitle}</span>
              </span>
            ),
          },
          {
            id: 'diff',
            header: t('moderation.diff'),
            cell: (h) => (
              <ul className="flex flex-col gap-0.5 text-sm">
                {h.diff.map((d) => (
                  <li key={d.field}>
                    <span className="font-mono text-xs text-fg-subtle">{d.field}:</span>{' '}
                    {d.before !== null && (
                      <span className="rounded bg-red-500/10 px-1 text-red-300 line-through">
                        {d.before}
                      </span>
                    )}{' '}
                    <span className="rounded bg-emerald-500/10 px-1 text-emerald-300">
                      {d.after ?? '—'}
                    </span>
                  </li>
                ))}
              </ul>
            ),
          },
          {
            id: 'actor',
            header: t('history.changedBy'),
            sortValue: (h) => h.actor,
            cell: (h) => h.actor,
            hideOnMobile: true,
          },
          {
            id: 'at',
            header: t('cols.date'),
            sortValue: (h) => h.at,
            cell: (h) => formatDateTime(h.at, locale),
          },
        ]}
        rowActions={(h) =>
          can('catalog.write') && (
            <Button size="sm" variant="ghost" onClick={() => setRevert(h)}>
              <RotateCcw /> {t('history.revert')}
            </Button>
          )
        }
      />
      <ConfirmDialog
        open={!!revert}
        onOpenChange={(o) => !o && setRevert(null)}
        title={t('history.revertConfirm')}
        description={t('history.revertBody')}
        confirmLabel={t('history.revert')}
        cancelLabel={t('common.cancel')}
        danger={false}
        onConfirm={async () => {
          if (!revert) return;
          await api.action('catalog.revert', { target: revert.id });
          await invalidate('history');
          setRevert(null);
          toast.success(t('history.reverted'));
        }}
      />
    </>
  );
}
