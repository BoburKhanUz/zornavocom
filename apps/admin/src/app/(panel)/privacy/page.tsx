'use client';
import { useState } from 'react';
import { Download, Trash2 } from 'lucide-react';
import type { PrivacyRequest } from '@zornavo/shared';
import {
  Badge,
  Button,
  ConfirmDialog,
  PageHeader,
  StatusBadge,
  formatDate,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { useUpdateRow } from '@/lib/hooks';
import { ResourceTable } from '@/components/resource-table';

export default function PrivacyPage() {
  const { t, locale } = useT();
  const upd = useUpdateRow('privacy');
  const [del, setDel] = useState<PrivacyRequest | null>(null);
  const days = (iso: string) => Math.ceil((Date.parse(iso) - Date.now()) / 86_400_000);
  return (
    <>
      <PageHeader title={t('privacy.title')} description={t('privacy.subtitle')} />
      <ResourceTable
        resource="privacy"
        label={t('privacy.title')}
        searchText={(r) => r.userName}
        initialSort={{ id: 'due', dir: 'asc' }}
        filters={[
          {
            id: 'type',
            label: t('cols.type'),
            options: [
              { value: 'export', label: t('privacy.export') },
              { value: 'delete', label: t('privacy.delete') },
            ],
            predicate: (r, v) => r.type === v,
          },
        ]}
        columns={[
          {
            id: 'user',
            header: t('cols.user'),
            primary: true,
            sortValue: (r) => r.userName,
            cell: (r) => <span className="font-medium text-fg">{r.userName}</span>,
          },
          {
            id: 'type',
            header: t('cols.type'),
            cell: (r) => (
              <Badge tone={r.type === 'delete' ? 'danger' : 'info'}>
                {r.type === 'delete' ? (
                  <Trash2 className="size-3" />
                ) : (
                  <Download className="size-3" />
                )}{' '}
                {r.type === 'delete' ? t('privacy.delete') : t('privacy.export')}
              </Badge>
            ),
          },
          {
            id: 'req',
            header: t('cols.created'),
            sortValue: (r) => r.requestedAt,
            cell: (r) => formatDate(r.requestedAt, locale),
            hideOnMobile: true,
          },
          {
            id: 'due',
            header: t('privacy.due'),
            sortValue: (r) => r.dueAt,
            cell: (r) => (
              <span
                className={
                  days(r.dueAt) <= 7 && r.status !== 'completed' ? 'font-medium text-amber-300' : ''
                }
              >
                {formatDate(r.dueAt, locale)} ({days(r.dueAt)})
              </span>
            ),
          },
          {
            id: 'status',
            header: t('cols.status'),
            cell: (r) => <StatusBadge status={r.status} />,
          },
        ]}
        rowActions={(r) =>
          r.status !== 'completed' &&
          (r.type === 'delete' ? (
            <Button size="sm" variant="danger-ghost" onClick={() => setDel(r)}>
              {t('privacy.process')}
            </Button>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                upd(
                  r.id,
                  { status: 'completed' },
                  {
                    message: t('privacy.processed'),
                    undoLabel: t('common.undo'),
                    before: { status: r.status },
                  },
                )
              }
            >
              {t('privacy.process')}
            </Button>
          ))
        }
      />
      <ConfirmDialog
        open={!!del}
        onOpenChange={(o) => !o && setDel(null)}
        title={t('privacy.deleteConfirm')}
        description={t('privacy.deleteBody')}
        requireText={del?.userName}
        confirmLabel={t('privacy.delete')}
        cancelLabel={t('common.cancel')}
        onConfirm={() => {
          if (del) upd(del.id, { status: 'completed' }, { message: t('privacy.processed') });
          setDel(null);
        }}
      />
    </>
  );
}
