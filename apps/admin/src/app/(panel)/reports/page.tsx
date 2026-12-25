'use client';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, EyeOff, Flag, X } from 'lucide-react';
import type { AdminReport } from '@zornavo/shared';
import {
  Badge,
  Button,
  Callout,
  Card,
  CardBody,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  PageHeader,
  Select,
  Skeleton,
  StatusBadge,
  Textarea,
  formatDateTime,
  formatRelative,
  toast,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { errorText } from '@/lib/api-ext/error-text';
import { reportsApi, type ReportDecision, type ReportStatusFilter } from '@/lib/api-ext/reports';
import { useSession } from '@/components/session';

const STATUSES: ReportStatusFilter[] = ['active', 'resolved', 'dismissed'];
const TYPES = ['track', 'album', 'playlist', 'artist', 'user', 'comment'] as const;
type TargetType = (typeof TYPES)[number];
type Reason = keyof typeof import('@/messages/ext/reports').reportsUz.reasons;

function ReportCard({
  r,
  canAct,
  onDecide,
}: {
  r: AdminReport;
  canAct: boolean;
  onDecide: (r: AdminReport, d: ReportDecision) => void;
}) {
  const { t, locale } = useT();
  const type = r.targetType as TargetType;
  const removable = type === 'comment' || type === 'playlist';
  const closed = r.status === 'resolved' || r.status === 'dismissed';
  return (
    <Card data-testid="report-card">
      <CardBody className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="purple">{t(`xReports.types.${type}`)}</Badge>
          <Badge
            tone={
              r.reason === 'copyright' || r.reason === 'hate' || r.reason === 'violence'
                ? 'danger'
                : 'warning'
            }
          >
            {t(`xReports.reasons.${r.reason as Reason}`)}
          </Badge>
          {r.openCount > 1 && (
            <Badge tone="danger" dot>
              {t('xReports.openCount', { count: r.openCount })}
            </Badge>
          )}
          <StatusBadge
            status={r.status}
            label={t(`xReports.statuses.${r.status}`)}
            className="ml-auto"
          />
        </div>
        <div className="min-w-0">
          {r.target ? (
            <>
              <p className="flex flex-wrap items-center gap-2 font-semibold text-fg">
                <span className="truncate">{r.target.title}</span>
                <Badge tone={r.target.visible ? 'success' : 'neutral'}>
                  {r.target.visible ? t('xReports.visible') : t('xReports.hidden')}
                </Badge>
              </p>
              {r.target.subtitle && <p className="text-sm text-fg-muted">{r.target.subtitle}</p>}
              {/* Foydalanuvchi matni — faqat oddiy matn (React escape qiladi) */}
              {r.target.excerpt && (
                <p className="mt-2 whitespace-pre-wrap break-words rounded-lg bg-white/[0.04] p-3 text-sm text-fg-muted">
                  {r.target.excerpt}
                </p>
              )}
            </>
          ) : (
            <p className="text-sm text-fg-subtle">{t('xReports.targetMissing')}</p>
          )}
          <p className="mt-1 font-mono text-xs text-fg-subtle">{r.targetId}</p>
        </div>
        <div className="grid gap-1 text-sm sm:grid-cols-[8rem_1fr]">
          <span className="text-fg-subtle">{t('xReports.reporter')}</span>
          <span>
            {r.reporter} ·{' '}
            <time dateTime={r.createdAt} title={formatDateTime(r.createdAt, locale)}>
              {formatRelative(r.createdAt, locale)}
            </time>
          </span>
          <span className="text-fg-subtle">{t('xReports.details')}</span>
          <span className="whitespace-pre-wrap break-words">
            {r.details || <span className="text-fg-subtle">{t('xReports.noDetails')}</span>}
          </span>
        </div>
        {closed && (
          <p className="text-xs text-fg-subtle">
            {r.handledAt && t('xReports.handled', { date: formatDateTime(r.handledAt, locale) })}
            {r.resolutionNote ? ` — ${r.resolutionNote}` : ''}
          </p>
        )}
        {!closed && canAct && (
          <div className="flex flex-wrap justify-end gap-2 border-t border-line pt-3">
            <Button size="sm" variant="ghost" onClick={() => onDecide(r, 'dismiss')}>
              <X /> {t('xReports.dismiss')}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => onDecide(r, 'resolve')}>
              <Check /> {t('xReports.resolve')}
            </Button>
            {removable && r.target?.visible !== false && (
              <Button size="sm" variant="danger" onClick={() => onDecide(r, 'remove_content')}>
                <EyeOff />{' '}
                {type === 'comment' ? t('xReports.removeComment') : t('xReports.removePlaylist')}
              </Button>
            )}
          </div>
        )}
      </CardBody>
    </Card>
  );
}

