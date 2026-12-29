import { haptics } from '@/lib/haptics';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';
import { HeartButton } from '@/components/ui/HeartButton';
import { Cover } from '@/components/ui/Cover';
import { AiBadge } from '@/components/ui/AiBadge';
import { ExplicitBadge } from '@/components/ui/ExplicitBadge';
import { PlayPauseButton } from '@/components/ui/PlayPauseButton';
import { PressableScale } from '@/components/ui/PressableScale';
import { Text } from '@/components/ui/Text';
import { useTrackLike } from '@/components/player/useTrackLike';
import { skipNext } from '@/features/playback';
import { darken } from '@/lib/coverColor';
import { useCoverPalette } from '@/lib/coverPalette';
import { joinArtists } from '@/lib/format';
import { playerStore, useCurrentTrack, usePlayer } from '@/player';
import { usePlayerUi } from '@/stores/playerUi';
import { colors, layout, radius } from '@/theme';

const SWIPE_THRESHOLD = 70;

/** Tab bar ustidagi mini pleyer: bosish — to'liq pleyer, chap/o'ngga surish — trek almashtirish, yuqoriga — ochish. */
export function MiniPlayer() {
  const { t } = useTranslation();
  const track = useCurrentTrack();
  const cover = useCoverPalette(track?.coverUrl);
  const status = usePlayer((s) => s.status);
  const progress = usePlayer((s) => (s.duration > 0 ? Math.min(1, s.position / s.duration) : 0));
  const togglePlay = usePlayer((s) => s.togglePlay);
  const setExpanded = usePlayerUi((s) => s.setExpanded);
  const { liked, toggle } = useTrackLike(track);
  const { width } = useWindowDimensions();
  const reduce = useReducedMotion();
  const tx = useSharedValue(0);

  const change = (dir: 1 | -1) => {
    haptics.tap();
    if (dir === 1) void skipNext();
    else void playerStore.getState().previous({ skipRestart: true });
  };

  const pan = usePanGesture({
    minDistance: 8,
    onUpdate: (e) => {
      'worklet';
      if (Math.abs(e.translationX) > Math.abs(e.translationY)) tx.value = e.translationX;
    },
    onDeactivate: (e) => {
      'worklet';
      const horizontal = Math.abs(e.translationX) > Math.abs(e.translationY);
      if (!horizontal && e.translationY < -30) {
        tx.value = withSpring(0);
        runOnJS(setExpanded)(true);
        return;
      }
      if (horizontal && Math.abs(e.translationX) > SWIPE_THRESHOLD) {
        const dir = e.translationX < 0 ? 1 : -1;
        tx.value = withTiming(-dir * width, { duration: reduce ? 0 : 160 }, () => {
          tx.value = dir * width * 0.6;
          tx.value = withSpring(0, { damping: 18, stiffness: 180 });
        });
        runOnJS(change)(dir as 1 | -1);
        return;
      }
      tx.value = withSpring(0, { damping: 18, stiffness: 220 });
    },
  });

  const contentStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: tx.value }],
    opacity: interpolate(Math.abs(tx.value), [0, width * 0.6], [1, 0.2]),
  }));

  if (!track) return null;
  const bg = darken(cover.color, 0.55);

  return (
    <View style={styles.wrap}>
      <GestureDetector gesture={pan}>
        <View testID="mini-player" style={[styles.card, { backgroundColor: bg }]}>
          <PressableScale
            testID="mini-player-open"
            style={styles.main}
            scaleTo={0.98}
            onPress={() => setExpanded(true)}
            accessibilityLabel={`${t('player.openPlayer')}: ${track.title}, ${joinArtists(track.artists)}`}
            accessibilityHint={t('player.swipeHint')}
          >
            <Animated.View style={[styles.row, contentStyle]}>
              <Cover uri={track.coverUrl} size={44} radius={6} />
              <View style={styles.meta}>
                <Text variant="label" numberOfLines={1}>
                  {track.title}
                </Text>
                <View style={styles.subRow}>
                  {track.explicit ? <ExplicitBadge /> : null}
                  {track.ai ? <AiBadge /> : null}
                  <Text variant="caption" numberOfLines={1} style={styles.flex}>
                    {joinArtists(track.artists)}
                  </Text>
                </View>
              </View>
            </Animated.View>
          </PressableScale>
          <HeartButton liked={liked} onToggle={toggle} size={22} />
          <PlayPauseButton
            testID="mini-player-toggle"
            playing={status === 'playing'}
            loading={status === 'loading'}
            onPress={() => void togglePlay()}
            size={44}
            variant="plain"
          />
          <View
            style={styles.track}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            <View style={[styles.fill, { width: `${progress * 100}%` }]} />
          </View>
        </View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: 8, paddingBottom: 8 },
  card: {
    height: layout.miniPlayerHeight,
    borderRadius: radius.md,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 8,
    paddingRight: 4,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  main: { flex: 1, height: '100%', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  meta: { flex: 1, gap: 2 },
  subRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  flex: { flex: 1 },
  track: {
    position: 'absolute',
    left: 10,
    right: 10,
    bottom: 0,
    height: 2,
    backgroundColor: 'rgba(255,255,255,0.18)',
    borderRadius: 1,
  },
  fill: { height: 2, backgroundColor: colors.accent, borderRadius: 1 },
});
