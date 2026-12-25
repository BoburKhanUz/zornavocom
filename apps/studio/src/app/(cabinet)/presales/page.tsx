'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Sparkles, X } from 'lucide-react';
import type { PresaleStudioView } from '@zornavo/shared';
import {
  Badge,
  Button,
  ConfirmDialog,
  DataTable,
  EmptyState,
  Field,
  PageHeader,
  Textarea,
  formatDateTime,
  formatUzs,
  toast,
  type Column,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { errorMessage } from '@/lib/api';
import { getPresaleApi } from '@/lib/presale-api';
import { useSession } from '@/components/session';
import { PresaleStatusBadge } from '@/components/presale-panel';

/** Erta tinglash ro'yxati: san'atkor — o'z presale'lari; leybl — san'atkorlari presale'lari va leybl tasdig'i. */
export default function PresalesPage() {
  const { t, locale } = useT();
  const { mode, can } = useSession();
  const router = useRouter();
  const qc = useQueryClient();
  const api = getPresaleApi();
  const q = useQuery({
    queryKey: ['presale', 'list', mode],
    queryFn: () => (mode === 'label' ? api.labelList() : api.artistList()),
  });
  const canDecide = mode === 'label' && can('release.uploadOnBehalf');
  const [rejecting, setRejecting] = useState<PresaleStudioView | null>(null);
  const [reason, setReason] = useState('');
  const decide = useMutation({
    mutationFn: (v: { id: string; decision: 'approve' | 'reject'; reason?: string }) =>
      api.labelDecide(v.id, { decision: v.decision, reason: v.reason }),
    onSuccess: (v) => {
      void qc.invalidateQueries({ queryKey: ['presale'] });
      toast.success(
        v.labelApproval === 'approved' ? t('presale.label.approved') : t('presale.label.rejected'),
      );
      setRejecting(null);
      setReason('');
    },
    onError: (e) => toast.error(errorMessage(t, e)),
  });

  const columns: Column<PresaleStudioView>[] = [
    {
      id: 'release',
      header: t('presale.colRelease'),
      primary: true,
      sortValue: (p) => p.albumTitle,
      cell: (p) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-fg">{p.albumTitle}</p>
          <p className="truncate text-xs text-fg-subtle">{p.artistName}</p>
        </div>
      ),
    },
    {
      id: 'status',
      header: t('presale.colStatus'),
      sortValue: (p) => p.status,
      cell: (p) => <PresaleStatusBadge status={p.status} />,
    },
    {
      id: 'price',
      header: t('presale.colPrice'),
      align: 'right',
      sortValue: (p) => p.priceUzs,
      cell: (p) => <span className="tabular-nums">{formatUzs(p.priceUzs, locale)}</span>,
    },
    {
      id: 'premiere',
      header: t('presale.colPremiere'),
      sortValue: (p) => p.premiereAt,
      cell: (p) => formatDateTime(p.premiereAt, locale),
      hideOnMobile: true,
    },
    {
      id: 'label',
      header: t('presale.colLabel'),
      sortValue: (p) => p.labelApproval,
      cell: (p) =>
        canDecide && p.labelApproval === 'pending' ? (
          <div className="flex gap-2" onClick={(e) => e.stopPropagation()}>
            <Button
              size="sm"
              loading={decide.isPending && decide.variables?.id === p.id}
              onClick={() => decide.mutate({ id: p.id, decision: 'approve' })}
            >
              <Check /> {t('presale.label.approve')}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setRejecting(p)}>
              <X /> {t('presale.label.reject')}
            </Button>
          </div>
        ) : (
          <Badge
            tone={
              p.labelApproval === 'approved'
                ? 'success'
                : p.labelApproval === 'rejected'
                  ? 'danger'
                  : p.labelApproval === 'pending'
                    ? 'warning'
                    : 'neutral'
            }
          >
            {t(`presale.labelApproval.${p.labelApproval}`)}
          </Badge>
        ),
    },
  ];

  return (
    <>
      <PageHeader
        title={mode === 'label' ? t('presale.label.title') : t('presale.title')}
        description={mode === 'label' ? t('presale.label.subtitle') : t('presale.subtitle')}
      />
      <DataTable
        label={t('presale.title')}
        rows={q.data}
        loading={q.isLoading}
        error={q.error}
        onRetry={() => q.refetch()}
        columns={columns}
        getRowId={(p) => p.id}
        searchText={(p) => `${p.albumTitle} ${p.artistName}`}
        storageKey={`studio-presales-${mode}`}
        initialSort={{ id: 'premiere', dir: 'asc' }}
        onRowClick={(p) => router.push(`/releases/${p.albumId}?tab=presale`)}
        empty={
          <EmptyState
            icon={<Sparkles />}
            title={mode === 'label' ? t('presale.label.queueEmpty') : t('presale.empty')}
            description={t('presale.emptyBody')}
          />
        }
      />
      <ConfirmDialog
        open={!!rejecting}
        onOpenChange={(o) => !o && setRejecting(null)}
        title={t('presale.label.rejectTitle')}
        confirmLabel={t('presale.label.reject')}
        cancelLabel={t('common.cancel')}
        loading={decide.isPending}
        onConfirm={() =>
          rejecting && reason.trim().length >= 3
            ? decide.mutateAsync({ id: rejecting.id, decision: 'reject', reason: reason.trim() })
            : undefined
        }
      >
        <Field label={t('presale.label.rejectReason')}>
          <Textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            maxLength={500}
          />
        </Field>
      </ConfirmDialog>
    </>
  );
}
