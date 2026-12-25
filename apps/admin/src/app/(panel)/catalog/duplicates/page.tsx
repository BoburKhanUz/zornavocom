'use client';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Copy, Fingerprint, GitMerge, X } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardBody,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  PageHeader,
  Skeleton,
  cn,
  formatCompact,
  formatDuration,
  formatPercent,
  toast,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { ManualMergeCard } from './manual-merge';
import { getApi } from '@/lib/api';
import { useResource } from '@/lib/hooks';
import { useSession } from '@/components/session';
import type { CatalogTrack, DuplicatePair } from '@/lib/mock-data';

function TrackSide({
  track,
  primary,
  onPick,
  label,
}: {
  track: CatalogTrack;
  primary: boolean;
  onPick: () => void;
  label: string;
}) {
  const { t, locale } = useT();
  return (
    <button
      type="button"
      onClick={onPick}
      aria-pressed={primary}
      className={cn(
        'flex min-w-0 flex-1 flex-col gap-1 rounded-lg border p-4 text-left transition-colors',
        primary ? 'border-accent bg-accent/[0.06]' : 'border-line-strong hover:border-white/25',
      )}
    >
      <span className="flex items-center gap-2">
        {primary ? (
          <Badge tone="accent">{t('duplicates.primary')}</Badge>
        ) : (
          <span className="text-xs text-fg-subtle">{label}</span>
        )}
      </span>
      <span className="truncate font-semibold text-fg">{track.title}</span>
      <span className="truncate text-sm text-fg-muted">
        {track.artist} · {track.album}
      </span>
      <span className="mt-1 flex flex-wrap gap-x-3 text-xs text-fg-subtle">
        <span className="font-mono">{track.isrc}</span>
        <span>{formatDuration(track.durationSec)}</span>
        <span>
          {formatCompact(track.streams, locale)} {t('cols.streams').toLowerCase()}
        </span>
      </span>
    </button>
  );
}

export default function DuplicatesPage() {
  const { t, locale } = useT();
  const { can } = useSession();
  const api = getApi();
  const qc = useQueryClient();
  const q = useResource('duplicates');
  const [primary, setPrimary] = useState<Record<string, 'a' | 'b'>>({});
  const [merging, setMerging] = useState<DuplicatePair | null>(null);
  const drop = (id: string) => {
    const prev = qc.getQueryData<DuplicatePair[]>(['res', 'duplicates']);
    qc.setQueryData<DuplicatePair[]>(['res', 'duplicates'], (l) => l?.filter((d) => d.id !== id));
    return prev;
  };
  return (
    <>
      <PageHeader title={t('duplicates.title')} description={t('duplicates.subtitle')} />
      <div className="flex max-w-5xl flex-col gap-3">
        {q.isLoading && <Skeleton className="h-40 rounded-xl" />}
        {q.isError && <ErrorState onRetry={() => q.refetch()} />}
        {q.data?.length === 0 && (
          <Card>
            <EmptyState icon={<Copy />} title={t('duplicates.empty')} />
          </Card>
        )}
        {q.data?.map((d) => {
          const p = primary[d.id] ?? (d.a.streams >= d.b.streams ? 'a' : 'b');
          return (
            <Card key={d.id}>
              <CardBody className="flex flex-col gap-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={d.similarity > 0.9 ? 'danger' : 'warning'}>
                    {t('duplicates.similarity')}: {formatPercent(d.similarity, locale, 0)}
                  </Badge>
                  <Badge>
                    {d.reason === 'fingerprint' ? (
                      <>
                        <Fingerprint className="size-3" /> {t('duplicates.fingerprint')}
                      </>
                    ) : (
                      t('duplicates.metadata')
                    )}
                  </Badge>
                </div>
                <div className="flex flex-col gap-3 md:flex-row">
                  <TrackSide
                    track={d.a}
                    primary={p === 'a'}
                    onPick={() => setPrimary((s) => ({ ...s, [d.id]: 'a' }))}
                    label={t('duplicates.keep')}
                  />
                  <TrackSide
                    track={d.b}
                    primary={p === 'b'}
                    onPick={() => setPrimary((s) => ({ ...s, [d.id]: 'b' }))}
                    label={t('duplicates.keep')}
                  />
                </div>
                {can('catalog.merge') && (
                  <div className="flex flex-wrap justify-end gap-2">
                    <Button
                      variant="ghost"
                      onClick={() => {
                        const prev = drop(d.id);
                        toast.success(t('duplicates.dismissed'), {
                          action: {
                            label: t('common.undo'),
                            onClick: () => qc.setQueryData(['res', 'duplicates'], prev),
                          },
                        });
                        void api.action('duplicates.dismiss', { target: d.id });
                      }}
                    >
                      <X /> {t('duplicates.notDuplicate')}
                    </Button>
                    <Button onClick={() => setMerging(d)}>
                      <GitMerge /> {t('duplicates.merge')}
                    </Button>
                  </div>
                )}
              </CardBody>
            </Card>
          );
        })}
      </div>
      <ConfirmDialog
        open={!!merging}
        onOpenChange={(o) => !o && setMerging(null)}
        title={t('duplicates.mergeConfirm')}
        description={t('duplicates.mergeBody')}
        confirmLabel={t('duplicates.merge')}
        cancelLabel={t('common.cancel')}
        onConfirm={async () => {
          if (!merging) return;
          await api.action('duplicates.merge', {
            target: merging.id,
            primary: primary[merging.id] ?? 'a',
          });
          drop(merging.id);
          setMerging(null);
          toast.success(t('duplicates.merged'));
        }}
      />
      <ManualMergeCard />
    </>
  );
}
