import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { useTrack } from '@/api/hooks';
import { useChromeInset } from '@/components/chrome/useChromeInset';
import { DetailError } from '@/components/DetailSkeleton';
import { TrackMediaStrip } from '@/components/media/MediaExtras';
import { LyricsView } from '@/components/player/LyricsView';
import { useTrackLike } from '@/components/player/useTrackLike';
import { Cover } from '@/components/ui/Cover';
import { ExplicitBadge } from '@/components/ui/ExplicitBadge';
import { HeartButton } from '@/components/ui/HeartButton';
import { IconButton } from '@/components/ui/IconButton';
import { PlayPauseButton } from '@/components/ui/PlayPauseButton';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/StateViews';
import { Text } from '@/components/ui/Text';
import { playTracks } from '@/features/playback';
import { darken, getCoverColor } from '@/lib/coverColor';
import { joinArtists } from '@/lib/format';
import { usePlayer } from '@/player';
import { colors } from '@/theme';
import type { TrackDetail } from '@/api/types';

function Header({ track }: { track: TrackDetail }) {
  const { t } = useTranslation();
  const { liked, toggle } = useTrackLike(track);
  const isCurrent = usePlayer((s) => s.queue[s.index]?.id === track.id);
  const playing = usePlayer((s) => s.status === 'playing');
  const togglePlay = usePlayer((s) => s.togglePlay);
  return (
    <View style={styles.header}>
      <Cover uri={track.coverUrl} size={56} radius={6} label={t('a11y.cover', { title: track.title })} />
      <View style={styles.headerText}>
        <Text variant="subheading" numberOfLines={2} accessibilityRole="header">
          {track.title}
        </Text>
        <View style={styles.sub}>
          {track.explicit ? <ExplicitBadge /> : null}
          <Text variant="caption" numberOfLines={1} style={styles.flex}>
            {joinArtists(track.artists)}
          </Text>
        </View>
      </View>
      <HeartButton liked={liked} onToggle={toggle} />
      <PlayPauseButton size={48} playing={isCurrent && playing} onPress={() => (isCurrent ? void togglePlay() : void playTracks([track], 0, { source: track.title }))} />
    </View>
  );
}

/** Qo'shiq matni ekrani: joriy trek bo'lsa sinxron ajratiladi va satrga bosib o'tish mumkin. */
export default function TrackScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const bottom = useChromeInset();
  const q = useTrack(id);
  const isCurrent = usePlayer((s) => s.queue[s.index]?.id === id);
  const position = usePlayer((s) => (isCurrent ? s.position : 0));
  const seek = usePlayer((s) => s.seek);

  if (q.isError) return <DetailError error={q.error} onRetry={() => void q.refetch()} />;
  const base = getCoverColor(q.data?.coverUrl);

  return (
    <LinearGradient colors={[darken(base, 0.35), darken(base, 0.75), colors.bg]} locations={[0, 0.5, 1]} style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.top}>
        <IconButton icon="chevron-down" label={t('common.back')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
        <Text variant="overline" style={styles.topTitle}>
          {t('player.lyrics')}
        </Text>
        <View style={styles.spacer} />
      </View>
      {q.isPending ? (
        <View style={styles.pad}>
          <Skeleton width="100%" height={56} />
          {[80, 60, 90, 70, 50].map((w, i) => (
            <Skeleton key={i} width={`${w}%`} height={26} style={styles.skLine} />
          ))}
        </View>
      ) : (
        <>
          <Header track={q.data} />
          <TrackMediaStrip trackId={q.data.id} />
          <View style={[styles.flex, { paddingBottom: bottom }]}>
            {q.data.lyrics ? (
              <LyricsView lyrics={q.data.lyrics} positionSec={position} active={isCurrent} onSeek={isCurrent ? (s) => void seek(s) : undefined} />
            ) : (
              <EmptyState icon="document-text-outline" title={t('player.noLyrics')} />
            )}
          </View>
        </>
      )}
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  top: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, height: 52 },
  topTitle: { flex: 1, textAlign: 'center' },
  spacer: { width: 44 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  headerText: { flex: 1, gap: 4 },
  sub: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  pad: { paddingHorizontal: 16, gap: 8 },
  skLine: { marginTop: 14 },
});
