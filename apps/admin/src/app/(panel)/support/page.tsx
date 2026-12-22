'use client';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Inbox, Send, UserCheck } from 'lucide-react';
import type { SupportTicket } from '@zornavo/shared';
import { Avatar, Badge, Button, Card, CardBody, EmptyState, PageHeader, Segmented, Skeleton, StatusBadge, Textarea, cn, formatDateTime, formatRelative, toast } from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { getApi } from '@/lib/api';
import { useResource } from '@/lib/hooks';
import { useSession } from '@/components/session';

export default function SupportPage() {
  const { t, locale } = useT();
  const { me } = useSession();
  const api = getApi();
  const qc = useQueryClient();
  const q = useResource('tickets');
  const [filter, setFilter] = useState<'open' | 'pending' | 'resolved' | 'all'>('open');
  const [activeId, setActiveId] = useState<string | null>(null);
  const [reply, setReply] = useState('');
  const list = (q.data ?? []).filter((x) => filter === 'all' || x.status === filter);
  const active = list.find((x) => x.id === activeId) ?? list[0];
  const patch = (id: string, p: Partial<SupportTicket>) => {
    qc.setQueryData<SupportTicket[]>(['res', 'tickets'], (l) => l?.map((x) => (x.id === id ? { ...x, ...p } : x)));
    void api.update('tickets', id, p);
  };
  const send = () => {
    if (!active || !reply.trim()) return;
    patch(active.id, { status: 'pending', assignee: active.assignee ?? me.displayName, messages: [...active.messages, { from: 'agent', author: me.displayName, body: reply.trim(), at: new Date().toISOString() }] });
    setReply('');
    toast.success(t('support.replied'));
  };
  const templates = ["Assalomu alaykum! Murojaatingiz uchun rahmat. Ilovani yangilab, qayta urinib ko'ring.", "To'lov 15 daqiqa ichida tasdiqlanadi. Agar Premium yoqilmasa, chek raqamini yuboring."];
  return (
    <>
      <PageHeader title={t('support.title')} description={t('support.subtitle')} actions={<Segmented label={t('cols.status')} value={filter} onChange={(v) => { setFilter(v); setActiveId(null); }} options={(['open', 'pending', 'resolved', 'all'] as const).map((s) => ({ value: s, label: s === 'all' ? t('common.all') : t(`status.${s}`) }))} />} />
      <div className="grid gap-4 lg:grid-cols-[minmax(280px,360px)_1fr]">
        <Card className="self-start overflow-hidden">
          <ul className="max-h-[70vh] divide-y divide-line overflow-y-auto">
            {q.isLoading && <li className="p-4"><Skeleton className="h-40" /></li>}
            {!q.isLoading && !list.length && <li><EmptyState icon={<Inbox />} title={t('common.noResults')} /></li>}
            {list.map((x) => (
              <li key={x.id}>
                <button type="button" onClick={() => setActiveId(x.id)} aria-current={x.id === active?.id} className={cn('flex w-full flex-col gap-1 px-4 py-3 text-left', x.id === active?.id ? 'bg-accent/[0.07]' : 'hover:bg-white/[0.03]')}>
                  <span className="flex items-center gap-2"><span className="truncate text-sm font-medium text-fg">{x.subject}</span>{x.priority === 'high' && <span className="size-2 shrink-0 rounded-full bg-red-400" aria-label={t('status.high')} />}</span>
                  <span className="flex items-center gap-2 text-xs text-fg-subtle"><span>#{x.id.slice(-3)}</span><span>{x.userName}</span><span>· {formatRelative(x.createdAt, locale)}</span></span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
        {active ? (
          <Card>
            <div className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-4">
              <h2 className="mr-auto text-lg font-semibold text-fg">{active.subject}</h2>
              <Badge>{t(`support.categories.${active.category}`)}</Badge>
              <StatusBadge status={active.status} />
              <StatusBadge status={active.priority} />
            </div>
            <CardBody className="flex flex-col gap-4">
              <ol className="flex flex-col gap-3">
                {active.messages.map((m, i) => (
                  <li key={i} className={cn('flex gap-3', m.from === 'agent' && 'flex-row-reverse')}>
                    <Avatar name={m.author} size={32} />
                    <div className={cn('max-w-[80%] rounded-xl px-4 py-2.5 text-sm', m.from === 'agent' ? 'bg-accent/10 text-fg' : 'bg-white/[0.05] text-fg-muted')}>
                      <p className="mb-0.5 text-xs text-fg-subtle">{m.author} · {formatDateTime(m.at, locale)}</p>
                      <p className="whitespace-pre-wrap break-words">{m.body}</p>
                    </div>
                  </li>
                ))}
              </ol>
              {active.status !== 'resolved' && active.status !== 'closed' && (
                <div className="flex flex-col gap-2 border-t border-line pt-4">
                  <div className="flex flex-wrap gap-2">{templates.map((tp, i) => <Button key={i} size="sm" variant="ghost" onClick={() => setReply(tp)}>{t('support.templates')} {i + 1}</Button>)}</div>
                  <Textarea value={reply} onChange={(e) => setReply(e.target.value)} rows={3} maxLength={2000} aria-label={t('support.reply')} placeholder={t('support.reply')} onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') send(); }} />
                  <div className="flex flex-wrap justify-end gap-2">
                    {!active.assignee && <Button variant="ghost" onClick={() => patch(active.id, { assignee: me.displayName })}><UserCheck /> {t('support.assignMe')}</Button>}
                    <Button variant="secondary" onClick={() => { patch(active.id, { status: 'resolved' }); toast.success(t('support.resolved'), { action: { label: t('common.undo'), onClick: () => patch(active.id, { status: active.status }) } }); }}><CheckCircle2 /> {t('support.resolve')}</Button>
                    <Button disabled={!reply.trim()} onClick={send}><Send /> {t('support.send')}</Button>
                  </div>
                </div>
              )}
            </CardBody>
          </Card>
        ) : <Card><EmptyState icon={<Inbox />} title={t('support.empty')} /></Card>}
      </div>
    </>
  );
}
