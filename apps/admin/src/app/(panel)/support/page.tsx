'use client';
import { openSignedUrl } from '@/lib/open-signed-url';
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Inbox,
  Lock,
  Paperclip,
  RotateCcw,
  Send,
  UserCheck,
  UserMinus,
  X,
  XCircle,
} from 'lucide-react';
import type { SupportTicket } from '@zornavo/shared';
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardBody,
  EmptyState,
  PageHeader,
  Progress,
  Segmented,
  Select,
  Skeleton,
  StatusBadge,
  Switch,
  Textarea,
  cn,
  formatDateTime,
  formatRelative,
  toast,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { isMockMode } from '@/lib/api';
import { useResource } from '@/lib/hooks';
import { gapsApi } from '@/lib/api-ext/gaps';
import { errorText } from '@/lib/api-ext/error-text';
import {
  attachmentError,
  ATTACHMENT_ACCEPT,
  MAX_ATTACHMENTS,
  ticketLabel,
  type TicketRow,
  type TicketMessage,
} from '@/lib/support-ticket';
import { useSession } from '@/components/session';

type Filter = 'open' | 'pending' | 'resolved' | 'all';
type Attached = { id: string; name: string };

export default function SupportPage() {
  const { t, locale } = useT();
  const { me } = useSession();
  const qc = useQueryClient();
  const q = useResource('tickets');
  const [filter, setFilter] = useState<Filter>('open');
  const [activeId, setActiveId] = useState<string | null>(null);
  const [reply, setReply] = useState('');
  const [internal, setInternal] = useState(false);
  const [files, setFiles] = useState<Attached[]>([]);
  const [progress, setProgress] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const rows = (q.data ?? []) as TicketRow[];
  const list = rows.filter(
    (x) =>
      filter === 'all' || x.status === filter || (filter === 'resolved' && x.status === 'closed'),
  );
  const active = list.find((x) => x.id === activeId) ?? list[0];
  useEffect(() => {
    setReply('');
    setInternal(false);
    setFiles([]);
  }, [active?.id]);

  // Optimistik yangilash + real rejimda serverdan qayta o'qish (mock rejimda kesh — yagona manba).
  const local = (id: string, p: Partial<TicketRow>) =>
    qc.setQueryData<SupportTicket[]>(['res', 'tickets'], (l) =>
      l?.map((x) => (x.id === id ? ({ ...x, ...p } as SupportTicket) : x)),
    );
  const sync = async () => {
    if (!isMockMode()) await qc.invalidateQueries({ queryKey: ['res', 'tickets'] });
  };
  const act = async (fn: () => Promise<unknown>, optimistic: () => void, message: string) => {
    setBusy(true);
    try {
      await fn();
      optimistic();
      toast.success(message);
      await sync();
      return true;
    } catch (e) {
      toast.error(errorText(e, t));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const setStatus = (x: TicketRow, status: 'open' | 'resolved' | 'closed') =>
    act(
      () => gapsApi().patchTicket(x.id, { status }),
      () => local(x.id, { status }),
      status === 'open'
        ? t('xGaps.support.reopened')
        : status === 'closed'
          ? t('xGaps.support.closed')
          : t('support.resolved'),
    );
  const assign = (x: TicketRow, mine: boolean) =>
    act(
      () => gapsApi().patchTicket(x.id, { assigneeId: mine ? me.id : null }),
      () =>
        local(x.id, { assignee: mine ? me.displayName : null, assigneeId: mine ? me.id : null }),
      mine ? t('xGaps.support.assigned') : t('xGaps.support.unassigned'),
    );
  const setPriority = (x: TicketRow, priority: string) =>
    act(
      () => gapsApi().patchTicket(x.id, { priority }),
      () =>
        local(x.id, {
          priority: (priority === 'urgent' ? 'high' : priority) as TicketRow['priority'],
        }),
      t('xGaps.support.priorityChanged'),
    );

  const attach = async (list: FileList | null) => {
    if (!list) return;
    for (const f of Array.from(list)) {
      if (files.length >= MAX_ATTACHMENTS) {
        toast.error(t('xGaps.support.tooManyFiles', { n: MAX_ATTACHMENTS }));
        break;
      }
      const err = attachmentError(f);
      if (err) {
        toast.error(t(`xGaps.support.${err}`));
        continue;
      }
      setProgress(0);
      try {
        const id = await gapsApi().uploadSupportAttachment(f, (p) => setProgress(p));
        setFiles((x) => [...x, { id, name: f.name }]);
      } catch (e) {
        toast.error(errorText(e, t));
      } finally {
        setProgress(null);
      }
    }
  };
  const send = async () => {
    if (!active || !reply.trim()) return;
    const body = reply.trim();
    const msg: TicketMessage = {
      from: 'agent',
      author: me.displayName,
      body,
      at: new Date().toISOString(),
      internal,
      attachments: files.map((f) => f.id),
    };
    const ok = await act(
      () =>
        gapsApi().replyTicket(active.id, {
          body,
          internal,
          attachmentAssetIds: files.map((f) => f.id),
        }),
      () =>
        local(active.id, {
          messages: [...active.messages, msg],
          ...(internal ? {} : { status: 'pending' as const }),
        }),
      internal ? t('xGaps.support.noteSaved') : t('support.replied'),
    );
    if (ok) {
      setReply('');
      setFiles([]);
      setInternal(false);
    }
  };
  const openAttachment = async (ticketId: string, assetId: string) => {
    // Imzolangan havola 60 soniya amal qiladi; PDF/rasm yangi oynada, qolganlari yuklab olinadi (I-7).
    try {
      await openSignedUrl(() => gapsApi().supportAttachmentUrl(ticketId, assetId));
    } catch (e) {
      toast.error(errorText(e, t));
    }
  };
  const templates = [t('support.cannedGreeting'), t('support.cannedPayment')];
  const closed = active && (active.status === 'resolved' || active.status === 'closed');
  const mine =
    active &&
    (active.assigneeId ? active.assigneeId === me.id : active.assignee === me.displayName);
  return (
    <>
      <PageHeader
        title={t('support.title')}
        description={t('support.subtitle')}
        actions={
          <Segmented
            label={t('cols.status')}
            value={filter}
            onChange={(v) => {
              setFilter(v);
              setActiveId(null);
            }}
            options={(['open', 'pending', 'resolved', 'all'] as const).map((s) => ({
              value: s,
              label: s === 'all' ? t('common.all') : t(`status.${s}`),
            }))}
          />
        }
      />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(280px,360px)_minmax(0,1fr)]">
        <Card className="self-start overflow-hidden">
          <ul className="max-h-[70vh] divide-y divide-line overflow-y-auto">
            {q.isLoading && (
              <li className="p-4">
                <Skeleton className="h-40" />
              </li>
            )}
            {!q.isLoading && !list.length && (
              <li>
                <EmptyState icon={<Inbox />} title={t('common.noResults')} />
              </li>
            )}
            {list.map((x) => (
              <li key={x.id}>
                <button
                  type="button"
                  onClick={() => setActiveId(x.id)}
                  aria-current={x.id === active?.id}
                  className={cn(
                    'flex w-full flex-col gap-1 px-4 py-3 text-left',
                    x.id === active?.id ? 'bg-accent/[0.07]' : 'hover:bg-white/[0.03]',
                  )}
                >
                  <span className="flex items-center gap-2">
                    <span className="truncate text-sm font-medium text-fg">{x.subject}</span>
                    {x.priority === 'high' && (
                      <span
                        className="size-2 shrink-0 rounded-full bg-red-400"
                        aria-label={t('status.high')}
                      />
                    )}
                  </span>
                  <span className="flex flex-wrap items-center gap-x-2 text-xs text-fg-subtle">
                    <span className="tabular">{ticketLabel(x)}</span>
                    <span>{x.userName}</span>
                    <span>· {formatRelative(x.createdAt, locale)}</span>
                    {x.assignee && <span className="truncate">· {x.assignee}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
        {active ? (
          <Card>
            <div className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-4">
              <h2 className="mr-auto text-lg font-semibold text-fg">
                <span className="mr-2 tabular text-fg-subtle">{ticketLabel(active)}</span>
                {active.subject}
              </h2>
              <Badge>{t(`support.categories.${active.category}`)}</Badge>
              <StatusBadge status={active.status} />
              <div className="w-36">
                <Select
                  size="sm"
                  value={active.priority}
                  disabled={busy}
                  aria-label={t('xGaps.support.priority')}
                  onValueChange={(v) => void setPriority(active, v)}
                  options={(['low', 'normal', 'high', 'urgent'] as const).map((p) => ({
                    value: p,
                    label: t(`xGaps.support.priorities.${p}`),
                  }))}
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-2.5 text-sm text-fg-muted">
              <span className="mr-auto">
                {t('xGaps.support.assignee')}:{' '}
                <span className="text-fg">{active.assignee ?? t('xGaps.support.nobody')}</span>
              </span>
              {mine ? (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => void assign(active, false)}
                >
                  <UserMinus /> {t('xGaps.support.unassign')}
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => void assign(active, true)}
                >
                  <UserCheck /> {t('support.assignMe')}
                </Button>
              )}
              {closed ? (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => void setStatus(active, 'open')}
                >
                  <RotateCcw /> {t('xGaps.support.reopen')}
                </Button>
              ) : (
                <>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => void setStatus(active, 'resolved')}
                  >
                    <CheckCircle2 /> {t('support.resolve')}
                  </Button>
                  <Button
                    size="sm"
                    variant="danger-ghost"
                    disabled={busy}
                    onClick={() => void setStatus(active, 'closed')}
                  >
                    <XCircle /> {t('xGaps.support.close')}
                  </Button>
                </>
              )}
            </div>
            <CardBody className="flex flex-col gap-4">
              <ol className="flex flex-col gap-3">
                {active.messages.map((m, i) => (
                  <li
                    key={m.id ?? i}
                    className={cn('flex gap-3', m.from === 'agent' && 'flex-row-reverse')}
                  >
                    <Avatar name={m.author} size={32} />
                    <div
                      className={cn(
                        'max-w-[80%] rounded-xl px-4 py-2.5 text-sm',
                        m.internal
                          ? 'border border-dashed border-amber-400/40 bg-amber-400/[0.06] text-fg'
                          : m.from === 'agent'
                            ? 'bg-accent/10 text-fg'
                            : 'bg-white/[0.05] text-fg-muted',
                      )}
                    >
                      <p className="mb-0.5 flex flex-wrap items-center gap-x-2 text-xs text-fg-subtle">
                        {m.author} · {formatDateTime(m.at, locale)}
                        {m.internal && (
                          <span className="inline-flex items-center gap-1 text-amber-300">
                            <Lock className="size-3" /> {t('xGaps.support.internal')}
                          </span>
                        )}
                      </p>
                      <p className="whitespace-pre-wrap break-words">{m.body}</p>
                      {!!m.attachments?.length && (
                        <ul className="mt-2 flex flex-wrap gap-1.5">
                          {m.attachments.map((a, k) => (
                            <li key={a}>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => void openAttachment(active.id, a)}
                              >
                                <Paperclip /> {t('xGaps.support.attachmentN', { n: k + 1 })}
                              </Button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
              <div className="flex flex-col gap-2 border-t border-line pt-4">
                <div className="flex flex-wrap items-center gap-2">
                  {templates.map((tp, i) => (
                    <Button key={i} size="sm" variant="ghost" onClick={() => setReply(tp)}>
                      {t('support.templates')} {i + 1}
                    </Button>
                  ))}
                  <label className="ml-auto flex items-center gap-2 text-sm text-fg-muted">
                    <Switch
                      checked={internal}
                      onCheckedChange={setInternal}
                      aria-label={t('xGaps.support.internalNote')}
                    />{' '}
                    <Lock className="size-3.5" /> {t('xGaps.support.internalNote')}
                  </label>
                </div>
                <Textarea
                  value={reply}
                  onChange={(e) => setReply(e.target.value)}
                  rows={3}
                  maxLength={10_000}
                  aria-label={internal ? t('xGaps.support.internalNote') : t('support.reply')}
                  placeholder={
                    internal
                      ? t('xGaps.support.internalHint')
                      : closed
                        ? t('xGaps.support.reopenHint')
                        : t('support.reply')
                  }
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') void send();
                  }}
                  className={cn(internal && 'border-amber-400/40')}
                />
                {files.length > 0 && (
                  <ul className="flex flex-wrap gap-1.5">
                    {files.map((f) => (
                      <li key={f.id}>
                        <Badge className="gap-1 py-1 pr-1">
                          <Paperclip className="size-3" /> {f.name}
                          <button
                            type="button"
                            className="inline-flex size-5 items-center justify-center rounded hover:bg-white/10"
                            aria-label={`${t('xGaps.common.clear')}: ${f.name}`}
                            onClick={() => setFiles(files.filter((x) => x.id !== f.id))}
                          >
                            <X className="size-3" />
                          </button>
                        </Badge>
                      </li>
                    ))}
                  </ul>
                )}
                {progress !== null && (
                  <Progress value={progress} label={t('xGaps.common.uploading')} />
                )}
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <label
                    className={cn(
                      'mr-auto inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-lg px-3 text-sm text-fg-muted hover:bg-white/[0.05]',
                      (progress !== null || files.length >= MAX_ATTACHMENTS) &&
                        'pointer-events-none opacity-50',
                    )}
                  >
                    <Paperclip className="size-4" /> {t('xGaps.support.attach')}
                    <input
                      type="file"
                      multiple
                      className="sr-only"
                      accept={ATTACHMENT_ACCEPT}
                      onChange={(e) => {
                        void attach(e.target.files);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  <Button
                    disabled={!reply.trim() || busy || progress !== null}
                    onClick={() => void send()}
                  >
                    {internal ? <Lock /> : <Send />}{' '}
                    {internal ? t('xGaps.support.saveNote') : t('support.send')}
                  </Button>
                </div>
              </div>
            </CardBody>
          </Card>
        ) : (
          <Card>
            <EmptyState icon={<Inbox />} title={t('support.empty')} />
          </Card>
        )}
      </div>
    </>
  );
}
