'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { DASHBOARD_SUMMARY_KEY } from '@/lib/pending-counts';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Disc3,
  Keyboard,
  MessageSquare,
  Music,
  ShieldCheck,
  UserCircle2,
  Video,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import { ModerationFeatured } from '@/components/moderation-featured';
import { REJECTION_REASONS, type ModerationItem, type RejectionReason } from '@zornavo/shared';
import {
  AudioPreview,
  VideoPreview,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  Checkbox,
  Dialog,
  DialogContent,
  EmptyState,
  ErrorState,
  Field,
  Kbd,
  PageHeader,
  Segmented,
  Skeleton,
  Textarea,
  cn,
  formatDuration,
  formatRelative,
  synthDemoSong,
  toast,
  useHotkeys,
  useMediaQuery,
  type AudioPreviewHandle,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { demoClipUrl } from '@/lib/demo-clip';
import { getApi } from '@/lib/api';
import { useResource } from '@/lib/hooks';
import { ItemActivityCard } from './item-activity';
import { moderationTypeLabel } from '@/lib/moderation-labels';

const TYPE_ICON = {
  track: Music,
  album: Disc3,
  video: Video,
  comment: MessageSquare,
  profile: UserCircle2,
} as const;
type Filter = 'all' | ModerationItem['type'];

function Checks({ item }: { item: ModerationItem }) {
  const { t } = useT();
  return (
    <ul className="flex flex-col gap-2">
      {item.checks.map((c) => (
        <li key={c.code} className="flex items-start gap-2.5 text-sm">
          {c.status === 'pass' ? (
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-400" aria-label="OK" />
          ) : c.status === 'warn' ? (
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-300" aria-label="!" />
          ) : (
            <XCircle className="mt-0.5 size-4 shrink-0 text-red-400" aria-label="×" />
          )}
          <span className="min-w-0">
            <span className="font-medium text-fg">{c.code}</span>{' '}
            <span className="text-fg-muted">— {c.detail}</span>
          </span>
        </li>
      ))}
      {item.autoApproveEligible && (
        <li className="mt-1">
          <Badge tone="success">
            <Zap className="size-3" /> {t('moderation.autoApprove')}
          </Badge>
        </li>
      )}
    </ul>
  );
}

function Diff({ item }: { item: ModerationItem }) {
  const { t } = useT();
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs uppercase tracking-wide text-fg-subtle">
            <th className="py-2 pr-3 font-medium">{t('history.field')}</th>
            <th className="py-2 pr-3 font-medium">{t('moderation.before')}</th>
            <th className="py-2 font-medium">{t('moderation.after')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {item.diff.map((d) => (
            <tr key={d.field}>
              <td className="py-2 pr-3 font-mono text-xs text-fg-muted">{d.field}</td>
              <td className="py-2 pr-3">
                {d.before === null ? (
                  <span className="text-fg-subtle">—</span>
                ) : (
                  <span
                    className={cn(
                      d.before !== d.after &&
                        'rounded bg-red-500/10 px-1 text-red-300 line-through decoration-red-400/60',
                    )}
                  >
                    {d.before}
                  </span>
                )}
              </td>
              <td className="py-2">
                {d.after === null ? (
                  <span className="text-fg-subtle">{t('moderation.removed')}</span>
                ) : (
                  <span
                    className={cn(
                      d.before !== d.after && 'rounded bg-emerald-500/10 px-1 text-emerald-300',
                    )}
                  >
                    {d.after}
                  </span>
                )}
                {d.before === null && d.after !== null && (
                  <span className="ml-1.5 text-[11px] text-fg-subtle">
                    {t('moderation.newField')}
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function ModerationPage() {
  const { t, locale } = useT();
  const api = getApi();
  const qc = useQueryClient();
  const q = useResource('moderation');
  const [filter, setFilter] = useState<Filter>('all');
  const [activeId, setActiveId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [rejectFor, setRejectFor] = useState<string[] | null>(null);
  const [reason, setReason] = useState<RejectionReason | null>(null);
  const [note, setNote] = useState('');
  const [src, setSrc] = useState<string | null>(null);
  const player = useRef<AudioPreviewHandle>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const isDesktop = useMediaQuery('(min-width: 1024px)');

  const items = useMemo(
    () => (q.data ?? []).filter((m) => filter === 'all' || m.type === filter),
    [q.data, filter],
  );
  const active = items.find((m) => m.id === activeId) ?? items[0] ?? null;
  const idx = active ? items.indexOf(active) : -1;

  useEffect(() => {
    if (!active?.audioUrl && !active?.videoUrl) return setSrc(null);
    // Haqiqiy API: har tanlovda yangi qisqa muddatli imzolangan havola (ro'yxatdagisi eskirgan bo'lishi mumkin).
    if (api.previewUrl) {
      let cancelled = false;
      setSrc(null);
      void api.previewUrl(active.id).then((u) => {
        if (!cancelled) setSrc(u);
      });
      return () => {
        cancelled = true;
      };
    }
    // Mock rejim: sintetik namuna
    if (active.videoUrl) return setSrc(demoClipUrl());
    const url = URL.createObjectURL(
      synthDemoSong(40, active.id.length + Number(active.id.slice(-2))),
    );
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [active?.id, active?.audioUrl, active?.videoUrl, api]);
  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-id="${active?.id}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [active?.id]);

  const remove = (ids: string[]) =>
    qc.setQueryData<ModerationItem[]>(['res', 'moderation'], (l) =>
      l?.filter((m) => !ids.includes(m.id)),
    );
  const decide = async (
    ids: string[],
    decision: 'approve' | 'reject',
    r?: RejectionReason,
    n?: string,
  ) => {
    const snapshot = qc.getQueryData<ModerationItem[]>(['res', 'moderation']) ?? [];
    const nextActive = items[idx + 1]?.id ?? items[idx - 1]?.id ?? null;
    remove(ids);
    setSelected(new Set());
    setActiveId(nextActive);
    let undone = false;
    const label = decision === 'approve' ? t('moderation.approved') : t('moderation.rejected');
    toast.success(
      ids.length > 1
        ? t('moderation.bulkDone', { count: ids.length, action: label.toLowerCase() })
        : label,
      {
        duration: 5000,
        action: {
          label: t('common.undo'),
          onClick: () => {
            undone = true;
            qc.setQueryData(['res', 'moderation'], snapshot);
          },
        },
      },
    );
    // Undo oynasi tugagach API'ga yuboriladi
    setTimeout(() => {
      if (!undone)
        void api
          .action('moderation.decide', { itemIds: ids, decision, reason: r, note: n })
          .then(() => qc.invalidateQueries({ queryKey: DASHBOARD_SUMMARY_KEY }))
          .catch(() => {
            qc.setQueryData(['res', 'moderation'], snapshot);
            toast.error(t('common.error'));
          });
    }, 5000);
  };
  const openReject = (ids: string[]) => {
    setRejectFor(ids);
    setReason(null);
    setNote('');
  };
  const move = (d: number) => {
    const n = items[Math.min(items.length - 1, Math.max(0, idx + d))];
    if (n) setActiveId(n.id);
  };
  useHotkeys(
    {
      a: () => active && void decide([active.id], 'approve'),
      r: () => active && openReject([active.id]),
      j: () => move(1),
      k: () => move(-1),
      arrowdown: (e) => {
        e.preventDefault();
        move(1);
      },
      arrowup: (e) => {
        e.preventDefault();
        move(-1);
      },
      ' ': (e) => {
        e.preventDefault();
        player.current?.toggle();
      },
    },
    !!items.length,
  );

  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const counts = (q.data ?? []).reduce<Record<string, number>>(
    (acc, m) => ({ ...acc, [m.type]: (acc[m.type] ?? 0) + 1 }),
    {},
  );

  return (
    <>
      <PageHeader title={t('moderation.title')} description={t('moderation.subtitle')} />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Segmented
          label={t('common.filter')}
          value={filter}
          onChange={(v) => {
            setFilter(v);
            setActiveId(null);
          }}
          options={[
            { value: 'all', label: `${t('moderation.all')} (${q.data?.length ?? 0})` },
            ...(['track', 'album', 'video', 'profile', 'comment'] as const).map((k) => ({
              value: k,
              label: `${t(`moderation.types.${k}`)} (${counts[k] ?? 0})`,
            })),
          ]}
        />
        <p className="hidden items-center gap-2 text-xs text-fg-subtle xl:flex">
          <Keyboard className="size-4" /> <Kbd>A</Kbd> {t('moderation.approve')} <Kbd>R</Kbd>{' '}
          {t('moderation.reject')} <Kbd>J</Kbd>/<Kbd>K</Kbd> <Kbd>Space</Kbd>
        </p>
      </div>
      {selected.size > 0 && (
        <div
          className="sticky top-20 z-10 mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-accent/30 bg-bg-overlay p-2 pl-4 shadow-lg"
          role="toolbar"
          aria-label={t('moderation.selectedCount', { count: selected.size })}
        >
          <span className="mr-auto text-sm font-medium text-fg">
            {t('moderation.selectedCount', { count: selected.size })}
          </span>
          <Button size="sm" onClick={() => void decide([...selected], 'approve')}>
            <Check /> {t('moderation.bulkApprove')}
          </Button>
          <Button size="sm" variant="danger" onClick={() => openReject([...selected])}>
            <X /> {t('moderation.bulkReject')}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
            {t('common.clearSelection')}
          </Button>
        </div>
      )}
      {q.isError ? (
        <ErrorState onRetry={() => q.refetch()} />
      ) : q.isLoading ? (
        <div className="grid gap-4 lg:grid-cols-[360px_1fr]">
          <Skeleton className="h-[560px] rounded-xl" />
          <Skeleton className="h-[560px] rounded-xl" />
        </div>
      ) : !items.length ? (
        <Card>
          <EmptyState
            icon={<ShieldCheck />}
            title={t('moderation.queueEmpty')}
            description={t('moderation.queueEmptyBody')}
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(300px,380px)_minmax(0,1fr)]">
          <Card className="overflow-hidden lg:sticky lg:top-24 lg:self-start">
            <ul
              ref={listRef}
              className="max-h-[40vh] divide-y divide-line overflow-y-auto lg:max-h-[calc(100dvh-260px)]"
              aria-label={t('moderation.listLabel')}
            >
              {items.map((m) => {
                const Icon = TYPE_ICON[m.type];
                const on = m.id === active?.id;
                return (
                  <li
                    key={m.id}
                    data-id={m.id}
                    className={cn(
                      'relative flex items-center gap-3 px-3 py-2.5',
                      on ? 'bg-accent/[0.07]' : 'hover:bg-white/[0.03]',
                    )}
                  >
                    {on && (
                      <span className="absolute inset-y-0 left-0 w-0.5 bg-accent" aria-hidden />
                    )}
                    <Checkbox
                      checked={selected.has(m.id)}
                      onCheckedChange={() => toggle(m.id)}
                      aria-label={`${t('common.selectRow')}: ${m.title}`}
                    />
                    <button
                      type="button"
                      onClick={() => setActiveId(m.id)}
                      aria-current={on ? 'true' : undefined}
                      className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-md text-left"
                    >
                      <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-white/10 to-white/[0.02] text-fg-subtle">
                        <Icon className="size-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-medium text-fg">{m.title}</span>
                          {m.explicit && (
                            <Badge tone="neutral" className="px-1 py-0 text-[10px]">
                              E
                            </Badge>
                          )}
                        </span>
                        <span className="block truncate text-xs text-fg-subtle">
                          {moderationTypeLabel(m, t)} · {m.subtitle} ·{' '}
                          {formatRelative(m.submittedAt, locale)}
                        </span>
                      </span>
                      {m.priority === 'high' && (
                        <span
                          className="size-2 shrink-0 rounded-full bg-red-400"
                          aria-label={t('status.high')}
                        />
                      )}
                      {m.checks.some((c) => c.status === 'fail') && (
                        <XCircle className="size-4 shrink-0 text-red-400" aria-hidden />
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </Card>
          {active && (
            <div className="flex min-w-0 flex-col gap-4 pb-20 lg:pb-0">
              <Card>
                <CardBody className="flex flex-col gap-5">
                  {/* lg–xl oralig'ida (1024–1279px) ustun tor — muqova va tugmalar ustma-ust, toshib ketmaydi. */}
                  <div className="flex flex-col gap-4 sm:flex-row lg:flex-col xl:flex-row">
                    <div
                      className="flex aspect-square w-full shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-amber-500/30 via-orange-700/20 to-bg-overlay sm:w-40"
                      role="img"
                      aria-label={t('moderation.noCover')}
                    >
                      {(() => {
                        const Icon = TYPE_ICON[active.type];
                        return <Icon className="size-10 text-white/40" />;
                      })()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge>{moderationTypeLabel(active, t)}</Badge>
                        {active.explicit && (
                          <Badge tone="warning">{t('moderation.explicit')}</Badge>
                        )}
                        {active.priority === 'high' && (
                          <Badge tone="danger" dot>
                            {t('status.high')}
                          </Badge>
                        )}
                      </div>
                      <h2 className="mt-2 break-words text-2xl font-bold tracking-tight text-fg">
                        {active.title}
                      </h2>
                      <p className="text-fg-muted">
                        {active.subtitle}
                        {active.durationSec ? ` · ${formatDuration(active.durationSec)}` : ''}
                      </p>
                      <p className="mt-1 text-xs text-fg-subtle">
                        {t('moderation.submittedBy')}: {active.submittedBy}
                        {active.submittedByUser && active.submittedByUser !== active.submittedBy
                          ? ` (${active.submittedByUser})`
                          : ''}{' '}
                        · {formatRelative(active.submittedAt, locale)}
                      </p>
                      <div className="mt-4 hidden flex-wrap gap-2 lg:flex">
                        <Button onClick={() => void decide([active.id], 'approve')}>
                          <Check /> {t('moderation.approve')}{' '}
                          <Kbd className="ml-1 border-black/20 bg-black/10 text-accent-fg">A</Kbd>
                        </Button>
                        <Button variant="danger" onClick={() => openReject([active.id])}>
                          <X /> {t('moderation.reject')} <Kbd className="ml-1">R</Kbd>
                        </Button>
                      </div>
                    </div>
                  </div>
                  {active.audioUrl && (
                    <AudioPreview
                      ref={player}
                      src={src}
                      label={active.title}
                      playLabel={t('moderation.play')}
                      pauseLabel={t('moderation.pause')}
                      bars={isDesktop ? 140 : 70}
                    />
                  )}
                  {active.videoUrl && (
                    <VideoPreview
                      key={active.id}
                      src={src}
                      label={active.title}
                      errorLabel={t('xGaps.media.watchFailed')}
                    />
                  )}
                  {active.videoUrl === null && (
                    <p className="text-sm text-fg-subtle">{t('xGaps.media.watchNotReady')}</p>
                  )}
                  <ModerationFeatured item={active} />
                  {active.body && (
                    <blockquote className="whitespace-pre-wrap break-words rounded-lg border-l-2 border-line-strong bg-white/[0.03] px-4 py-3 text-sm text-fg-muted">
                      {active.body}
                    </blockquote>
                  )}
                </CardBody>
              </Card>
              <div className="grid gap-4 2xl:grid-cols-2">
                <Card>
                  <CardHeader title={t('moderation.checks')} />
                  <CardBody>
                    <Checks item={active} />
                  </CardBody>
                </Card>
                <Card>
                  <CardHeader title={t('moderation.diff')} />
                  <CardBody>
                    <Diff item={active} />
                  </CardBody>
                </Card>
              </div>
              <ItemActivityCard
                itemId={active.id}
                assignedTo={(active as { assignedTo?: string | null }).assignedTo}
                lockedUntil={(active as { lockedUntil?: string | null }).lockedUntil}
              />
            </div>
          )}
        </div>
      )}
      {active && (
        <div className="fixed inset-x-0 bottom-0 z-20 flex gap-2 border-t border-line bg-bg/95 p-3 backdrop-blur lg:hidden">
          <Button className="flex-1" size="lg" onClick={() => void decide([active.id], 'approve')}>
            <Check /> {t('moderation.approve')}
          </Button>
          <Button
            className="flex-1"
            size="lg"
            variant="danger"
            onClick={() => openReject([active.id])}
          >
            <X /> {t('moderation.reject')}
          </Button>
        </div>
      )}
      <Dialog open={!!rejectFor} onOpenChange={(o) => !o && setRejectFor(null)}>
        <DialogContent
          title={
            rejectFor && rejectFor.length > 1
              ? `${t('moderation.bulkReject')} (${rejectFor.length})`
              : t('moderation.reasonTitle')
          }
          description={t('moderation.reasonHint')}
          closeLabel={t('common.close')}
          footer={
            <>
              <Button variant="secondary" onClick={() => setRejectFor(null)}>
                {t('common.cancel')}
              </Button>
              <Button
                variant="danger"
                disabled={!reason || (reason === 'other' && !note.trim())}
                onClick={() => {
                  if (rejectFor && reason)
                    void decide(rejectFor, 'reject', reason, note.trim() || undefined);
                  setRejectFor(null);
                }}
              >
                <X /> {t('moderation.reject')}
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-4">
            <div
              role="radiogroup"
              aria-label={t('moderation.reasonTitle')}
              className="grid gap-2 sm:grid-cols-2"
            >
              {REJECTION_REASONS.map((r, i) => (
                <button
                  key={r}
                  type="button"
                  role="radio"
                  aria-checked={reason === r}
                  onClick={() => setReason(r)}
                  className={cn(
                    'flex min-h-11 items-center gap-2 rounded-lg border px-3 text-left text-sm',
                    reason === r
                      ? 'border-red-400/60 bg-red-500/10 text-fg'
                      : 'border-line-strong text-fg-muted hover:border-white/25',
                  )}
                >
                  <Kbd className="shrink-0">{(i + 1) % 10}</Kbd> {t(`moderation.reasons.${r}`)}
                </button>
              ))}
            </div>
            <Field
              label={t('moderation.note')}
              optionalLabel={reason === 'other' ? undefined : t('common.optional')}
            >
              <Textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={t('moderation.notePlaceholder')}
                rows={3}
                maxLength={1000}
              />
            </Field>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
