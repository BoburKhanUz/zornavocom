import type { CommentView, ReportInput } from '@zornavo/shared';
import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { isApiError } from '@/api/errors';
import { queryClient } from '@/api/hooks';
import { Button } from '@/components/ui/Button';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { PressableScale } from '@/components/ui/PressableScale';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState, ErrorState } from '@/components/ui/StateViews';
import { Text } from '@/components/ui/Text';
import { SheetRow } from '@/components/sheets/SheetRow';
import { relativeTime } from '@/features/notificationText';
import { apiErrorText } from '@/i18n';
import { useAuth } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { colors, noOutline, radius } from '@/theme';
import { socialApi } from './api';
import { sk } from './hooks';
import { useSocialT } from './i18n';

/** Izohga oid shikoyat sabablari (web bilan bir xil). */
export const COMMENT_REPORT_REASONS = [
  'spam',
  'abuse',
  'hate',
  'sexual',
  'violence',
  'other',
] as const satisfies readonly ReportInput['reason'][];

const errorText = (e: unknown, fallback: string) =>
  (isApiError(e) ? apiErrorText(e.code, e.details) : null) ?? fallback;

function When({ iso }: { iso: string }) {
  const { t, i18n } = useTranslation();
  const rel = relativeTime(iso, i18n.language);
  const text =
    rel.kind === 'justNow'
      ? t('inbox.justNow')
      : rel.kind === 'yesterday'
        ? t('inbox.ago_yesterday')
        : rel.kind === 'date'
          ? rel.text
          : t(`inbox.ago_${rel.kind}`, { count: rel.count });
  return <Text variant="caption">{text}</Text>;
}

function Avatar({ name, artist }: { name: string; artist: boolean }) {
  return (
    <View style={[styles.avatar, artist ? styles.avatarArtist : null]} accessible={false}>
      <Text variant="label" color={artist ? colors.onAccent : colors.text}>
        {(name.trim()[0] ?? '?').toUpperCase()}
      </Text>
    </View>
  );
}

function CommentRow({
  c,
  trackId,
  onReply,
  onMore,
  isReply,
}: {
  c: CommentView;
  trackId: string;
  onReply: (c: CommentView) => void;
  onMore: (c: CommentView) => void;
  isReply?: boolean;
}) {
  const { t } = useSocialT();
  const authed = useAuth((s) => s.status === 'authed');
  const [liked, setLiked] = useState(c.liked);
  const [count, setCount] = useState(c.likeCount);
  const [showReplies, setShowReplies] = useState(false);
  const like = useMutation({
    mutationFn: (on: boolean) => socialApi.comments.like(c.id, on),
    onMutate: (on) => {
      setLiked(on);
      setCount((n) => Math.max(0, n + (on ? 1 : -1)));
    },
    onSuccess: (r) => setCount(r.count),
    onError: (_e, on) => {
      setLiked(!on);
      setCount((n) => Math.max(0, n + (on ? -1 : 1)));
      toast({ message: t('actionFailed'), tone: 'error' });
    },
  });
  const name =
    c.isArtistReply && c.artist ? c.artist.name : c.isOwn ? t('you') : c.user.displayName;
  return (
    <View style={[styles.comment, isReply ? styles.reply : null]}>
      <Avatar name={name} artist={c.isArtistReply} />
      <View style={styles.commentBody}>
        <View style={styles.metaRow}>
          {c.isArtistReply || c.isOwn ? (
            <Text variant="label" numberOfLines={1} style={styles.shrink}>
              {name}
            </Text>
          ) : (
            <PressableScale
              onPress={() => router.push(`/user/${c.user.id}`)}
              accessibilityRole="link"
              style={styles.shrink}
            >
              <Text variant="label" numberOfLines={1}>
                {name}
              </Text>
            </PressableScale>
          )}
          {c.isArtistReply ? (
            <View style={styles.badge}>
              <Text variant="overline" color={colors.onAccent}>
                {t('artistBadge')}
              </Text>
            </View>
          ) : null}
          <When iso={c.createdAt} />
        </View>
        <Text variant="body" selectable>
          {c.body}
        </Text>
        {c.status === 'pending' ? (
          <View style={styles.pending}>
            <Icon name="time-outline" size={14} color={colors.warning} />
            <Text variant="caption" color={colors.warning} style={styles.shrink}>
              {t('pending')}
            </Text>
          </View>
        ) : null}
        <View style={styles.actions}>
          <PressableScale
            onPress={() => (authed ? like.mutate(!liked) : router.push('/login'))}
            style={styles.action}
            hitSlop={4}
            accessibilityRole="button"
            accessibilityLabel={liked ? t('unlikeComment') : t('likeComment')}
            accessibilityState={{ selected: liked }}
            disabled={c.status === 'pending'}
          >
            <Icon
              name={liked ? 'heart' : 'heart-outline'}
              size={16}
              color={liked ? colors.accent : colors.textSecondary}
            />
            {count > 0 ? <Text variant="caption">{count}</Text> : null}
          </PressableScale>
          {!isReply && c.status === 'published' ? (
            <PressableScale
              onPress={() => onReply(c)}
              hitSlop={4}
              style={styles.action}
              accessibilityRole="button"
            >
              <Text variant="caption" color={colors.textSecondary}>
                {t('reply')}
              </Text>
            </PressableScale>
          ) : null}
          <View style={styles.flex} />
          {authed ? (
            <IconButton
              icon="ellipsis-horizontal"
              size={18}
              box={36}
              color={colors.textMuted}
              label={t('commentActions')}
              onPress={() => onMore(c)}
            />
          ) : null}
        </View>
        {!isReply && c.replyCount > 0 ? (
          <PressableScale
            onPress={() => setShowReplies((v) => !v)}
            hitSlop={6}
            style={styles.toggleReplies}
            accessibilityRole="button"
            accessibilityState={{ expanded: showReplies }}
          >
            <Text variant="caption" color={colors.accent}>
              {showReplies ? t('hideReplies') : t('showReplies', { count: c.replyCount })}
            </Text>
          </PressableScale>
        ) : null}
        {showReplies ? <Replies rootId={c.id} trackId={trackId} onMore={onMore} /> : null}
      </View>
    </View>
  );
}

