import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useFollowedArtists } from '@/api/listenerHooks';
import { StackScreen } from '@/components/StackScreen';
import { AiBadge } from '@/components/ui/AiBadge';
import { Cover } from '@/components/ui/Cover';
import { Icon } from '@/components/ui/Icon';
import { PressableScale } from '@/components/ui/PressableScale';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState, ErrorState } from '@/components/ui/StateViews';
import { Text } from '@/components/ui/Text';
import { useAuth } from '@/stores/auth';
import { useLibrary } from '@/stores/library';
import { colors } from '@/theme';

/** Kutubxona → Obunalar: server ro'yxati (`GET /me/following/artists`), boshqa qurilmadagi obunalar ham. */
export default function FollowingScreen() {
  const { t } = useTranslation('listener');
  const { t: tc } = useTranslation();
  const authed = useAuth((s) => s.status === 'authed');
  const q = useFollowedArtists();
  // Ekranda obunani bekor qilsa ro'yxatdan darhol chiqadi.
  const followed = useLibrary((s) => s.followedArtistIds);
  const items = (q.data ?? []).filter((a) => followed.length === 0 || followed.includes(a.id));

  if (!authed)
    return (
      <StackScreen title={t('follows.title')} fallback="/library">
        <EmptyState
          icon="lock-closed-outline"
          title={tc('errors.loginRequired')}
          actionLabel={tc('profile.loginCta')}
          onAction={() => router.push('/login')}
        />
      </StackScreen>
    );

  return (
    <StackScreen
      title={t('follows.title')}
      fallback="/library"
      refreshing={q.isRefetching}
      onRefresh={() => void q.refetch()}
    >
      {q.isPending ? (
        [0, 1, 2, 3].map((i) => (
          <View key={i} style={styles.row}>
            <Skeleton width={56} height={56} round />
            <Skeleton width="50%" height={16} />
          </View>
        ))
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          icon="people-outline"
          title={t('follows.empty')}
          hint={t('follows.emptyHint')}
          actionLabel={tc('library.findMusic')}
          onAction={() => router.navigate('/search')}
        />
      ) : (
        items.map((a) => (
          <PressableScale
            key={a.id}
            style={styles.row}
            onPress={() => router.push(`/artist/${a.id}`)}
            accessibilityRole="link"
            accessibilityLabel={a.ai ? `${a.name}, ${tc('common.aiArtist')}` : a.name}
            scaleTo={0.98}
          >
            <Cover uri={a.avatarUrl} size={56} round />
            <Text variant="bodyStrong" numberOfLines={1} style={styles.name}>
              {a.name}
            </Text>
            {a.verified ? (
              <Icon
                name="checkmark-circle"
                size={16}
                color={colors.accent}
                accessibilityLabel={tc('common.verified')}
              />
            ) : null}
            {a.ai ? <AiBadge kind="artist" /> : null}
            <Icon name="chevron-forward" size={18} color={colors.textMuted} />
          </PressableScale>
        ))
      )}
    </StackScreen>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 16,
    paddingVertical: 8,
    minHeight: 72,
  },
  name: { flex: 1 },
});
