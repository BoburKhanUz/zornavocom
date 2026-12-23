import type { TrackSummary } from '@zornavo/shared';
import * as Haptics from 'expo-haptics';
import { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';
import { REORDER_ROW_HEIGHT, rowShift, targetIndex } from '@/features/reorder';
import { joinArtists } from '@/lib/format';
import { colors } from '@/theme';
import { Cover } from './ui/Cover';
import { Icon } from './ui/Icon';
import { IconButton } from './ui/IconButton';
import { Text } from './ui/Text';

interface RowProps {
  track: TrackSummary;
  index: number;
  count: number;
  active: SharedValue<number>;
  hover: SharedValue<number>;
  dragY: SharedValue<number>;
  reduceMotion: boolean;
  onMove(from: number, to: number): void;
  onRemove(index: number): void;
}

const Row = memo(function Row({
  track,
  index,
  count,
  active,
  hover,
  dragY,
  reduceMotion,
  onMove,
  onRemove,
}: RowProps) {
  const { t } = useTranslation();
  const haptic = () => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  const drop = (from: number, to: number) => {
    if (from !== to) {
      void Haptics.selectionAsync();
      onMove(from, to);
    }
  };

  // Uzoq bosish → ko'tarish, surish → yangi o'rin, qo'yib yuborish → saqlash
  const pan = usePanGesture({
    activateAfterLongPress: 280,
    onActivate: () => {
      'worklet';
      active.set(index);
      hover.set(index);
      dragY.set(0);
      runOnJS(haptic)();
    },
    onUpdate: (e) => {
      'worklet';
      dragY.set(e.translationY);
      hover.set(targetIndex(index, e.translationY, count));
    },
    onDeactivate: () => {
      'worklet';
      runOnJS(drop)(index, hover.get());
    },
    onFinalize: () => {
      'worklet';
      active.set(-1);
      hover.set(-1);
      dragY.set(0);
    },
  });

  const style = useAnimatedStyle(() => {
    if (active.get() === index) {
      return {
        transform: [{ translateY: dragY.get() }, { scale: reduceMotion ? 1 : 1.02 }],
        zIndex: 10,
        elevation: 8,
        backgroundColor: colors.surfaceRaised,
      };
    }
    const shift = rowShift(index, active.get(), hover.get());
    return {
      transform: [
        {
          translateY:
            active.get() < 0 || reduceMotion ? shift : withTiming(shift, { duration: 140 }),
        },
        { scale: 1 },
      ],
      zIndex: 0,
      elevation: 0,
      backgroundColor: colors.bg,
    };
  });

  const artists = joinArtists(track.artists);
  return (
    <Animated.View
      style={[styles.row, style]}
      accessible
      accessibilityLabel={t('reorder.rowLabel', {
        title: track.title,
        artist: artists,
        position: index + 1,
        count,
      })}
      accessibilityHint={t('reorder.hint')}
      accessibilityActions={[
        ...(index > 0 ? [{ name: 'moveUp', label: t('reorder.moveUp') }] : []),
        ...(index < count - 1 ? [{ name: 'moveDown', label: t('reorder.moveDown') }] : []),
        { name: 'remove', label: t('reorder.remove', { title: track.title }) },
      ]}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === 'moveUp') onMove(index, index - 1);
        else if (e.nativeEvent.actionName === 'moveDown') onMove(index, index + 1);
        else if (e.nativeEvent.actionName === 'remove') onRemove(index);
      }}
    >
      <GestureDetector gesture={pan}>
        <View style={styles.grab} testID={`reorder-handle-${index}`}>
          <Icon name="reorder-three" size={24} color={colors.textSecondary} />
          <Cover uri={track.coverUrl} size={44} radius={6} />
          <View style={styles.meta}>
            <Text variant="bodyStrong" numberOfLines={1}>
              {track.title}
            </Text>
            <Text variant="caption" numberOfLines={1}>
              {artists}
            </Text>
          </View>
        </View>
      </GestureDetector>
      <IconButton
        icon="remove-circle-outline"
        label={t('reorder.remove', { title: track.title })}
        color={colors.error}
        size={22}
        onPress={() => onRemove(index)}
      />
    </Animated.View>
  );
});

/**
 * Pleylistni tahrirlash rejimi: uzoq bosib surish (drag & drop) va olib tashlash.
 * Ekran o'quvchi uchun muqobil — har qatorda "Yuqoriga / Pastga / Olib tashlash" amallari.
 */
export function ReorderableTrackList({
  tracks,
  onMove,
  onRemove,
}: {
  tracks: TrackSummary[];
  onMove(from: number, to: number): void;
  onRemove(index: number): void;
}) {
  const active = useSharedValue(-1);
  const hover = useSharedValue(-1);
  const dragY = useSharedValue(0);
  const reduceMotion = useReducedMotion();
  return (
    <View>
      {tracks.map((tr, i) => (
        <Row
          key={tr.id}
          track={tr}
          index={i}
          count={tracks.length}
          active={active}
          hover={hover}
          dragY={dragY}
          reduceMotion={reduceMotion}
          onMove={onMove}
          onRemove={onRemove}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    height: REORDER_ROW_HEIGHT,
    paddingLeft: 12,
    paddingRight: 4,
  },
  grab: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, height: '100%' },
  meta: { flex: 1, gap: 3 },
});
