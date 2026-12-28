import type { TrackSummary } from '@zornavo/shared';
import { haptics } from '@/lib/haptics';
import { memo, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import Swipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import Animated, { interpolate, useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';
import { addToQueue } from '@/features/playback';
import { formatDuration, joinArtists } from '@/lib/format';
import { usePlayer } from '@/player';
import { useSheet } from '@/stores/sheet';
import { colors } from '@/theme';
import { Cover } from './ui/Cover';
import { Equalizer } from './ui/Equalizer';
import { AiBadge } from './ui/AiBadge';
import { ExplicitBadge } from './ui/ExplicitBadge';
import { Icon } from './ui/Icon';
import { IconButton } from './ui/IconButton';
import { PressableScale } from './ui/PressableScale';
import { Text } from './ui/Text';

function QueueAction({ progress }: { progress: SharedValue<number> }) {
  const style = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 0.6, 1], [0, 0.6, 1]),
    transform: [{ scale: interpolate(progress.value, [0, 1], [0.6, 1]) }],
  }));
  return (
    <View style={styles.swipeAction}>
      <Animated.View style={style}>
        <Icon name="list" size={24} color={colors.onAccent} />
      </Animated.View>
    </View>
  );
}

export interface TrackRowProps {
  track: TrackSummary;
  onPress: () => void;
  /** Albom ko'rinishida muqova o'rniga tartib raqami. */
  number?: number;
  showCover?: boolean;
  showDuration?: boolean;
}

/**
 * Trek qatori: bosish — ijro, uzoq bosish — amallar menyusi (haptik bilan),
 * o'ngga surish — navbatga qo'shish, "⋮" — menyu. Hozir yangrayotgan bo'lsa ekvalayzer.
 */
export const TrackRow = memo(function TrackRow({
  track,
  onPress,
  number,
  showCover = true,
  showDuration,
}: TrackRowProps) {
  const { t } = useTranslation();
  const isCurrent = usePlayer((s) => s.queue[s.index]?.id === track.id);
  const isPlaying = usePlayer((s) => s.status === 'playing');
  const openSheet = useSheet((s) => s.open);
  const swipe = useRef<SwipeableMethods>(null);
  const artists = joinArtists(track.artists);

  const openMenu = () => {
    haptics.medium();
    openSheet({ kind: 'track', track });
  };

  return (
    <Swipeable
      ref={swipe}
      friction={1.6}
      leftThreshold={72}
      overshootLeft={false}
      renderLeftActions={(progress) => <QueueAction progress={progress} />}
      onSwipeableWillOpen={() => {
        haptics.success();
        void addToQueue(track);
        setTimeout(() => swipe.current?.close(), 180);
      }}
    >
      {/* RN web: interaktiv element ichida interaktiv element (<button> ichida <button>) bo'lmasligi uchun "⋮"
          qator tugmasining qo'shnisi — umumiy ota View ichida. */}
      <View style={styles.row}>
        <PressableScale
          onPress={onPress}
          onLongPress={openMenu}
          delayLongPress={350}
          scaleTo={0.985}
          style={styles.main}
          accessibilityLabel={
            t('a11y.trackRow', { title: track.title, artist: artists }) +
            (track.explicit ? `, ${t('a11y.explicitBadge')}` : '') +
            (track.ai ? `, ${t('common.aiTrack')}` : '') +
            (isCurrent ? `, ${t('a11y.playing')}` : '')
          }
          accessibilityHint={t('a11y.swipeToQueue')}
          accessibilityActions={[
            { name: 'longpress', label: t('a11y.moreOptions', { title: track.title }) },
            { name: 'activate' },
            { name: 'magicTap', label: t('trackMenu.addToQueue') },
          ]}
          onAccessibilityAction={(e) => {
            if (e.nativeEvent.actionName === 'longpress') openMenu();
            else if (e.nativeEvent.actionName === 'magicTap') void addToQueue(track);
            else onPress();
          }}
        >
          {number !== undefined ? (
            <View style={styles.number}>
              {isCurrent ? (
                <Equalizer active={isPlaying} />
              ) : (
                <Text variant="caption" style={styles.numText}>
                  {number}
                </Text>
              )}
            </View>
          ) : null}
          {showCover ? (
            <View>
              <Cover uri={track.coverUrl} size={48} radius={6} />
              {isCurrent && number === undefined ? (
                <View style={styles.eqOverlay}>
                  <Equalizer active={isPlaying} />
                </View>
              ) : null}
            </View>
          ) : null}
          <View style={styles.meta}>
            <Text
              variant="bodyStrong"
              numberOfLines={1}
              color={isCurrent ? colors.accent : colors.text}
            >
              {track.title}
            </Text>
            <View style={styles.sub}>
              {track.explicit ? <ExplicitBadge /> : null}
              {track.ai ? <AiBadge /> : null}
              <Text variant="caption" numberOfLines={1} style={styles.flex}>
                {artists}
              </Text>
            </View>
          </View>
          {showDuration ? (
            <Text variant="caption" style={styles.duration}>
              {formatDuration(track.durationSec)}
            </Text>
          ) : null}
        </PressableScale>
        <IconButton
          icon="ellipsis-vertical"
          label={t('a11y.moreOptions', { title: track.title })}
          size={18}
          color={colors.textSecondary}
          onPress={openMenu}
        />
      </View>
    </Swipeable>
  );
});

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: 4,
    minHeight: 64,
    backgroundColor: colors.bg,
  },
  main: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingLeft: 16,
    paddingRight: 8,
    minHeight: 64,
  },
  number: { width: 22, alignItems: 'center' },
  numText: { fontVariant: ['tabular-nums'] },
  eqOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.45)',
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  meta: { flex: 1, gap: 3 },
  sub: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  flex: { flexShrink: 1 },
  duration: { fontVariant: ['tabular-nums'] },
  swipeAction: {
    width: 96,
    backgroundColor: colors.accent,
    alignItems: 'flex-start',
    justifyContent: 'center',
    paddingLeft: 28,
  },
});
