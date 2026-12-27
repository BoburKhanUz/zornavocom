'use client';

import type { CommentView, ReportInput } from '@zornavo/shared';
import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
  type InfiniteData,
} from '@tanstack/react-query';
import { Flag, Heart, MessageCircle, MoreHorizontal, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { Modal } from '@/components/ui/modal';
import { Skel } from '@/components/ui/skeletons';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { useIsAuthed } from '@/hooks/use-library';
import { api } from '@/lib/api';
import { useApiErrorText } from '@/lib/api/error-text';
import type { CommentPage } from '@/lib/api/social';
import { relativeTime } from '@/lib/notifications';
import { sk } from '@/lib/social-keys';
import { cn } from '@/lib/utils/cn';
import { formatCompact, formatDuration } from '@/lib/utils/format';
import { toast } from '@/stores/toast';
import { useUi } from '@/stores/ui';

const MAX_LEN = 2000;
export const COMMENT_REPORT_REASONS = [
  'spam',
  'abuse',
  'hate',
  'sexual',
  'violence',
  'other',
] as const;

type Pages = InfiniteData<CommentPage, string | null>;
const mapPages = (
  data: Pages | undefined,
  fn: (c: CommentView) => CommentView | null,
): Pages | undefined =>
  data && {
    ...data,
    pages: data.pages.map((p) => ({ ...p, items: p.items.flatMap((c) => fn(c) ?? []) })),
  };

function useCommentList(
  key: readonly unknown[],
  fetch: (cursor: string | null) => Promise<CommentPage>,
  enabled = true,
) {
  return useInfiniteQuery({
    queryKey: key,
    queryFn: ({ pageParam }) => fetch(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled,
  });
}

function Composer({
  trackId,
  parent,
  autoFocus,
  onDone,
}: {
  trackId: string;
  parent?: CommentView;
  autoFocus?: boolean;
  onDone?(): void;
}) {
  const t = useTranslations('social');
  const tc = useTranslations('common');
  const errorText = useApiErrorText();
  const qc = useQueryClient();
  const authed = useIsAuthed();
  const [body, setBody] = useState('');
  const id = useId();
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (autoFocus) ref.current?.focus();
  }, [autoFocus]);

  const post = useMutation({
    mutationFn: () =>
      api.social.comments.create(trackId, {
        body: body.trim(),
        ...(parent ? { parentId: parent.id } : {}),
      }),
    onSuccess: (c) => {
      setBody('');
      toast({ message: c.status === 'pending' ? t('commentPending') : t('commentPosted') });
      const rootId = c.rootId ?? parent?.id;
      if (rootId) {
        void qc.invalidateQueries({ queryKey: sk.replies(rootId) });
        qc.setQueryData<Pages>(sk.comments(trackId), (d) =>
          mapPages(d, (x) => (x.id === rootId ? { ...x, replyCount: x.replyCount + 1 } : x)),
        );
      } else {
        qc.setQueryData<Pages>(sk.comments(trackId), (d) =>
          d && d.pages[0]
            ? {
                ...d,
                pages: [{ ...d.pages[0], items: [c, ...d.pages[0].items] }, ...d.pages.slice(1)],
              }
            : d,
        );
      }
      onDone?.();
    },
    onError: (e) => toast({ message: errorText(e) ?? t('actionFailed'), tone: 'error' }),
  });

  if (!authed)
    return (
      <Button variant="outline" size="sm" onClick={() => useUi.getState().openLogin('generic')}>
        {t('loginToComment')}
      </Button>
    );

  const text = body.trim();
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (text && !post.isPending) post.mutate();
      }}
    >
      <label htmlFor={id} className="sr-only">
        {parent ? t('replyingTo', { name: parent.user.displayName }) : t('commentLabel')}
      </label>
      <textarea
        id={id}
        ref={ref}
        value={body}
        maxLength={MAX_LEN}
        rows={parent ? 2 : 3}
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && text) post.mutate();
        }}
        placeholder={parent ? t('replyPlaceholder') : t('commentPlaceholder')}
        className="w-full resize-y rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 text-[15px] text-fg outline-none transition-colors placeholder:text-fg-3 focus:border-accent/60"
      />
      <div className="flex items-center justify-end gap-3">
        {body.length > MAX_LEN * 0.8 && (
          <span className="text-xs tabular-nums text-fg-3">
            {body.length}/{MAX_LEN}
          </span>
        )}
        {onDone && (
          <Button variant="ghost" size="sm" onClick={onDone}>
            {tc('cancel')}
          </Button>
        )}
        <Button type="submit" size="sm" loading={post.isPending} disabled={!text}>
          {t('post')}
        </Button>
      </div>
    </form>
  );
}

