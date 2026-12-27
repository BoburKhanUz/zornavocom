import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { useChromeInset } from '@/components/chrome/useChromeInset';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Icon, type IconName } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { PressableScale } from '@/components/ui/PressableScale';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { EmptyState } from '@/components/ui/StateViews';
import { Text } from '@/components/ui/Text';
import { useAuth } from '@/stores/auth';
import { useDownloads } from '@/lib/offline/downloads';
import { useLibrary } from '@/stores/library';
import { useSheet } from '@/stores/sheet';
import { colors, radius, contentColumn } from '@/theme';
import { LibrarySocial } from '@/social/LibrarySocial';

function Row({
  icon,
  gradient,
  title,
  subtitle,
  onPress,
  trailing,
}: {
  icon: IconName;
  gradient: readonly [string, string];
  title: string;
  subtitle: string;
  onPress?: () => void;
  trailing?: ReactNode;
}) {
  return (
    <PressableScale
      style={styles.row}
      onPress={onPress}
      disabled={!onPress}
      scaleTo={0.98}
      accessibilityRole="link"
      accessibilityLabel={`${title}, ${subtitle}`}
    >
      <LinearGradient
        colors={gradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.tile}
      >
        <Icon name={icon} size={26} color={colors.text} />
      </LinearGradient>
      <View style={styles.meta}>
        <Text variant="bodyStrong" numberOfLines={1}>
          {title}
        </Text>
        <Text variant="caption" numberOfLines={2}>
          {subtitle}
        </Text>
      </View>
      {trailing ??
        (onPress ? <Icon name="chevron-forward" size={18} color={colors.textMuted} /> : null)}
    </PressableScale>
  );
}

export default function LibraryScreen() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const bottom = useChromeInset();
  const status = useAuth((s) => s.status);
  const likedCount = useLibrary((s) => s.likedIds.length);
  const historyCount = useLibrary((s) => s.history.length);
  const followCount = useLibrary((s) => s.followedArtistIds.length);
  const { t: tl } = useTranslation('listener');
  const downloadCount = useDownloads((s) => s.ids.length);
  const playlists = useLibrary((s) => s.playlists);
  const openSheet = useSheet((s) => s.open);

  if (status !== 'authed') {
    return (
      <View style={[styles.root, { paddingTop: insets.top }]}>
        <ScreenHeader title={t('library.title')} />
        <EmptyState
          icon="library-outline"
          title={t('library.guestTitle')}
          hint={t('library.guestHint')}
          actionLabel={t('profile.loginCta')}
          onAction={() => router.push('/login')}
        />
      </View>
    );
  }

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <ScreenHeader
        title={t('library.title')}
        right={
          <IconButton
            icon="add"
            size={28}
            label={t('library.createPlaylist')}
            onPress={() => openSheet({ kind: 'createPlaylist' })}
          />
        }
      />
      <ScrollView contentContainerStyle={[contentColumn, { paddingBottom: bottom + 24 }]}>
        <Row
          icon="heart"
          gradient={['#facc15', '#b45309']}
          title={t('library.liked')}
          subtitle={t('library.tracksCount', { count: likedCount })}
          onPress={() => router.push('/playlist/liked')}
        />
        <Row
          icon="time"
          gradient={['#3b82f6', '#1e3a8a']}
          title={t('library.history')}
          subtitle={t('library.tracksCount', { count: historyCount })}
          onPress={() => router.push('/playlist/history')}
        />
        <Row
          icon="people"
          gradient={['#10b981', '#065f46']}
          title={tl('follows.title')}
          subtitle={tl('follows.subtitle', { count: followCount })}
          onPress={() => router.push('/following')}
        />
        <Row
          icon="arrow-down-circle"
          gradient={['#3f3f46', '#18181b']}
          title={t('library.downloads')}
          subtitle={
            downloadCount > 0
              ? t('downloads.count', { count: downloadCount })
              : t('library.downloadsHint')
          }
          onPress={() => router.push('/playlist/downloads')}
        />
        <SectionHeader title={t('library.playlists')} />
        {playlists.length === 0 ? (
          <EmptyState
            icon="musical-notes-outline"
            title={t('library.emptyPlaylists')}
            actionLabel={t('library.createPlaylist')}
            onAction={() => openSheet({ kind: 'createPlaylist' })}
          />
        ) : (
          playlists.map((p) => (
            <Row
              key={p.id}
              icon="musical-notes"
              gradient={['#8b5cf6', '#4c1d95']}
              title={p.title}
              subtitle={`${t('library.byYou')} · ${t('library.tracksCount', { count: p.trackIds.length })}`}
              onPress={() => router.push(`/playlist/${p.id}`)}
            />
          ))
        )}
        <LibrarySocial />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 16,
    paddingVertical: 8,
    minHeight: 72,
  },
  tile: {
    width: 56,
    height: 56,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  meta: { flex: 1, gap: 3 },
});
