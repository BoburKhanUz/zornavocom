'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, Users } from 'lucide-react';
import type { LabelArtistRevenueRow } from '@zornavo/shared';
import {
  Avatar,
  Button,
  DataTable,
  EmptyState,
  Select,
  downloadCsv,
  formatDate,
  formatNumber,
  formatUzs,
  type Column,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { getApi } from '@/lib/api';
import { rosterArtistHref } from '@/lib/roster';

const ALL = 'all';

/** Leybl "Daromad" sahifasi: san'atkorlar kesimida royalti (umumiy, leybl va san'atkor ulushi) + davr filtri, CSV. */
export function LabelArtistRevenueCard() {
  const { t, locale } = useT();
  const api = getApi();
  const [period, setPeriod] = useState<string>(ALL);
  const q = useQuery({
    queryKey: ['label-artist-revenue', period],
    queryFn: () => api.labelArtistRevenue(period === ALL ? {} : { period }),
  });
  const periodLabel = (p: string) =>
    formatDate(`${p}-01`, locale, { month: 'long', year: 'numeric' });
  const uzs = (v: number) => formatUzs(v, locale);
  const columns: Column<LabelArtistRevenueRow>[] = [
    {
      id: 'artist',
      header: t('revenueByArtist.artist'),
      primary: true,
      sortValue: (r) => r.artistName,
      cell: (r) => (
        <Link
          href={rosterArtistHref(r.artistId)}
          className="flex min-w-0 items-center gap-2 font-medium text-fg hover:text-accent"
        >
          <Avatar name={r.artistName} size={28} />
          <span className="truncate">{r.artistName}</span>
        </Link>
      ),
    },
    {
      id: 'streams',
      header: t('revenueByArtist.streams'),
      align: 'right',
      sortValue: (r) => r.countedStreams,
      cell: (r) => formatNumber(r.countedStreams, locale),
      hideOnMobile: true,
    },
    {
      id: 'gross',
      header: t('revenueByArtist.gross'),
      align: 'right',
      sortValue: (r) => r.grossUzs,
      cell: (r) => <span className="font-semibold text-fg">{uzs(r.grossUzs)}</span>,
    },
    {
      id: 'label',
      header: t('revenueByArtist.labelShare'),
      align: 'right',
      sortValue: (r) => r.labelShareUzs,
      cell: (r) => uzs(r.labelShareUzs),
    },
    {
      id: 'artistShare',
      header: t('revenueByArtist.artistShare'),
      align: 'right',
      sortValue: (r) => r.artistShareUzs,
      cell: (r) => uzs(r.artistShareUzs),
    },
  ];
  const d = q.data;
  return (
    <section id="by-artist" aria-labelledby="by-artist-title" className="mt-6 scroll-mt-20">
      <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 id="by-artist-title" className="text-base font-semibold text-fg">
            {t('revenueByArtist.title')}
          </h2>
          <p className="text-sm text-fg-muted">{t('revenueByArtist.hint')}</p>
        </div>
        <div className="flex items-center gap-2">
          <Select
            aria-label={t('revenueByArtist.period')}
            value={period}
            onValueChange={setPeriod}
            className="w-52"
            options={[
              { value: ALL, label: t('revenueByArtist.allPeriods') },
              ...(d?.periods ?? []).map((p) => ({ value: p, label: periodLabel(p) })),
            ]}
          />
          <Button
            variant="secondary"
            size="sm"
            disabled={!d?.rows.length}
            onClick={() =>
              downloadCsv(`zornavo-label-revenue-${period}.csv`, [
                [
                  'period',
                  'artist',
                  'counted_streams',
                  'gross_uzs',
                  'label_share_uzs',
                  'artist_share_uzs',
                ],
                ...(d?.rows ?? []).map((r) => [
                  period,
                  r.artistName,
                  r.countedStreams,
                  r.grossUzs,
                  r.labelShareUzs,
                  r.artistShareUzs,
                ]),
              ])
            }
          >
            <Download /> {t('common.exportCsv')}
          </Button>
        </div>
      </div>
      <DataTable
        label={t('revenueByArtist.title')}
        rows={d?.rows}
        loading={q.isLoading}
        error={q.error}
        onRetry={() => q.refetch()}
        columns={columns}
        getRowId={(r) => r.artistId}
        initialSort={{ id: 'gross', dir: 'desc' }}
        empty={<EmptyState icon={<Users />} title={t('revenueByArtist.empty')} />}
      />
      {d && d.rows.length > 0 && (
        <dl
          className="mt-2 grid grid-cols-2 gap-3 rounded-lg border border-line px-4 py-3 text-sm sm:grid-cols-4"
          data-testid="label-revenue-totals"
        >
          <div>
            <dt className="text-fg-subtle">
              {t('revenueByArtist.total')} · {t('revenueByArtist.streams')}
            </dt>
            <dd className="font-medium tabular-nums text-fg">
              {formatNumber(d.totals.countedStreams, locale)}
            </dd>
          </div>
          <div>
            <dt className="text-fg-subtle">{t('revenueByArtist.gross')}</dt>
            <dd className="font-semibold tabular-nums text-fg">{uzs(d.totals.grossUzs)}</dd>
          </div>
          <div>
            <dt className="text-fg-subtle">{t('revenueByArtist.labelShare')}</dt>
            <dd className="font-medium tabular-nums text-fg">{uzs(d.totals.labelShareUzs)}</dd>
          </div>
          <div>
            <dt className="text-fg-subtle">{t('revenueByArtist.artistShare')}</dt>
            <dd className="font-medium tabular-nums text-fg">{uzs(d.totals.artistShareUzs)}</dd>
          </div>
        </dl>
      )}
    </section>
  );
}