function ReportDialog({ comment, onClose }: { comment: CommentView | null; onClose(): void }) {
  const t = useTranslations('social');
  const errorText = useApiErrorText();
  const [reason, setReason] = useState<ReportInput['reason']>('spam');
  const [details, setDetails] = useState('');
  const name = useId();
  const report = useMutation({
    mutationFn: () =>
      api.social.comments.report(comment!.id, {
        reason,
        ...(details.trim() ? { details: details.trim() } : {}),
      }),
    onSuccess: () => {
      toast({ message: t('reported') });
      setDetails('');
      onClose();
    },
    onError: (e) => toast({ message: errorText(e) ?? t('actionFailed'), tone: 'error' }),
  });
  return (
    <Modal
      open={Boolean(comment)}
      onClose={onClose}
      title={t('reportTitle')}
      description={t('reportHint')}
    >
      <form
        className="mt-5 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          report.mutate();
        }}
      >
        <fieldset className="space-y-1">
          <legend className="sr-only">{t('reportTitle')}</legend>
          {COMMENT_REPORT_REASONS.map((r) => (
            <label
              key={r}
              className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 hover:bg-white/5"
            >
              <input
                type="radio"
                name={name}
                value={r}
                checked={reason === r}
                onChange={() => setReason(r)}
                className="size-4 accent-[var(--color-accent,#facc15)]"
              />
              <span className="text-[15px]">{t(`reason.${r}`)}</span>
            </label>
          ))}
        </fieldset>
        <label className="block">
          <span className="mb-1.5 block text-sm text-fg-2">{t('reportDetails')}</span>
          <textarea
            value={details}
            maxLength={2000}
            rows={3}
            onChange={(e) => setDetails(e.target.value)}
            className="w-full rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 text-[15px] outline-none focus:border-accent/60"
          />
        </label>
        <Button type="submit" className="w-full" loading={report.isPending}>
          {t('reportSubmit')}
        </Button>
      </form>
    </Modal>
  );
}

function Avatar({ comment }: { comment: CommentView }) {
  const src = comment.artist?.avatarUrl ?? comment.user.avatarUrl;
  const name = comment.artist?.name ?? comment.user.displayName;
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" className="size-9 shrink-0 rounded-full object-cover" loading="lazy" />
  ) : (
    <span
      aria-hidden
      className="flex size-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-accent/40 to-orange-700/40 text-sm font-bold uppercase text-fg"
    >
      {name.slice(0, 1)}
    </span>
  );
}

function useWhen() {
  const t = useTranslations('inbox');
  const locale = useLocale();
  return (iso: string) => {
    const rel = relativeTime(iso, locale);
    return rel.kind === 'justNow'
      ? t('justNow')
      : rel.kind === 'yesterday'
        ? t('ago.yesterday')
        : rel.kind === 'date'
          ? rel.text
          : t(`ago.${rel.kind}`, { count: rel.count });
  };
}

