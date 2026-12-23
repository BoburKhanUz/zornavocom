import { formatDate, type Locale } from '@zornavo/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { reportHref } from '@/account/api';
import { useAccountT } from '@/account/i18n';
import { DetailLayout } from '@/components/DetailLayout';
import { DetailError, DetailSkeleton } from '@/components/DetailSkeleton';
import { IconButton } from '@/components/ui/IconButton';
import { EmptyState } from '@/components/ui/StateViews';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { Text } from '@/components/ui/Text';
import { PlaylistTile, ToggleChip } from '@/social/components';
import { useFollowUser, usePublicUser, useUserPlaylists } from '@/social/hooks';
import { useSocialT } from '@/social/i18n';
import { shareTarget } from '@/social/share';
import { useAuth } from '@/stores/auth';
import { colors } from '@/theme';

/** Ommaviy foydalanuvchi profili: obunachilar, ommaviy pleylistlar, obuna va ulashish. */
export default function UserScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, locale } = useSocialT();
  const { t: ta } = useAccountT();
  const { width } = useWindowDimensions();
  const authed = useAuth((s) => s.status === 'authed');
  const q = usePublicUser(id);
  const playlists = useUserPlaylists(id);
  const follow = useFollowUser(id);

  if (q.isPending) return <DetailSkeleton />;
  if (q.isError) return <DetailError error={q.error} onRetry={() => void q.refetch()} />;
  const u = q.data;
  const following = follow.isPending ? Boolean(follow.variables) : u.isFollowing;
  const since = formatDate(`${u.memberSince}-15T12:00:00Z`, locale as Locale, { month: 'long', day: false });
  const tile = Math.floor((Math.min(width, 1000) - 16 * 2 - 12) / 2);

  return (
    <DetailLayout
      title={u.displayName}
      coverUri={u.avatarUrl}
      round
      overline={t('profileLabel')}
      refreshing={q.isRefetching}
      onRefresh={() => void q.refetch()}
      subtitle={
        <>
          <Text variant="caption">
            {[t('followers', { count: u.followerCount }), t('followingCount', { count: u.followingCount }), t('publicPlaylistsCount', { count: u.publicPlaylistCount })].join(' · ')}
          </Text>
          <Text variant="caption">{t('memberSince', { date: since })}</Text>
        </>
      }
      actions={
        <>
          {!u.isSelf ? (
            <ToggleChip
              on={following}
              busy={follow.isPending}
              labelOn={t('following')}
              labelOff={t('follow')}
              onPress={() => (authed ? follow.mutate(!u.isFollowing) : router.push('/login'))}
            />
          ) : null}
          <IconButton icon="share-social-outline" label={t('share')} color={colors.textSecondary} onPress={() => void shareTarget('user', u.id, u.displayName)} />
          {!u.isSelf ? (
            <IconButton icon="flag-outline" label={ta('report.action')} color={colors.textSecondary} onPress={() => router.push(reportHref('user', u.id, u.displayName))} />
          ) : null}
          <View style={styles.flex} />
        </>
      }
    >
      <SectionHeader title={t('publicPlaylists')} />
      {playlists.data && playlists.data.length === 0 ? (
        <EmptyState icon="musical-notes-outline" title={t('noPublicPlaylists')} />
      ) : (
        <View style={styles.grid}>
          {(playlists.data ?? []).map((p) => (
            <PlaylistTile key={p.id} p={p} size={tile} />
          ))}
        </View>
      )}
    </DetailLayout>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, paddingHorizontal: 16, rowGap: 20 },
});