function Replies({
  rootId,
  trackId,
  onMore,
}: {
  rootId: string;
  trackId: string;
  onMore: (c: CommentView) => void;
}) {
  const q = useQuery({
    queryKey: sk.replies(rootId),
    queryFn: () => socialApi.comments.replies(rootId),
  });
  if (q.isPending) return <Skeleton width="70%" height={40} />;
  if (q.isError) return null;
  return (
    <View>
      {q.data.items.map((r) => (
        <CommentRow
          key={r.id}
          c={r}
          trackId={trackId}
          isReply
          onReply={() => undefined}
          onMore={onMore}
        />
      ))}
    </View>
  );
}

function ReportSheet({ comment, onClose }: { comment: CommentView | null; onClose: () => void }) {
  const { t } = useSocialT();
  const [reason, setReason] = useState<ReportInput['reason']>('spam');
  const [details, setDetails] = useState('');
  const report = useMutation({
    mutationFn: () =>
      socialApi.comments.report(comment!.id, {
        reason,
        ...(details.trim() ? { details: details.trim() } : {}),
      }),
    onSuccess: () => {
      toast({ message: t('reported'), tone: 'success' });
      setDetails('');
      onClose();
    },
    onError: (e) => toast({ message: errorText(e, t('actionFailed')), tone: 'error' }),
  });
  return (
    <BottomSheet visible={comment !== null} onClose={onClose} scrollable={false}>
      <ScrollView keyboardShouldPersistTaps="handled">
        <Text variant="subheading" style={styles.sheetTitle}>
          {t('reportTitle')}
        </Text>
        <Text variant="caption" style={styles.sheetHint}>
          {t('reportHint')}
        </Text>
        {COMMENT_REPORT_REASONS.map((r) => (
          <SheetRow
            key={r}
            label={t(`reason.${r}`)}
            selected={reason === r}
            onPress={() => setReason(r)}
          />
        ))}
        <TextInput
          value={details}
          onChangeText={setDetails}
          placeholder={t('reportDetails')}
          placeholderTextColor={colors.textMuted}
          accessibilityLabel={t('reportDetails')}
          maxLength={2000}
          multiline
          style={[styles.input, styles.details]}
        />
        <View style={styles.sheetActions}>
          <Button
            title={t('reportSubmit')}
            loading={report.isPending}
            onPress={() => report.mutate()}
            fullWidth
          />
        </View>
      </ScrollView>
    </BottomSheet>
  );
}