function CommentItem({
  comment,
  trackId,
  onReport,
  isReply,
}: {
  comment: CommentView;
  trackId: string;
  onReport(c: CommentView): void;
  isReply?: boolean;
}) {
  const t = useTranslations('social');
  const locale = useLocale();
  const when = useWhen();
  const qc = useQueryClient();
  const authed = useIsAuthed();
  const [replying, setReplying] = useState(false);
  const [showReplies, setShowReplies] = useState(false);
  const [menu, setMenu] = useState(false);
  const listKey = isReply && comment.rootId ? sk.replies(comment.rootId) : sk.comments(trackId);

  const patch = (fn: (c: CommentView) => CommentView | null) =>
    qc.setQueryData<Pages>(listKey, (d) => mapPages(d, (x) => (x.id === comment.id ? fn(x) : x)));

  const like = useMutation({
    mutationFn: (on: boolean) => api.social.comments.like(comment.id, on),
    onMutate: (on) =>
      patch((c) => ({ ...c, liked: on, likeCount: Math.max(0, c.likeCount + (on ? 1 : -1)) })),
    onSuccess: (r) => patch((c) => ({ ...c, liked: r.active, likeCount: r.count })),
    onError: (_e, on) => {
      patch((c) => ({ ...c, liked: !on, likeCount: Math.max(0, c.likeCount + (on ? -1 : 1)) }));
      toast({ message: t('actionFailed'), tone: 'error' });
    },
  });
  const remove = useMutation({
    mutationFn: () => api.social.comments.remove(comment.id),
    onSuccess: () => {
      patch(() => null);
      if (isReply && comment.rootId)
        qc.setQueryData<Pages>(sk.comments(trackId), (d) =>
          mapPages(d, (x) =>
            x.id === comment.rootId ? { ...x, replyCount: Math.max(0, x.replyCount - 1) } : x,
          ),
        );
      toast({ message: t('commentDeleted') });
    },
    onError: () => toast({ message: t('actionFailed'), tone: 'error' }),
  });

  const href =
    comment.isArtistReply && comment.artist
      ? `/artist/${comment.artist.id}`
      : `/user/${comment.user.id}`;
  const name =
    comment.isArtistReply && comment.artist ? comment.artist.name : comment.user.displayName;

  return (
    <li className={cn('flex gap-3', comment.status === 'pending' && 'opacity-80')}>
      <Link href={href} tabIndex={-1} aria-hidden>
        <Avatar comment={comment} />
      </Link>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
          <Link href={href} className="font-semibold text-fg hover:underline">
            {comment.isOwn ? t('you') : name}
          </Link>
          {comment.isArtistReply && (
            <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-accent">
              {t('artistBadge')}
            </span>
          )}
          <span className="text-fg-3">{when(comment.createdAt)}</span>
          {comment.timestampMs !== null && (
            <span className="text-fg-3">
              · {t('atTime', { time: formatDuration(Math.floor(comment.timestampMs / 1000)) })}
            </span>
          )}
        </div>
        <p className="mt-1 whitespace-pre-wrap text-[15px] leading-relaxed text-fg [overflow-wrap:anywhere]">
          {comment.body}
        </p>
        {comment.status === 'pending' && (
          <p className="mt-1 text-xs font-medium text-accent">{t('pending')}</p>
        )}
        <div className="mt-1 flex items-center gap-1 text-fg-2">
          <button
            type="button"
            aria-pressed={comment.liked}
            aria-label={comment.liked ? t('unlikeComment') : t('likeComment')}
            onClick={() =>
              authed ? like.mutate(!comment.liked) : useUi.getState().openLogin('like')
            }
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-2 text-sm transition-colors hover:bg-white/8 hover:text-fg"
          >
            <Heart className={cn('size-4', comment.liked && 'fill-like text-like')} aria-hidden />
            {comment.likeCount > 0 && (
              <span className="tabular-nums">{formatCompact(comment.likeCount, locale)}</span>
            )}
          </button>
          {!isReply && comment.status === 'published' && (
            <button
              type="button"
              onClick={() =>
                authed ? setReplying((v) => !v) : useUi.getState().openLogin('generic')
              }
              className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-2 text-sm transition-colors hover:bg-white/8 hover:text-fg"
            >
              <MessageCircle className="size-4" aria-hidden />
              {t('reply')}
            </button>
          )}
          {authed && (
            <div className="relative">
              <IconButton
                size="sm"
                label={t('commentActions')}
                aria-expanded={menu}
                onClick={() => setMenu((v) => !v)}
              >
                <MoreHorizontal className="size-4" aria-hidden />
              </IconButton>
              {menu && (
                <div
                  role="menu"
                  className="absolute left-0 top-10 z-20 min-w-44 rounded-xl border border-white/10 bg-elevated p-1 shadow-pop"
                  onKeyDown={(e) => e.key === 'Escape' && setMenu(false)}
                >
                  {comment.isOwn ? (
                    <button
                      type="button"
                      role="menuitem"
                      autoFocus
                      onClick={() => {
                        setMenu(false);
                        remove.mutate();
                      }}
                      className="flex min-h-10 w-full items-center gap-2 rounded-lg px-3 text-left text-sm text-danger hover:bg-white/8"
                    >
                      <Trash2 className="size-4" aria-hidden />
                      {t('delete')}
                    </button>
                  ) : (
                    <button
                      type="button"
                      role="menuitem"
                      autoFocus
                      onClick={() => {
                        setMenu(false);
                        onReport(comment);
                      }}
                      className="flex min-h-10 w-full items-center gap-2 rounded-lg px-3 text-left text-sm hover:bg-white/8"
                    >
                      <Flag className="size-4" aria-hidden />
                      {t('report')}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
        {replying && (
          <div className="mt-2">
            <Composer
              trackId={trackId}
              parent={comment}
              autoFocus
              onDone={() => {
                setReplying(false);
                setShowReplies(true);
              }}
            />
          </div>
        )}
        {!isReply && comment.replyCount > 0 && (
          <button
            type="button"
            aria-expanded={showReplies}
            onClick={() => setShowReplies((v) => !v)}
            className="mt-1 min-h-9 rounded-full px-2 text-sm font-semibold text-accent hover:underline"
          >
            {showReplies ? t('hideReplies') : t('showReplies', { count: comment.replyCount })}
          </button>
        )}
        {!isReply && showReplies && (
          <Replies root={comment} trackId={trackId} onReport={onReport} />
        )}
      </div>
    </li>
  );
}

function Replies({
  root,
  trackId,
  onReport,
}: {
  root: CommentView;
  trackId: string;
  onReport(c: CommentView): void;
}) {
  const t = useTranslations('social');
  const q = useCommentList(sk.replies(root.id), (cursor) =>
    api.social.comments.replies(root.id, cursor),
  );
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <div className="mt-2 border-l border-white/10 pl-4">
      {q.isLoading ? (
        <Skel className="h-10 w-2/3" />
      ) : (
        <ul className="space-y-4">
          {items.map((c) => (
            <CommentItem key={c.id} comment={c} trackId={trackId} onReport={onReport} isReply />
          ))}
        </ul>
      )}
      {q.hasNextPage && (
        <Button
          variant="ghost"
          size="sm"
          className="mt-2"
          loading={q.isFetchingNextPage}
          onClick={() => void q.fetchNextPage()}
        >
          {t('loadMore')}
        </Button>
      )}
    </div>
  );
}

/** Trek izohlari: ro'yxat (yangilari birinchi), yozish, javob, layk, o'zinikini o'chirish, shikoyat. */
export function CommentsPanel({ trackId }: { trackId: string }) {
  const t = useTranslations('social');
  const [reporting, setReporting] = useState<CommentView | null>(null);
  const q = useCommentList(sk.comments(trackId), (cursor) =>
    api.social.comments.list(trackId, cursor),
  );
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <section aria-label={t('comments')} className="max-w-2xl space-y-6">
      <Composer trackId={trackId} />
      {q.isError ? (
        <ErrorState onRetry={() => void q.refetch()} />
      ) : q.isLoading ? (
        <div className="space-y-5">
          {[60, 80, 45].map((w) => (
            <div key={w} className="flex gap-3">
              <Skel className="size-9 shrink-0 rounded-full" />
              <div className="flex-1 space-y-2">
                <Skel className="h-4 w-32" />
                <Skel className={w > 70 ? 'h-4 w-4/5' : w > 50 ? 'h-4 w-3/5' : 'h-4 w-2/5'} />
              </div>
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={MessageCircle}
          title={t('emptyComments')}
          description={t('emptyCommentsHint')}
          className="rounded-2xl bg-surface"
        />
      ) : (
        <ul className="space-y-6">
          {items.map((c) => (
            <CommentItem key={c.id} comment={c} trackId={trackId} onReport={setReporting} />
          ))}
        </ul>
      )}
      {q.hasNextPage && (
        <Button
          variant="outline"
          size="sm"
          loading={q.isFetchingNextPage}
          onClick={() => void q.fetchNextPage()}
        >
          {t('loadMore')}
        </Button>
      )}
      <ReportDialog comment={reporting} onClose={() => setReporting(null)} />
    </section>
  );
}
