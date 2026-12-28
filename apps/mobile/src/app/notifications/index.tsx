import type { ClientNotification, NotificationType } from '@zornavo/shared';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { useChromeInset } from '@/components/chrome/useChromeInset';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Icon, type IconName } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { PressableScale } from '@/components/ui/PressableScale';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState, ErrorState } from '@/components/ui/StateViews';
import { Text } from '@/components/ui/Text';
import { notificationText, relativeTime } from '@/features/notificationText';
import { openNotificationTarget } from '@/features/notifications/openNotification';
import {
  useNotificationActions,
  useNotificationsList,
  useUnreadCount,
} from '@/features/notifications/queries';
import { useAuth } from '@/stores/auth';
import { colors, radius, contentColumn } from '@/theme';

const TYPE_ICON: Record<NotificationType, IconName> = {
  new_release: 'disc-outline',
  comment_reply: 'chatbubble-outline',
  comment_like: 'heart-outline',
  new_follower: 'person-add-outline',
  moderation_result: 'shield-checkmark-outline',
  contract_required: 'document-text-outline',
  label_invitation: 'business-outline',
  subscription: 'diamond-outline',
  payment: 'card-outline',
  payout: 'wallet-outline',
  royalty_statement: 'bar-chart-outline',
  artist_weekly: 'bar-chart-outline',
  support: 'help-buoy-outline',
  system: 'information-circle-outline',
  marketing: 'megaphone-outline',
};
const iconFor = (n: ClientNotification): IconName =>
  n.titleKey.startsWith('notifications.security.')
    ? 'shield-outline'
    : (TYPE_ICON[n.type] ?? 'notifications-outline');
/** Tor telefonlarda amallar ustma-ust: matn ustuniga ~90 emas, ~135 dp qoladi. */
const NARROW = 375;
const isRead = (n: ClientNotification) => n.read ?? Boolean(n.readAt);

function Row({ n }: { n: ClientNotification }) {
  const { t, i18n } = useTranslation();
  const { markRead, remove } = useNotificationActions();
  const { width } = useWindowDimensions();
  const { title, body } = notificationText(n, t, i18n.language);
  const rel = relativeTime(n.createdAt, i18n.language);
  const when =
    rel.kind === 'justNow'
      ? t('inbox.justNow')
      : rel.kind === 'yesterday'
        ? t('inbox.ago_yesterday')
        : rel.kind === 'date'
          ? rel.text
          : t(`inbox.ago_${rel.kind}`, { count: rel.count });
  const read = isRead(n);
  const open = () => {
    if (!read) markRead.mutate([n.id]);
    openNotificationTarget(n);
  };
  return (
    <View style={[styles.row, !read && styles.rowUnread]} testID="notification-item">
      <PressableScale
        style={styles.rowMain}
        onPress={open}
        scaleTo={0.98}
        accessibilityRole="button"
        accessibilityLabel={[title, body, when, read ? null : t('inbox.unreadDot')]
          .filter(Boolean)
          .join('. ')}
      >
        <View style={[styles.icon, !read && styles.iconUnread]}>
          <Icon name={iconFor(n)} size={20} color={read ? colors.textSecondary : colors.accent} />
        </View>
        <View style={styles.rowText}>
          <Text variant="bodyStrong" numberOfLines={2} style={read ? styles.titleRead : null}>
            {title}
          </Text>
          {body ? (
            <Text variant="caption" numberOfLines={3}>
              {body}
            </Text>
          ) : null}
          <Text variant="caption" color={colors.textMuted} style={styles.time}>
            {when}
          </Text>
        </View>
        {!read ? <View style={styles.dot} /> : null}
      </PressableScale>
      <View style={[styles.actions, width < NARROW && styles.actionsNarrow]}>
        {!read ? (
          <IconButton
            icon="checkmark-done-outline"
            size={20}
            color={colors.textSecondary}
            label={t('inbox.markRead')}
            onPress={() => markRead.mutate([n.id])}
          />
        ) : null}
        <IconButton
          testID="notification-delete"
          icon="trash-outline"
          size={20}
          color={colors.textSecondary}
          label={t('inbox.delete')}
          onPress={() => remove.mutate(n)}
        />
      </View>
    </View>
  );
}

function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <PressableScale
      onPress={onPress}
      hitSlop={{ top: 5, bottom: 5 }}
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      style={[styles.chip, active && styles.chipActive]}
    >
      <Text variant="label" color={active ? colors.onAccent : colors.text}>
        {label}
      </Text>
    </PressableScale>
  );
}