/** Trek izohlari: ro'yxat, javoblar, yoqtirish, o'z izohini o'chirish va shikoyat. */
export function CommentsPanel({ trackId }: { trackId: string }) {
  const { t } = useSocialT();
  const { t: tc } = useTranslation();
  const authed = useAuth((s) => s.status === 'authed');
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<CommentView | null>(null);
  const [menuFor, setMenuFor] = useState<CommentView | null>(null);
  const [reportFor, setReportFor] = useState<CommentView | null>(null);
  const q = useInfiniteQuery({
    queryKey: sk.comments(trackId),
    queryFn: ({ pageParam }) => socialApi.comments.list(trackId, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (p) => p.nextCursor ?? undefined,
  });
  const refresh = (rootId?: string | null) => {
    void queryClient.invalidateQueries({ queryKey: sk.comments(trackId) });
    if (rootId) void queryClient.invalidateQueries({ queryKey: sk.replies(rootId) });
  };
  const post = useMutation({
    mutationFn: () =>
      socialApi.comments.create(trackId, {
        body: text.trim(),
        ...(replyTo ? { parentId: replyTo.id } : {}),
      }),
    onSuccess: (c) => {
      setText('');
      setReplyTo(null);
      toast({
        message: t(c.status === 'pending' ? 'commentPending' : 'commentPosted'),
        tone: 'success',
      });
      refresh(c.rootId);
    },
    onError: (e) => toast({ message: errorText(e, t('actionFailed')), tone: 'error' }),
  });
  const remove = useMutation({
    mutationFn: (c: CommentView) => socialApi.comments.remove(c.id),
    onSuccess: (_r, c) => {
      toast({ message: t('commentDeleted'), tone: 'success' });
      refresh(c.rootId);
    },
    onError: (e) => toast({ message: errorText(e, t('actionFailed')), tone: 'error' }),
  });
  const confirmDelete = (c: CommentView) => {
    if (Platform.OS === 'web') {
      remove.mutate(c);
      return;
    }
    Alert.alert(t('delete'), c.body.slice(0, 120), [
      { text: tc('common.cancel'), style: 'cancel' },
      { text: t('delete'), style: 'destructive', onPress: () => remove.mutate(c) },
    ]);
  };
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'web' ? undefined : 'padding'}
    >
      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
      >
        {q.isPending ? (
          [0, 1, 2].map((i) => <Skeleton key={i} width="100%" height={64} style={styles.sk} />)
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : items.length === 0 ? (
          <EmptyState
            icon="chatbubbles-outline"
            title={t('emptyComments')}
            hint={t('emptyCommentsHint')}
          />
        ) : (
          items.map((c) => (
            <CommentRow
              key={c.id}
              c={c}
              trackId={trackId}
              onReply={setReplyTo}
              onMore={setMenuFor}
            />
          ))
        )}
        {q.hasNextPage ? (
          <Button
            title={t('loadMore')}
            kind="ghost"
            size="sm"
            loading={q.isFetchingNextPage}
            onPress={() => void q.fetchNextPage()}
          />
        ) : null}
      </ScrollView>
      {authed ? (
        <View style={styles.composer}>
          {replyTo ? (
            <View style={styles.replyingRow}>
              <Text variant="caption" numberOfLines={1} style={styles.flex}>
                {t('replyingTo', {
                  name:
                    replyTo.isArtistReply && replyTo.artist
                      ? replyTo.artist.name
                      : replyTo.user.displayName,
                })}
              </Text>
              <IconButton
                icon="close"
                size={16}
                box={32}
                label={tc('common.cancel')}
                onPress={() => setReplyTo(null)}
              />
            </View>
          ) : null}
          <View style={styles.composerRow}>
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder={replyTo ? t('replyPlaceholder') : t('commentPlaceholder')}
              placeholderTextColor={colors.textMuted}
              accessibilityLabel={t('commentLabel')}
              maxLength={2000}
              multiline
              style={[styles.input, styles.flex]}
            />
            <IconButton
              icon="send"
              color={text.trim() ? colors.accent : colors.textMuted}
              label={t('post')}
              disabled={!text.trim() || post.isPending}
              onPress={() => post.mutate()}
            />
          </View>
        </View>
      ) : (
        <View style={styles.composer}>
          <Button
            title={t('loginToComment')}
            kind="secondary"
            onPress={() => router.push('/login')}
            fullWidth
          />
        </View>
      )}
      <BottomSheet visible={menuFor !== null} onClose={() => setMenuFor(null)}>
        {menuFor?.isOwn ? (
          <SheetRow
            icon="trash-outline"
            destructive
            label={t('delete')}
            onPress={() => {
              const c = menuFor;
              setMenuFor(null);
              confirmDelete(c);
            }}
          />
        ) : null}
        {menuFor && !menuFor.isOwn ? (
          <SheetRow
            icon="flag-outline"
            label={t('report')}
            onPress={() => {
              setReportFor(menuFor);
              setMenuFor(null);
            }}
          />
        ) : null}
      </BottomSheet>
      <ReportSheet comment={reportFor} onClose={() => setReportFor(null)} />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  shrink: { flexShrink: 1 },
  list: { paddingHorizontal: 16, paddingBottom: 16, gap: 4 },
  sk: { marginTop: 12, borderRadius: radius.md },
  comment: { flexDirection: 'row', gap: 10, paddingVertical: 10 },
  reply: { paddingVertical: 6 },
  avatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarArtist: { backgroundColor: colors.accent },
  commentBody: { flex: 1, gap: 4 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  badge: {
    backgroundColor: colors.accent,
    borderRadius: radius.full,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  pending: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 36,
    minWidth: 36,
    paddingRight: 8,
  },
  toggleReplies: { minHeight: 32, justifyContent: 'center' },
  composer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: colors.bg,
  },
  replyingRow: { flexDirection: 'row', alignItems: 'center', paddingLeft: 4 },
  composerRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 4 },
  input: {
    ...noOutline,
    minHeight: 44,
    maxHeight: 120,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceRaised,
    color: colors.text,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 15,
  },
  details: { marginHorizontal: 20, marginTop: 8, minHeight: 72 },
  sheetTitle: { paddingHorizontal: 20 },
  sheetHint: { paddingHorizontal: 20, paddingBottom: 8 },
  sheetActions: { padding: 20 },
});