/** Tinglovchi shikoyatlari: ko'rib chiqish va qaror (`moderation.review`; har qaror audit jurnaliga yoziladi). */
export default function ReportsPage() {
  const { t } = useT();
  const { can } = useSession();
  const qc = useQueryClient();
  const [status, setStatus] = useState<ReportStatusFilter>('active');
  const [type, setType] = useState<string>('all');
  const [pending, setPending] = useState<{ r: AdminReport; d: ReportDecision } | null>(null);
  const [note, setNote] = useState('');
  const canAct = can('moderation.review');
  const key = ['xreports', status, type] as const;
  const q = useQuery({
    queryKey: key,
    queryFn: () => reportsApi.list({ status, targetType: type === 'all' ? undefined : type }),
  });
  const decide = useMutation({
    mutationFn: ({ r, d }: { r: AdminReport; d: ReportDecision }) =>
      reportsApi.decide(r.id, d, note),
    onSuccess: () => {
      toast.success(t('xReports.done'));
      setPending(null);
      setNote('');
      void qc.invalidateQueries({ queryKey: ['xreports'] });
    },
    onError: (e) => toast.error(errorText(e, t)),
  });
  const d = pending?.d;
  const needsNote = d === 'resolve';
  return (
    <>
      <PageHeader title={t('xReports.title')} description={t('xReports.subtitle')} />
      <div className="mb-4 flex flex-wrap gap-3">
        <Select
          size="sm"
          aria-label={t('xReports.filterStatus')}
          value={status}
          onValueChange={(v) => setStatus(v as ReportStatusFilter)}
          className="w-48"
          options={STATUSES.map((s) => ({
            value: s,
            label:
              s === 'active' ? t('xReports.active') : t(`xReports.statuses.${s as 'resolved'}`),
          }))}
        />
        <Select
          size="sm"
          aria-label={t('xReports.filterType')}
          value={type}
          onValueChange={setType}
          className="w-48"
          options={[
            { value: 'all', label: t('xReports.all') },
            ...TYPES.map((x) => ({ value: x, label: t(`xReports.types.${x}`) })),
          ]}
        />
      </div>
      {!canAct && <Callout className="mb-4">{t('xReports.readOnly')}</Callout>}
      <div className="flex max-w-4xl flex-col gap-3">
        {q.isLoading && <Skeleton className="h-40 rounded-xl" />}
        {q.isError && <ErrorState onRetry={() => void q.refetch()} />}
        {q.data?.length === 0 && (
          <Card>
            <EmptyState
              icon={<Flag />}
              title={t('xReports.empty')}
              description={t('xReports.emptyHint')}
            />
          </Card>
        )}
        {q.data?.map((r) => (
          <ReportCard
            key={r.id}
            r={r}
            canAct={canAct}
            onDecide={(r, d) => {
              setNote('');
              setPending({ r, d });
            }}
          />
        ))}
      </div>
      <ConfirmDialog
        open={Boolean(pending)}
        onOpenChange={(o) => !o && setPending(null)}
        title={
          d === 'remove_content'
            ? t('xReports.removeTitle')
            : d === 'resolve'
              ? t('xReports.resolveTitle')
              : t('xReports.dismissTitle')
        }
        description={
          d === 'remove_content'
            ? t('xReports.removeBody')
            : d === 'resolve'
              ? t('xReports.resolveHint')
              : undefined
        }
        confirmLabel={
          d === 'remove_content'
            ? t('xReports.removeContent')
            : d === 'resolve'
              ? t('xReports.resolve')
              : t('xReports.dismiss')
        }
        cancelLabel={t('common.cancel')}
        danger={d === 'remove_content'}
        loading={decide.isPending}
        onConfirm={() => {
          if (!pending || (needsNote && !note.trim())) return;
          decide.mutate(pending);
        }}
      >
        <Field label={needsNote ? t('xReports.noteRequired') : t('xReports.note')}>
          <Textarea
            value={note}
            maxLength={1000}
            onChange={(e) => setNote(e.target.value)}
            aria-required={needsNote}
          />
        </Field>
      </ConfirmDialog>
    </>
  );
}