/** Ilova ichidagi bildirishnomalar: keyset sahifalash, o'qildi/hammasi/o'chirish, bosilganda — tegishli ekran. */
export default function NotificationsScreen() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const bottom = useChromeInset();
  const authed = useAuth((s) => s.status === 'authed');
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const list = useNotificationsList(filter);
  const { data: unread = 0, refetch: refetchUnread } = useUnreadCount();
  const { markAllRead } = useNotificationActions();
  const [refreshing, setRefreshing] = useState(false);
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([list.refetch(), refetchUnread()]);
    setRefreshing(false);
  }, [list, refetchUnread]);

  const header = (
    <ScreenHeader
      title={t('inbox.title')}
      right={
        <View style={styles.headerActions}>
          {authed ? (
            <IconButton
              testID="mark-all-read"
              icon="checkmark-done-outline"
              label={t('inbox.markAllRead')}
              disabled={unread === 0 || markAllRead.isPending}
              onPress={() => markAllRead.mutate()}
            />
          ) : null}
          {authed ? (
            <IconButton
              icon="options-outline"
              label={t('inbox.settings')}
              onPress={() => router.push('/notifications/settings')}
            />
          ) : null}
          <IconButton
            icon="close"
            label={t('common.close')}
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
          />
        </View>
      }
    />
  );

  if (!authed) {
    return (
      <View style={[styles.root, { paddingTop: insets.top }]}>
        {header}
        <EmptyState
          icon="notifications-outline"
          title={t('inbox.loginTitle')}
          hint={t('inbox.loginHint')}
          actionLabel={t('profile.loginCta')}
          onAction={() => router.push('/login')}
        />
      </View>
    );
  }

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      {header}
      <View style={styles.chips} accessibilityRole="tablist">
        <Chip label={t('inbox.all')} active={filter === 'all'} onPress={() => setFilter('all')} />
        <Chip
          label={
            unread > 0
              ? `${t('inbox.unread')} · ${unread > 99 ? '99+' : unread}`
              : t('inbox.unread')
          }
          active={filter === 'unread'}
          onPress={() => setFilter('unread')}
        />
      </View>
      {list.isPending ? (
        <View style={styles.skeletons}>
          {[0, 1, 2, 3, 4].map((i) => (
            <View key={i} style={styles.skelRow}>
              <Skeleton width={40} height={40} round />
              <View style={styles.rowText}>
                <Skeleton width="70%" height={14} />
                <Skeleton width="90%" height={12} />
              </View>
            </View>
          ))}
        </View>
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(n) => n.id}
          renderItem={({ item }) => <Row n={item} />}
          contentContainerStyle={[
            styles.listContent,
            contentColumn,
            { paddingBottom: bottom + 24 },
            items.length === 0 && styles.flexGrow,
          ]}
          onEndReachedThreshold={0.5}
          onEndReached={() => {
            if (list.hasNextPage && !list.isFetchingNextPage) void list.fetchNextPage();
          }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={colors.accent}
              colors={[colors.accent]}
            />
          }
          ListEmptyComponent={
            filter === 'unread' ? (
              <EmptyState icon="checkmark-done-outline" title={t('inbox.emptyUnread')} />
            ) : (
              <EmptyState
                icon="notifications-off-outline"
                title={t('inbox.empty')}
                hint={t('inbox.emptyHint')}
              />
            )
          }
          ListFooterComponent={
            list.isFetchingNextPage ? (
              <Skeleton width="100%" height={56} style={styles.footer} />
            ) : undefined
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  headerActions: { flexDirection: 'row', alignItems: 'center', marginRight: -10 },
  chips: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingBottom: 12 },
  chip: {
    paddingHorizontal: 14,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipActive: { backgroundColor: colors.accent },
  listContent: { paddingHorizontal: 12, gap: 4 },
  flexGrow: { flexGrow: 1 },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderRadius: radius.lg,
    paddingLeft: 10,
    paddingVertical: 6,
  },
  rowUnread: { backgroundColor: 'rgba(250,204,21,0.07)' },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 6 },
  icon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceRaised,
  },
  iconUnread: { backgroundColor: 'rgba(250,204,21,0.15)' },
  rowText: { flex: 1, gap: 3 },
  titleRead: { fontFamily: 'Inter_500Medium' },
  time: { marginTop: 2, fontSize: 12 },
  dot: { width: 9, height: 9, borderRadius: 5, backgroundColor: colors.accent, marginTop: 8 },
  actions: { flexDirection: 'row', alignItems: 'center' },
  actionsNarrow: { flexDirection: 'column' },
  skeletons: { paddingHorizontal: 16, gap: 18, paddingTop: 8 },
  skelRow: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  footer: { marginTop: 8, borderRadius: radius.lg },
});
