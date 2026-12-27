'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, BarChart3, Minus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { usePageChrome } from '@/components/layout/page-chrome';
import { TrackList } from '@/components/track/track-list';
import { TrackListSkeleton } from '@/components/ui/skeletons';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { Tabs, tabPanelProps } from '@/components/ui/tabs';
import { api } from '@/lib/api';
import { useFlag } from '@/lib/listener-config';
import { CHART_PERIODS, type ChartPeriod } from '@/lib/api/schemas';
import { qk } from '@/lib/query-keys';
import { formatDate } from '@/lib/utils/format';

function Movement({ rank, previous }: { rank: number; previous: number | null }) {
  const t = useTranslations('charts');
  if (previous === null)
    return (
      <span className="rounded bg-accent/15 px-1 text-[9px] font-extrabold uppercase text-accent">
        {t('new')}
      </span>
    );
  const d = previous - rank;
  if (d > 0)
    return (
      <span className="inline-flex items-center text-emerald-400" title={t('up', { count: d })}>
        <ArrowUp className="size-3" aria-hidden />
        <span className="sr-only">{t('up', { count: d })}</span>
      </span>
    );
  if (d < 0)
    return (
      <span className="inline-flex items-center text-rose-400" title={t('down', { count: -d })}>
        <ArrowDown className="size-3" aria-hidden />
        <span className="sr-only">{t('down', { count: -d })}</span>
      </span>
    );
  return (
    <span className="text-fg-3" title={t('same')}>
      <Minus className="size-3" aria-hidden />
      <span className="sr-only">{t('same')}</span>
    </span>
  );
}

export function ChartsView() {
  const t = useTranslations('charts');
  const locale = useLocale();
  const tl = useTranslations('listener.charts');
  const tn = useTranslations('nav');
  const chartsOn = useFlag('listener.charts');
  const [period, setPeriod] = useState<ChartPeriod>('daily');
  const { data, isLoading, isError, refetch, isPlaceholderData } = useQuery({
    queryKey: qk.chart(period),
    queryFn: () => api.chart(period),
    placeholderData: keepPreviousData,
    enabled: chartsOn,
  });
  usePageChrome(t('title'));
  if (!chartsOn)
    return (
      <div className="px-4 pb-10 pt-2 md:px-6 lg:px-8">
        <EmptyState
          icon={BarChart3}
          title={tl('unavailable')}
          description={tl('unavailableHint')}
          action={{ label: tn('home'), href: '/' }}
        />
      </div>
    );
  return (
    <div className="px-4 pb-10 pt-2 md:px-6 lg:px-8">
      <div className="relative mb-6 overflow-hidden rounded-3xl bg-gradient-to-br from-accent/25 via-amber-700/10 to-transparent p-6 md:p-10">
        <h1 className="text-4xl font-black tracking-tight md:text-6xl">{t('title')}</h1>
        <p className="mt-2 max-w-lg text-fg-2">{t('subtitle')}</p>
        {data && (
          <p className="mt-4 text-xs text-fg-3">
            {t('updated', {
              date: formatDate(data.updatedAt, locale, {
                day: 'numeric',
                month: 'long',
                hour: '2-digit',
                minute: '2-digit',
              }),
            })}
          </p>
        )}
      </div>
      <Tabs
        idBase="charts"
        label={t('title')}
        value={period}
        onChange={setPeriod}
        items={CHART_PERIODS.map((p) => ({ value: p, label: t(p) }))}
      />
      <div
        {...tabPanelProps('charts', period)}
        className="-mx-2 mt-5 outline-none"
        aria-busy={isPlaceholderData}
      >
        {isError ? (
          <ErrorState onRetry={() => void refetch()} />
        ) : isLoading || !data ? (
          <TrackListSkeleton rows={10} />
        ) : data.items.length === 0 ? (
          <EmptyState icon={BarChart3} title={t('empty')} description={t('emptyHint')} />
        ) : (
          <div
            className={isPlaceholderData ? 'opacity-60 transition-opacity' : 'transition-opacity'}
          >
            <TrackList
              tracks={data.items.map((i) => i.track)}
              source="chart"
              contextId={`chart-${period}`}
              showHeader
              showPlays
              indexOnMobile
              label={t(period)}
              renderIndex={(tr) => {
                const item = data.items.find((x) => x.track.id === tr.id)!;
                return (
                  <span className="flex flex-col items-center leading-none">
                    <span className="font-bold text-fg">{item.rank}</span>
                    <Movement rank={item.rank} previous={item.previousRank} />
                  </span>
                );
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
