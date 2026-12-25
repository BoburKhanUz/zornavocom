import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  GestureDetector,
  usePanGesture,
  useTapGesture,
  useSimultaneousGestures,
} from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';
import { Text } from '@/components/ui/Text';
import { formatDuration } from '@/lib/format';
import { usePlayer } from '@/player';
import { colors } from '@/theme';

/** Ijro holati slayderi: surish, bosish va ekran o'quvchi uchun ±10 s amallari. */
export function SeekBar() {
  const { t } = useTranslation();
  const position = usePlayer((s) => s.position);
  const duration = usePlayer((s) => s.duration);
  const seek = usePlayer((s) => s.seek);
  const [width, setWidth] = useState(1);
  const [dragging, setDragging] = useState<number | null>(null);
  const scrub = useSharedValue(0);
  const active = useSharedValue(0);

  const ratio = duration > 0 ? Math.min(1, (dragging ?? position) / duration) : 0;
  const shown = dragging ?? position;

  const commit = (r: number) => {
    setDragging(null);
    void seek(r * duration);
  };
  const preview = (r: number) => setDragging(r * duration);

  const pan = usePanGesture({
    minDistance: 0,
    onBegin: (e) => {
      'worklet';
      active.value = withTiming(1, { duration: 120 });
      scrub.value = Math.min(1, Math.max(0, e.x / width));
      runOnJS(preview)(scrub.value);
    },
    onUpdate: (e) => {
      'worklet';
      scrub.value = Math.min(1, Math.max(0, e.x / width));
      runOnJS(preview)(scrub.value);
    },
    onFinalize: () => {
      'worklet';
      active.value = withTiming(0, { duration: 160 });
      runOnJS(commit)(scrub.value);
    },
  });
  const tap = useTapGesture({});
  const gesture = useSimultaneousGestures(pan, tap);

  const thumb = useAnimatedStyle(() => ({ transform: [{ scale: 1 + active.value * 0.4 }] }));
  const trackStyle = useAnimatedStyle(() => ({ height: 4 + active.value * 2 }));

  return (
    <View>
      <GestureDetector gesture={gesture}>
        <View
          style={styles.hit}
          onLayout={(e) => setWidth(Math.max(1, e.nativeEvent.layout.width))}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={t('player.seek')}
          accessibilityValue={{
            min: 0,
            max: Math.round(duration),
            now: Math.round(position),
            text: t('player.elapsed', {
              elapsed: formatDuration(position),
              total: formatDuration(duration),
            }),
          }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(e) =>
            void seek(position + (e.nativeEvent.actionName === 'increment' ? 10 : -10))
          }
        >
          <Animated.View style={[styles.track, trackStyle]}>
            <View style={[styles.fill, { width: `${ratio * 100}%` }]} />
          </Animated.View>
          <Animated.View style={[styles.thumb, { left: ratio * width - 7 }, thumb]} />
        </View>
      </GestureDetector>
      <View style={styles.times}>
        <Text variant="caption" style={styles.time} maxFontSizeMultiplier={1.2}>
          {formatDuration(shown)}
        </Text>
        <Text variant="caption" style={styles.time} maxFontSizeMultiplier={1.2}>
          -{formatDuration(Math.max(0, duration - shown))}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  hit: { height: 32, justifyContent: 'center' },
  track: {
    height: 4,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.22)',
    overflow: 'hidden',
  },
  fill: { height: '100%', backgroundColor: colors.text, borderRadius: 3 },
  thumb: {
    position: 'absolute',
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: colors.text,
    top: 9,
  },
  times: { flexDirection: 'row', justifyContent: 'space-between', marginTop: -2 },
  time: { fontVariant: ['tabular-nums'], color: 'rgba(255,255,255,0.74)' },
});
