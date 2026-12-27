'use client';
import { Check, EyeOff, RotateCcw, X } from 'lucide-react';
import type { TakedownRequest } from '@zornavo/shared';
import { Button, PageHeader, StatusBadge, cn, formatRelative } from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { useUpdateRow } from '@/lib/hooks';
import { ResourceTable } from '@/components/resource-table';

const FLOW = ['received', 'content_hidden', 'disputed', 'resolved'] as const;
const stage = (s: TakedownRequest['status']) =>
  s === 'upheld' || s === 'rejected' ? 3 : FLOW.indexOf(s as (typeof FLOW)[number]);

export default function CopyrightPage() {
  const { t, locale } = useT();
  const upd = useUpdateRow('takedowns');
  const undo = t('common.undo');
  return (
    <>
      <PageHeader title={t('copyright.title')} description={t('copyright.subtitle')} />
      <ResourceTable
        resource="takedowns"
        label={t('copyright.title')}
        searchText={(r) => `${r.claimant} ${r.contentTitle} ${r.contentOwner}`}
        initialSort={{ id: 'at', dir: 'desc' }}
        columns={[
          {
            id: 'content',
            header: t('cols.target'),
            primary: true,
            cell: (r) => (
              <span className="flex flex-col">
                <span className="font-medium text-fg">{r.contentTitle}</span>
                <span className="text-xs text-fg-subtle">{r.contentOwner}</span>
              </span>
            ),
          },
          {
            id: 'claimant',
            header: t('cols.claimant'),
            cell: (r) => (
              <span className="flex flex-col">
                <span>{r.claimant}</span>
                <span className="text-xs text-fg-subtle">{r.basis}</span>
              </span>
            ),
          },
          {
            id: 'flow',
            header: t('copyright.workflow'),
            cell: (r) => (
              <ol className="flex items-center gap-1" aria-label={t('copyright.workflow')}>
                {FLOW.map((s, i) => (
                  <li
                    key={s}
                    title={t(`copyright.steps.${s}`)}
                    className={cn(
                      'h-1.5 w-6 rounded-full',
                      i <= stage(r.status) ? 'bg-accent' : 'bg-white/10',
                    )}
                  >
                    <span className="sr-only">{t(`copyright.steps.${s}`)}</span>
                  </li>
                ))}
              </ol>
            ),
            hideOnMobile: true,
          },
          {
            id: 'at',
            header: t('cols.date'),
            sortValue: (r) => r.receivedAt,
            cell: (r) => formatRelative(r.receivedAt, locale),
          },
          {
            id: 'status',
            header: t('cols.status'),
            cell: (r) => <StatusBadge status={r.status} />,
          },
        ]}
        rowActions={(r) => (
          <span className="flex flex-wrap justify-end gap-1">
            {r.status === 'received' && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  upd(
                    r.id,
                    { status: 'content_hidden' },
                    {
                      message: t('copyright.hidden'),
                      undoLabel: undo,
                      before: { status: r.status },
                    },
                  )
                }
              >
                <EyeOff /> {t('copyright.hide')}
              </Button>
            )}
            {(r.status === 'content_hidden' || r.status === 'disputed') && (
              <>
                <Button
                  size="sm"
                  variant="danger-ghost"
                  onClick={() =>
                    upd(
                      r.id,
                      { status: 'upheld' },
                      {
                        message: t('status.upheld'),
                        undoLabel: undo,
                        before: { status: r.status },
                      },
                    )
                  }
                >
                  <Check /> {t('copyright.uphold')}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    upd(
                      r.id,
                      { status: 'rejected' },
                      {
                        message: t('copyright.restored'),
                        undoLabel: undo,
                        before: { status: r.status },
                      },
                    )
                  }
                >
                  <RotateCcw /> {t('copyright.reject')}
                </Button>
              </>
            )}
            {r.status === 'rejected' || r.status === 'upheld'
              ? null
              : r.status === 'received' && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      upd(
                        r.id,
                        { status: 'rejected' },
                        {
                          message: t('status.rejected'),
                          undoLabel: undo,
                          before: { status: r.status },
                        },
                      )
                    }
                  >
                    <X /> {t('copyright.reject')}
                  </Button>
                )}
          </span>
        )}
      />
    </>
  );
}
