'use client';

import {
  SUPPORT_LIMITS,
  USER_TICKET_CATEGORIES,
  formatTicketNumber,
  type SupportMessage,
  type UserSupportTicket,
  type UserTicketCategory,
} from '@zornavo/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, ChevronRight, LifeBuoy, Paperclip, Plus, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useId, useRef, useState, type FormEvent } from 'react';
import { useErrorMessage } from '@/components/auth/auth-form';
import { usePageChrome } from '@/components/layout/page-chrome';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { isApiError } from '@/lib/api';
import { cn } from '@/lib/utils/cn';
import { formatDate } from '@/lib/utils/format';
import { useAuth } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { useUi } from '@/stores/ui';
import { accountApi, isSafeDownloadUrl } from './account-api';
import { accountKeys } from './privacy-view';

const MB = SUPPORT_LIMITS.attachmentMaxBytes / 1024 / 1024;
const fieldClass =
  'w-full rounded-xl border border-white/10 bg-white/[0.04] px-4 text-base outline-none placeholder:text-fg-3 focus:border-accent';

export function validateAttachment(file: { type: string; size: number }): 'type' | 'size' | null {
  if (!(SUPPORT_LIMITS.attachmentTypes as readonly string[]).includes(file.type)) return 'type';
  if (file.size > SUPPORT_LIMITS.attachmentMaxBytes) return 'size';
  return null;
}

function StatusPill({ status }: { status: UserSupportTicket['status'] }) {
  const t = useTranslations('account.support.status');
  return (
    <span
      className={cn(
        'shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold',
        status === 'pending_user'
          ? 'bg-accent text-on-accent'
          : status === 'resolved' || status === 'closed'
            ? 'bg-white/[0.06] text-fg-2'
            : 'bg-white/10 text-fg-2',
      )}
    >
      {t(status)}
    </span>
  );
}

