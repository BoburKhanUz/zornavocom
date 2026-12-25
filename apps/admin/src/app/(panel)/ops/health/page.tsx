'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, HardDrive, MessageSquare, RotateCcw, Server } from 'lucide-react';
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  PageHeader,
  Skeleton,
  StatusBadge,
  cn,
  formatBytes,
  formatNumber,
  formatPercent,
  formatRelative,
  formatUzs,
  toast,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { useResource } from '@/lib/hooks';
import { opsApi } from '@/lib/api-ext/ops';
import { errorText } from '@/lib/api-ext/error-text';
import { useSession } from '@/components/session';
import type { Resources } from '@/lib/api';
import { AppVersionsCard } from './app-versions';
import { MaintenanceCard } from './maintenance';

type FailedJob = Resources['failedJobs'][number];

export default function HealthPage() {
  const { t, locale } = useT();
  const qc = useQueryClient();
  const { can } = useSession();
  const storage = useQuery({ queryKey: ['ops-storage'], queryFn: () => opsApi().storage() });
  const services = useResource('services');
  const queues = useResource('queues');
  const jobs = useResource('failedJobs');
  const sms = useResource('sms');
  const retry = async (ids: string[]) => {
    const prev = qc.getQueryData<FailedJob[]>(['res', 'failedJobs']);
    qc.setQueryData<FailedJob[]>(['res', 'failedJobs'], (l) =>
      l?.filter((j) => !ids.includes(j.id)),
    );
    try {
      await Promise.all(ids.map((id) => opsApi().retryJob(id)));
      toast.success(t('health.retried'));
      void qc.invalidateQueries({ queryKey: ['res', 'queues'] });
    } catch (e) {
      qc.setQueryData(['res', 'failedJobs'], prev);
      toast.error(errorText(e, t));
    }
  };
  const totalBytes = (storage.data ?? []).reduce((s, b) => s + b.bytes, 0);
  return (
    <>
      <PageHeader title={t('health.title')} description={t('health.subtitle')} />
      <Card className="mb-4">
        <CardHeader
          title={
            <span className="flex items-center gap-2">
              <Server className="size-4 text-fg-subtle" /> {t('health.services')}
            </span>
          }
        />
        <CardBody>
          {services.isLoading ? (
            <Skeleton className="h-24" />
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {services.data?.map((s) => (
                <li
                  key={s.name}
                  className={cn(
                    'flex items-center gap-3 rounded-lg border p-3',
                    s.status === 'healthy' || (s.status as string) === 'not_configured'
                      ? 'border-line'
                      : 'border-amber-400/40 bg-amber-500/[0.05]',
                  )}
                >
                  <span
                    className={cn(
                      'size-2.5 shrink-0 rounded-full',
                      s.status === 'healthy'
                        ? 'bg-emerald-400'
                        : (s.status as string) === 'not_configured'
                          ? 'bg-zinc-500'
                          : s.status === 'degraded'
                            ? 'bg-amber-400'
                            : 'bg-red-400',
                    )}
                    aria-hidden
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium text-fg">{s.name}</span>
                    <span className="block text-xs text-fg-subtle">
                      {t('health.latency')}: {s.latencyMs} ms · {t('health.uptime')}:{' '}
                      {formatPercent(s.uptime, locale, 2)}
                    </span>
                  </span>
                  <StatusBadge
                    status={s.status}
                    label={
                      (s.status as string) === 'not_configured'
                        ? t('xOps.health.notConfigured')
                        : undefined
                    }
                  />
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2 [&>*]:min-w-0">
        <Card>
          <CardHeader
            title={
              <span className="flex items-center gap-2">
                <Activity className="size-4 text-fg-subtle" /> {t('health.queues')}
              </span>
            }
          />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-fg-subtle">
                <tr>
                  <th className="px-5 py-2 font-medium">{t('health.queue')}</th>
                  <th className="px-3 py-2 text-right font-medium">{t('health.waiting')}</th>
                  <th className="px-3 py-2 text-right font-medium">{t('health.active')}</th>
                  <th className="px-3 py-2 text-right font-medium">{t('health.failed')}</th>
                  <th className="px-5 py-2 text-right font-medium">{t('health.workers')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line tabular">
                {queues.data?.map((q) => (
                  <tr key={q.name}>
                    <td className="px-5 py-2.5 font-mono text-xs text-fg">{q.name}</td>
                    <td className="px-3 py-2.5 text-right">{q.waiting}</td>
                    <td className="px-3 py-2.5 text-right">{q.active}</td>
                    <td
                      className={cn(
                        'px-3 py-2.5 text-right',
                        q.failed > 0 && 'font-semibold text-red-300',
                      )}
                    >
                      {q.failed}
                    </td>
                    <td className="px-5 py-2.5 text-right text-fg-muted">{q.workers}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        <Card>
          <CardHeader
            title={
              <span className="flex items-center gap-2">
                <MessageSquare className="size-4 text-fg-subtle" /> {t('health.sms')}
              </span>
            }
          />
          <ul className="divide-y divide-line">
            {sms.data?.map((s) => (
              <li key={s.provider} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
                <span className="w-28 font-medium capitalize text-fg">{s.provider}</span>
                <span className="flex-1 text-fg-muted">
                  {t('health.delivery')}:{' '}
                  <span
                    className={cn('tabular', s.deliveryRate < 0.97 ? 'text-amber-300' : 'text-fg')}
                  >
                    {formatPercent(s.deliveryRate, locale, 1)}
                  </span>{' '}
                  · {formatNumber(s.sent24h, locale)} {t('health.per24h')}
                </span>
                <span className="tabular text-fg">
                  {s.balanceUzs === null || s.balanceUzs === undefined
                    ? '—'
                    : formatUzs(s.balanceUzs, locale)}
                </span>
                <StatusBadge status={s.status} />
              </li>
            ))}
          </ul>
        </Card>
      </div>
      <Card className="mt-4">
        <CardHeader
          title={t('health.failedJobs')}
          action={
            !!jobs.data?.length &&
            can('ops.manage') && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => void retry(jobs.data!.map((j) => j.id))}
              >
                <RotateCcw /> {t('health.retryAll')} ({jobs.data.length})
              </Button>
            )
          }
        />
        {jobs.data?.length === 0 ? (
          <EmptyState title={t('common.noResults')} />
        ) : (
          <ul className="divide-y divide-line">
            {jobs.data?.map((j) => (
              <li key={j.id} className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-fg">{j.target}</p>
                  <p className="truncate font-mono text-xs text-red-300">{j.error}</p>
                  <p className="text-xs text-fg-subtle">
                    {j.queue} · {j.id} · {t('health.attempts')}: {j.attempts} ·{' '}
                    {formatRelative(j.failedAt, locale)}
                  </p>
                </div>
                {can('ops.manage') && (
                  <Button size="sm" variant="ghost" onClick={() => void retry([j.id])}>
                    <RotateCcw /> {t('health.retry')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card className="mt-4">
        <CardHeader
          title={
            <span className="flex items-center gap-2">
              <HardDrive className="size-4 text-fg-subtle" /> {t('health.storage')}
            </span>
          }
          description={storage.data ? formatBytes(totalBytes) : undefined}
        />
        <CardBody className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {storage.isLoading && <Skeleton className="h-20" />}
          {storage.data?.map((b) => (
            <div key={b.bucket} className="rounded-lg border border-line p-3">
              <p className="truncate font-mono text-xs text-fg-subtle">{b.bucket}</p>
              <p className="mt-1 text-lg font-semibold tabular text-fg">{formatBytes(b.bytes)}</p>
              <p className="text-xs text-fg-muted">
                {formatNumber(b.objects, locale)} · {t('xOps.health.objects').toLowerCase()}
                {b.costUsd !== null ? ` · $${b.costUsd.toFixed(2)}` : ''}
              </p>
            </div>
          ))}
        </CardBody>
      </Card>
      <MaintenanceCard />
      <AppVersionsCard />
    </>
  );
}
