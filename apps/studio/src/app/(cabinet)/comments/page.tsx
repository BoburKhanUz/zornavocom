'use client';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, Eye, EyeOff, Heart, MessageSquare, Pin, PinOff, Reply } from 'lucide-react';
import type { FanComment } from '@zornavo/shared';
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardBody,
  EmptyState,
  PageHeader,
  Segmented,
  Skeleton,
  Textarea,
  formatDateTime,
  toast,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { errorMessage, getApi } from '@/lib/api';
import type { CommentAction } from '@/lib/api-gaps';

/** API ro'yxati `status`/`isPinned` ni ham qaytaradi (StudioFanComment); mock'da bo'lmasa — oddiy ko'rinadigan izoh. */
type Moderated = FanComment & { status?: string; isPinned?: boolean };
import { useSession } from '@/components/session';

function CommentItem({ c }: { c: Moderated }) {
  const { t, locale } = useT();
  const { ctx } = useSession();
  const api = getApi();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState('');
  const m = useMutation({
    mutationFn: () => api.replyComment(c.id, body.trim()),
    onMutate: async () => {
      // Optimistik yangilash
      const prev = qc.getQueryData<FanComment[]>(['comments']);
      qc.setQueryData<FanComment[]>(['comments'], (list) =>
        list?.map((x) =>
          x.id === c.id
            ? { ...x, reply: { body: body.trim(), createdAt: new Date().toISOString() } }
            : x,
        ),
      );
      return { prev };
    },
    onError: (_e, _v, ctx2) => {
      qc.setQueryData(['comments'], ctx2?.prev);
      toast.error(t('common.error'));
    },
    onSuccess: () => {
      toast.success(t('comments.replied'));
      setOpen(false);
      setBody('');
    },
  });
  const hidden = c.status === 'hidden';
  const mod = useMutation({
    mutationFn: (action: CommentAction) => api.moderateComment(c.id, action),
    onSuccess: (_r, action) => {
      qc.setQueryData<Moderated[]>(['comments'], (list) =>
        list?.map((x) => {
          if (action === 'pin')
            return x.id === c.id
              ? { ...x, isPinned: true }
              : x.trackId === c.trackId
                ? { ...x, isPinned: false }
                : x;
          if (x.id !== c.id) return x;
          if (action === 'unpin') return { ...x, isPinned: false };
          return {
            ...x,
            status: action === 'hide' ? 'hidden' : 'published',
            isPinned: action === 'hide' ? false : x.isPinned,
          };
        }),
      );
      toast.success(t(`commentsX.done.${action}`));
    },
    onError: (e) => toast.error(errorMessage(t, e)),
  });
  return (
    <Card className={hidden ? 'opacity-70' : undefined}>
      <CardBody className="flex gap-3">
        <Avatar name={c.authorName} size={40} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-semibold text-fg">{c.authorName}</span>
            {c.isPinned && (
              <Badge tone="accent">
                <Pin className="size-3" /> {t('commentsX.pinned')}
              </Badge>
            )}
            {hidden && (
              <Badge tone="neutral">
                <EyeOff className="size-3" /> {t('commentsX.hidden')}
              </Badge>
            )}
            <span className="text-xs text-fg-subtle">
              {t('comments.on', { track: c.trackTitle })} · {formatDateTime(c.createdAt, locale)}
            </span>
          </div>
          <p className="mt-1 whitespace-pre-line break-words text-sm text-fg-muted">{c.body}</p>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fg-subtle">
            <span className="inline-flex items-center gap-1">
              <Heart className="size-3.5" /> {c.likes}
            </span>
            {!c.reply && !open && (
              <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
                <Reply /> {t('comments.reply')}
              </Button>
            )}
            {!hidden && (
              <Button
                variant="ghost"
                size="sm"
                loading={mod.isPending && (mod.variables === 'pin' || mod.variables === 'unpin')}
                onClick={() => mod.mutate(c.isPinned ? 'unpin' : 'pin')}
              >
                {c.isPinned ? <PinOff /> : <Pin />}{' '}
                {t(c.isPinned ? 'commentsX.unpin' : 'commentsX.pin')}
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              loading={mod.isPending && (mod.variables === 'hide' || mod.variables === 'unhide')}
              onClick={() => mod.mutate(hidden ? 'unhide' : 'hide')}
            >
              {hidden ? <Eye /> : <EyeOff />} {t(hidden ? 'commentsX.unhide' : 'commentsX.hide')}
            </Button>
          </div>
          {c.reply && (
            <div className="mt-3 rounded-lg border-l-2 border-accent bg-white/[0.03] px-3 py-2">
              <p className="flex items-center gap-1 text-xs font-semibold text-fg">
                {ctx.artist?.name} <BadgeCheck className="size-3.5 text-accent" />{' '}
                <span className="font-normal text-fg-subtle">· {t('comments.yourReply')}</span>
              </p>
              <p className="mt-0.5 whitespace-pre-line break-words text-sm text-fg-muted">
                {c.reply.body}
              </p>
            </div>
          )}
          {open && (
            <form
              className="mt-3 flex flex-col gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (body.trim()) m.mutate();
              }}
            >
              <Textarea
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder={t('comments.replyPlaceholder')}
                maxLength={1000}
                autoFocus
                rows={3}
                aria-label={t('comments.reply')}
              />
              <div className="flex justify-end gap-2">
                <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
                  {t('common.cancel')}
                </Button>
                <Button type="submit" size="sm" disabled={!body.trim()} loading={m.isPending}>
                  {t('comments.send')}
                </Button>
              </div>
            </form>
          )}
        </div>
      </CardBody>
    </Card>
  );
}

export default function CommentsPage() {
  const { t } = useT();
  const api = getApi();
  const q = useQuery({ queryKey: ['comments'], queryFn: () => api.comments() });
  const [filter, setFilter] = useState<'unanswered' | 'all'>('unanswered');
  const list = (q.data ?? []).filter((c) => filter === 'all' || !c.reply);
  return (
    <>
      <PageHeader
        title={t('comments.title')}
        description={t('comments.subtitle')}
        actions={
          <Segmented
            label={t('common.filter')}
            value={filter}
            onChange={setFilter}
            options={[
              {
                value: 'unanswered',
                label: `${t('comments.unanswered')} (${(q.data ?? []).filter((c) => !c.reply).length})`,
              },
              { value: 'all', label: t('comments.all') },
            ]}
          />
        }
      />
      <div className="flex max-w-3xl flex-col gap-3">
        {q.isLoading &&
          Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-28 rounded-xl" />)}
        {!q.isLoading && list.length === 0 && (
          <Card>
            <EmptyState
              icon={<MessageSquare />}
              title={t('comments.emptyTitle')}
              description={t('comments.emptyBody')}
            />
          </Card>
        )}
        {list.map((c) => (
          <CommentItem key={c.id} c={c} />
        ))}
      </div>
    </>
  );
}