/** Ilovalar tanlash (yuklash darhol, maxfiy bucketga) — murojaat va javob formalarida. */
function Attachments({
  ids,
  setIds,
  disabled,
}: {
  ids: { id: string; name: string }[];
  setIds(v: { id: string; name: string }[]): void;
  disabled?: boolean;
}) {
  const t = useTranslations('account.support');
  const toMessage = useErrorMessage();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const pick = async (files: FileList | null) => {
    if (!files?.length) return;
    const list = [...files];
    if (ids.length + list.length > SUPPORT_LIMITS.attachmentsMax)
      return toast({
        message: t('attachLimit', { count: SUPPORT_LIMITS.attachmentsMax }),
        tone: 'error',
      });
    for (const f of list) {
      const bad = validateAttachment(f);
      if (bad)
        return toast({
          message: bad === 'type' ? t('attachBadType') : t('attachTooBig', { mb: MB }),
          tone: 'error',
        });
    }
    setBusy(true);
    try {
      const added: { id: string; name: string }[] = [];
      for (const f of list)
        added.push({ id: await accountApi().uploadAttachment(f), name: f.name });
      setIds([...ids, ...added]);
    } catch (e) {
      toast({ message: toMessage(e), tone: 'error' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      <input
        ref={input}
        type="file"
        multiple
        accept={SUPPORT_LIMITS.attachmentTypes.join(',')}
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          void pick(e.target.files);
          e.target.value = '';
        }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="ghost"
          onClick={() => input.current?.click()}
          loading={busy}
          disabled={disabled || ids.length >= SUPPORT_LIMITS.attachmentsMax}
        >
          <Paperclip className="size-4" aria-hidden />
          {t('attach')}
        </Button>
        {ids.map((a) => (
          <span
            key={a.id}
            className="inline-flex max-w-[14rem] items-center gap-1 rounded-full bg-white/10 py-1 pl-3 pr-1 text-xs"
          >
            <span className="truncate">{a.name}</span>
            <button
              type="button"
              aria-label={t('removeFile', { name: a.name })}
              onClick={() => setIds(ids.filter((x) => x.id !== a.id))}
              className="flex size-5 items-center justify-center rounded-full hover:bg-white/15"
            >
              <X className="size-3" aria-hidden />
            </button>
          </span>
        ))}
      </div>
      <p className="mt-1 text-xs text-fg-3">
        {t('attachHint', { mb: MB, count: SUPPORT_LIMITS.attachmentsMax })}
      </p>
    </div>
  );
}

function NewTicketForm({ onCancel }: { onCancel(): void }) {
  const t = useTranslations('account.support');
  const toMessage = useErrorMessage();
  const router = useRouter();
  const qc = useQueryClient();
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState<UserTicketCategory>('payment');
  const [body, setBody] = useState('');
  const [files, setFiles] = useState<{ id: string; name: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const ids = { s: useId(), c: useId(), b: useId(), bh: useId() };
  const create = useMutation({
    mutationFn: () =>
      accountApi().createTicket({
        subject: subject.trim(),
        category,
        body: body.trim(),
        attachmentAssetIds: files.map((f) => f.id),
      }),
    onSuccess: (tk) => {
      toast({ message: t('sent') });
      void qc.invalidateQueries({ queryKey: accountKeys.tickets });
      router.push(`/support/${tk.id}`);
    },
    onError: (e) => setError(toMessage(e)),
  });
  const valid = subject.trim().length >= 3 && body.trim().length >= SUPPORT_LIMITS.bodyMin;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return setError(t('minChars', { count: SUPPORT_LIMITS.bodyMin }));
    setError(null);
    create.mutate();
  };
  return (
    <form
      onSubmit={submit}
      className="space-y-4 rounded-2xl border border-white/[0.06] bg-surface p-5 md:p-6"
      noValidate
      data-testid="new-ticket-form"
    >
      <h2 className="text-lg font-bold">{t('newTicket')}</h2>
      <div>
        <label htmlFor={ids.c} className="mb-1.5 block text-sm font-medium text-fg-2">
          {t('category')}
        </label>
        <select
          id={ids.c}
          value={category}
          onChange={(e) => setCategory(e.target.value as UserTicketCategory)}
          className={cn(fieldClass, 'h-12')}
        >
          {USER_TICKET_CATEGORIES.map((c) => (
            <option key={c} value={c} className="bg-surface">
              {t(`categories.${c}`)}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor={ids.s} className="mb-1.5 block text-sm font-medium text-fg-2">
          {t('subject')}
        </label>
        <input
          id={ids.s}
          data-autofocus
          value={subject}
          maxLength={SUPPORT_LIMITS.subjectMax}
          placeholder={t('subjectPlaceholder')}
          onChange={(e) => setSubject(e.target.value)}
          className={cn(fieldClass, 'h-12')}
        />
      </div>
      <div>
        <label htmlFor={ids.b} className="mb-1.5 block text-sm font-medium text-fg-2">
          {t('message')}
        </label>
        <textarea
          id={ids.b}
          rows={6}
          value={body}
          maxLength={SUPPORT_LIMITS.bodyMax}
          aria-describedby={ids.bh}
          placeholder={t('messagePlaceholder')}
          onChange={(e) => setBody(e.target.value)}
          className={cn(fieldClass, 'py-3')}
        />
        <p id={ids.bh} className="mt-1 text-xs text-fg-3">
          {t('minChars', { count: SUPPORT_LIMITS.bodyMin })}
        </p>
      </div>
      <Attachments ids={files} setIds={setFiles} />
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onCancel}>
          {t('cancel')}
        </Button>
        <Button type="submit" loading={create.isPending} disabled={!valid}>
          {t('send')}
        </Button>
      </div>
    </form>
  );
}

function SignInPrompt({ title }: { title: string }) {
  const t = useTranslations('account.privacy');
  return (
    <div className="mx-auto max-w-3xl px-4 pb-12 pt-2 md:px-6 lg:px-8">
      <h1 className="mb-6 text-3xl font-extrabold tracking-tight md:text-4xl">{title}</h1>
      <div className="rounded-2xl border border-white/[0.06] bg-surface p-6">
        <p className="mb-4 text-fg-2">{t('signInRequired')}</p>
        <Button onClick={() => useUi.getState().openLogin('generic')}>{t('signIn')}</Button>
      </div>
    </div>
  );
}

/** `/support` — murojaatlar ro'yxati va yangi murojaat formasi. */
export function SupportListView() {
  const t = useTranslations('account.support');
  const locale = useLocale();
  const user = useAuth((s) => s.user);
  const status = useAuth((s) => s.status);
  const [composing, setComposing] = useState(false);
  usePageChrome(t('title'));
  const q = useQuery({
    queryKey: accountKeys.tickets,
    queryFn: () => accountApi().tickets(),
    enabled: Boolean(user),
  });
  if (status !== 'unknown' && !user) return <SignInPrompt title={t('title')} />;
  return (
    <div className="mx-auto max-w-3xl px-4 pb-12 pt-2 md:px-6 lg:px-8" data-testid="support-list">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight md:text-4xl">{t('title')}</h1>
          <p className="mt-2 text-fg-2">{t('subtitle')}</p>
        </div>
        {!composing && (
          <Button onClick={() => setComposing(true)} data-testid="new-ticket">
            <Plus className="size-4" aria-hidden />
            {t('newTicket')}
          </Button>
        )}
      </div>
      <div className="space-y-4">
        {composing && <NewTicketForm onCancel={() => setComposing(false)} />}
        {q.isError ? (
          <ErrorState onRetry={() => void q.refetch()} />
        ) : q.isLoading ? (
          <div className="skeleton h-40 rounded-2xl" />
        ) : !q.data?.length ? (
          !composing && (
            <EmptyState icon={LifeBuoy} title={t('empty')} description={t('emptyHint')} />
          )
        ) : (
          <section
            aria-label={t('myTickets')}
            className="rounded-2xl border border-white/[0.06] bg-surface p-2"
          >
            <ul className="divide-y divide-white/[0.06]">
              {q.data.map((tk) => (
                <li key={tk.id}>
                  <Link
                    href={`/support/${tk.id}`}
                    className="flex items-center gap-3 rounded-xl px-3 py-3.5 transition-colors hover:bg-white/[0.04]"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        {tk.awaitingYou && (
                          <span
                            className="size-2 shrink-0 rounded-full bg-accent"
                            aria-label={t('newReply')}
                          />
                        )}
                        <span className="truncate font-medium">{tk.subject}</span>
                      </span>
                      <span className="mt-0.5 block text-sm text-fg-3">
                        {formatTicketNumber(tk.number)} ·{' '}
                        {t(`categories.${tk.category as UserTicketCategory}`)} ·{' '}
                        {t('updated', { date: formatDate(tk.updatedAt, locale) })}
                      </span>
                      <span className="mt-1.5 flex sm:hidden">
                        <StatusPill status={tk.status} />
                      </span>
                    </span>
                    <span className="hidden sm:flex">
                      <StatusPill status={tk.status} />
                    </span>
                    <ChevronRight className="size-5 shrink-0 text-fg-3" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}

function MessageBubble({ m, ticketId }: { m: SupportMessage; ticketId: string }) {
  const t = useTranslations('account.support');
  const locale = useLocale();
  const toMessage = useErrorMessage();
  const open = async (assetId: string) => {
    try {
      const { url } = await accountApi().attachmentUrl(ticketId, assetId);
      if (isSafeDownloadUrl(url)) window.open(url, '_blank', 'noopener,noreferrer');
    } catch (e) {
      toast({ message: toMessage(e), tone: 'error' });
    }
  };
  return (
    <li className={cn('flex', m.fromStaff ? 'justify-start' : 'justify-end')}>
      <div
        className={cn(
          'max-w-[85%] rounded-2xl px-4 py-3',
          m.fromStaff ? 'rounded-tl-sm bg-white/[0.06]' : 'rounded-tr-sm bg-accent/15',
        )}
      >
        <p className="mb-1 text-xs font-semibold text-fg-3">
          {m.fromStaff ? t('team') : t('you')} ·{' '}
          {formatDate(m.createdAt, locale, { day: 'numeric', month: 'short', hour: '2-digit' })}
        </p>
        {/* Matn faqat oddiy matn sifatida (React escape qiladi) */}
        <p className="whitespace-pre-wrap break-words text-[15px]">{m.body}</p>
        {m.attachments.length > 0 && (
          <ul className="mt-2 flex flex-wrap gap-2">
            {m.attachments.map((a) => (
              <li key={a.id}>
                <button
                  type="button"
                  onClick={() => void open(a.id)}
                  className="inline-flex items-center gap-1 rounded-full bg-black/30 px-3 py-1 text-xs hover:bg-black/50"
                  aria-label={t('attachment', { name: a.filename })}
                >
                  <Paperclip className="size-3" aria-hidden />
                  {a.filename}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </li>
  );
}

/** `/support/:id` — murojaat yozishmasi, javob yozish va "hal bo'ldi" deb belgilash. */
export function SupportTicketView({ id }: { id: string }) {
  const t = useTranslations('account.support');
  const toMessage = useErrorMessage();
  const qc = useQueryClient();
  const user = useAuth((s) => s.user);
  const status = useAuth((s) => s.status);
  const [body, setBody] = useState('');
  const [files, setFiles] = useState<{ id: string; name: string }[]>([]);
  const replyId = useId();
  const q = useQuery({
    queryKey: accountKeys.ticket(id),
    queryFn: () => accountApi().ticket(id),
    enabled: Boolean(user),
  });
  usePageChrome(q.data?.subject ?? t('title'));
  const onSaved = (data: Awaited<ReturnType<ReturnType<typeof accountApi>['ticket']>>) => {
    qc.setQueryData(accountKeys.ticket(id), data);
    void qc.invalidateQueries({ queryKey: accountKeys.tickets });
  };
  const reply = useMutation({
    mutationFn: () =>
      accountApi().replyTicket(id, {
        body: body.trim(),
        attachmentAssetIds: files.map((f) => f.id),
      }),
    onSuccess: (d) => {
      onSaved(d);
      setBody('');
      setFiles([]);
      toast({ message: t('replySent') });
    },
    onError: (e) => toast({ message: toMessage(e), tone: 'error' }),
  });
  const resolve = useMutation({
    mutationFn: () => accountApi().resolveTicket(id),
    onSuccess: (d) => {
      onSaved(d);
      toast({ message: t('resolvedToast') });
    },
    onError: (e) => toast({ message: toMessage(e), tone: 'error' }),
  });
  if (status !== 'unknown' && !user) return <SignInPrompt title={t('title')} />;
  const back = (
    <Link
      href="/support"
      className="mb-3 inline-flex items-center gap-1.5 text-sm text-fg-2 hover:text-fg"
    >
      <ArrowLeft className="size-4" aria-hidden />
      {t('back')}
    </Link>
  );
  if (q.isError)
    return (
      <div className="mx-auto max-w-3xl px-4 pb-12 pt-2 md:px-6 lg:px-8">
        {back}
        {isApiError(q.error) && q.error.statusCode === 404 ? (
          <EmptyState icon={LifeBuoy} title={t('notFound')} />
        ) : (
          <ErrorState onRetry={() => void q.refetch()} />
        )}
      </div>
    );
  const tk = q.data;
  const closed = tk?.status === 'closed';
  const canSend = body.trim().length >= SUPPORT_LIMITS.bodyMin;
  return (
    <div className="mx-auto max-w-3xl px-4 pb-12 pt-2 md:px-6 lg:px-8" data-testid="support-ticket">
      {back}
      {!tk ? (
        <div className="skeleton h-64 rounded-2xl" />
      ) : (
        <>
          <div className="mb-5 flex flex-wrap items-start gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-sm text-fg-3">
                {t('number', { number: formatTicketNumber(tk.number) })}
              </p>
              <h1 className="text-2xl font-extrabold tracking-tight md:text-3xl">{tk.subject}</h1>
            </div>
            <StatusPill status={tk.status} />
          </div>
          <ol className="space-y-3" aria-label={tk.subject}>
            {tk.messages.map((m) => (
              <MessageBubble key={m.id} m={m} ticketId={tk.id} />
            ))}
          </ol>
          {closed ? (
            <p className="mt-6 rounded-xl bg-white/[0.04] p-4 text-sm text-fg-2">
              {t('closedHint')}
            </p>
          ) : (
            <form
              className="mt-6 space-y-3 rounded-2xl border border-white/[0.06] bg-surface p-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (canSend) reply.mutate();
              }}
            >
              {tk.status === 'resolved' && <p className="text-sm text-fg-2">{t('resolvedHint')}</p>}
              <label htmlFor={replyId} className="sr-only">
                {t('reply')}
              </label>
              <textarea
                id={replyId}
                rows={3}
                value={body}
                maxLength={SUPPORT_LIMITS.bodyMax}
                placeholder={t('replyPlaceholder')}
                onChange={(e) => setBody(e.target.value)}
                className={cn(fieldClass, 'py-3')}
              />
              <Attachments ids={files} setIds={setFiles} />
              <div className="flex flex-wrap justify-end gap-2">
                {tk.status !== 'resolved' && (
                  <Button
                    variant="ghost"
                    onClick={() => resolve.mutate()}
                    loading={resolve.isPending}
                  >
                    <CheckCircle2 className="size-4" aria-hidden />
                    {t('markResolved')}
                  </Button>
                )}
                <Button type="submit" loading={reply.isPending} disabled={!canSend}>
                  {t('send')}
                </Button>
              </div>
            </form>
          )}
        </>
      )}
    </div>
  );
}
