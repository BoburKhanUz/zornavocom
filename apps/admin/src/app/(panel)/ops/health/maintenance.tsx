'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BarChart3, DatabaseZap, RefreshCw, Search, Sparkles, Wrench } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  Select,
  Skeleton,
  StatusBadge,
  formatNumber,
  toast,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { useResource } from '@/lib/hooks';
import { gapsApi } from '@/lib/api-ext/gaps';
import { errorText } from '@/lib/api-ext/error-text';
import { useSession } from '@/components/session';

const ENTITIES = ['all', 'track', 'album', 'artist', 'playlist'] as const;
const PERIODS = ['daily', 'weekly', 'monthly'] as const;
type Job = 'reindex' | 'charts' | 'recs';

/**
 * Texnik xizmat: qidiruv indeksi holati va qayta indekslash, chartlarni qayta qurish, tavsiyalarni qayta hisoblash,
 * bitta navbat hisoblagichlari. Har bir tugma o'z API ruxsati bilan ko'rsatiladi (API ham tekshiradi, auditda qayd).
 */
export function MaintenanceCard() {
  const { t, locale } = useT();
  const { can } = useSession();
  const search = useQuery({
    queryKey: ['search-status'],
    queryFn: () => gapsApi().searchStatus(),
    enabled: can('catalog.read'),
  });
  const queues = useResource('queues');
  const [entity, setEntity] = useState<(typeof ENTITIES)[number]>('all');
  const [period, setPeriod] = useState<(typeof PERIODS)[number]>('daily');
  const [queue, setQueue] = useState('');
  const [confirm, setConfirm] = useState<Job | null>(null);
  const [busy, setBusy] = useState<Job | null>(null);
  const queueName = queue || queues.data?.[0]?.name || '';
  const one = useQuery({
    queryKey: ['queue-one', queueName],
    queryFn: () => gapsApi().queue(queueName),
    enabled: !!queueName && can('ops.view'),
    refetchInterval: 5000,
  });
  const run = async (job: Job) => {
    setBusy(job);
    try {
      if (job === 'reindex') await gapsApi().reindexSearch(entity === 'all' ? undefined : entity);
      else if (job === 'charts') await gapsApi().rebuildCharts(period);
      else await gapsApi().recomputeRecommendations();
      toast.success(t(`xGaps.ops.${job}Started`));
    } catch (e) {
      toast.error(errorText(e, t));
    } finally {
      setBusy(null);
      setConfirm(null);
    }
  };
  const s = search.data;
  return (
    <Card className="mt-4">
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            <Wrench className="size-4 text-fg-subtle" /> {t('xGaps.ops.title')}
          </span>
        }
        description={t('xGaps.ops.subtitle')}
      />
      <CardBody className="grid gap-4 lg:grid-cols-2">
        {can('catalog.read') && (
          <section className="flex flex-col gap-3 rounded-xl border border-line p-4">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-fg">
              <Search className="size-4 text-fg-subtle" /> {t('xGaps.ops.search')}
            </h3>
            {!s ? (
              <Skeleton className="h-6 w-40" />
            ) : (
              <p className="flex flex-wrap items-center gap-2 text-sm">
                <StatusBadge status={!s.enabled ? 'inactive' : s.healthy ? 'healthy' : 'down'} />
                {s.enabled && <span className="font-mono text-xs text-fg-subtle">{s.prefix}</span>}
                {!s.enabled && (
                  <span className="text-fg-subtle">{t('xGaps.ops.searchDisabled')}</span>
                )}
              </p>
            )}
            {can('catalog.write') && (
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  size="sm"
                  value={entity}
                  onValueChange={(v) => setEntity(v as typeof entity)}
                  aria-label={t('xGaps.ops.entity')}
                  options={ENTITIES.map((e) => ({ value: e, label: t(`xGaps.ops.entities.${e}`) }))}
                />
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!s?.enabled || !s.healthy}
                  loading={busy === 'reindex'}
                  onClick={() => setConfirm('reindex')}
                >
                  <DatabaseZap /> {t('xGaps.ops.reindex')}
                </Button>
              </div>
            )}
          </section>
        )}
        {can('editorial.manage') && (
          <section className="flex flex-col gap-3 rounded-xl border border-line p-4">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-fg">
              <BarChart3 className="size-4 text-fg-subtle" /> {t('xGaps.ops.charts')}
            </h3>
            <p className="text-sm text-fg-muted">{t('xGaps.ops.chartsHint')}</p>
            <div className="flex flex-wrap items-center gap-2">
              <Select
                size="sm"
                value={period}
                onValueChange={(v) => setPeriod(v as typeof period)}
                aria-label={t('xGaps.ops.period')}
                options={PERIODS.map((p) => ({ value: p, label: t(`xGaps.ops.periods.${p}`) }))}
              />
              <Button
                size="sm"
                variant="secondary"
                loading={busy === 'charts'}
                onClick={() => setConfirm('charts')}
              >
                <RefreshCw /> {t('xGaps.ops.rebuild')}
              </Button>
            </div>
          </section>
        )}
        {can('ops.manage') && (
          <section className="flex flex-col gap-3 rounded-xl border border-line p-4">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-fg">
              <Sparkles className="size-4 text-fg-subtle" /> {t('xGaps.ops.recs')}
            </h3>
            <p className="text-sm text-fg-muted">{t('xGaps.ops.recsHint')}</p>
            <div>
              <Button
                size="sm"
                variant="secondary"
                loading={busy === 'recs'}
                onClick={() => setConfirm('recs')}
              >
                <RefreshCw /> {t('xGaps.ops.recompute')}
              </Button>
            </div>
          </section>
        )}
        {can('ops.view') && (
          <section className="flex flex-col gap-3 rounded-xl border border-line p-4">
            <h3 className="text-sm font-semibold text-fg">{t('xGaps.ops.queue')}</h3>
            <Select
              size="sm"
              value={queueName}
              onValueChange={setQueue}
              aria-label={t('xGaps.ops.queue')}
              options={(queues.data ?? []).map((q) => ({ value: q.name, label: q.name }))}
            />
            {one.data ? (
              <p className="flex flex-wrap gap-2 text-sm">
                {(['waiting', 'active', 'delayed', 'failed', 'completed'] as const).map((k) => (
                  <Badge
                    key={k}
                    tone={k === 'failed' && one.data!.failed > 0 ? 'danger' : 'neutral'}
                  >
                    {t(`xGaps.ops.counters.${k}`)}: {formatNumber(one.data![k] ?? 0, locale)}
                  </Badge>
                ))}
              </p>
            ) : (
              <Skeleton className="h-6" />
            )}
          </section>
        )}
      </CardBody>
      <ConfirmDialog
        open={!!confirm}
        onOpenChange={(o) => !o && setConfirm(null)}
        danger={false}
        title={confirm ? t(`xGaps.ops.${confirm}Confirm`) : ''}
        description={t('xGaps.ops.confirmHint')}
        confirmLabel={t('xGaps.ops.run')}
        cancelLabel={t('common.cancel')}
        loading={busy !== null}
        onConfirm={() => confirm && void run(confirm)}
      />
    </Card>
  );
}
