import { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';
import { colors } from '@/theme';
import { Icon } from './Icon';
import { PressableScale } from './PressableScale';

/** Ijro/pauza tugmasi: ikonkalar aylanib almashadi (morph), yuklanayotganda indikator. */
export function PlayPauseButton({
  playing,
  loading,
  onPress,
  size = 64,
  variant = 'filled',
  testID,
}: {
  playing: boolean;
  loading?: boolean;
  onPress: () => void;
  size?: number;
  variant?: 'filled' | 'plain';
  testID?: string;
}) {
  const { t } = useTranslation();
  const reduce = useReducedMotion();
  const p = useSharedValue(playing ? 1 : 0);
  useEffect(() => {
    p.value = reduce ? (playing ? 1 : 0) : withTiming(playing ? 1 : 0, { duration: 180 });
  }, [playing, p, reduce]);

  const playStyle = useAnimatedStyle(() => ({
    opacity: 1 - p.value,
    transform: [{ scale: 1 - p.value * 0.4 }, { rotate: `${p.value * -90}deg` }],
  }));
  const pauseStyle = useAnimatedStyle(() => ({
    opacity: p.value,
    transform: [{ scale: 0.6 + p.value * 0.4 }, { rotate: `${(1 - p.value) * 90}deg` }],
  }));

  const filled = variant === 'filled';
  const fg = filled ? colors.onAccent : colors.text;
  const iconSize = Math.round(size * (filled ? 0.46 : 0.62));

  return (
    <PressableScale
      testID={testID}
      accessibilityLabel={playing ? t('player.pause') : t('player.play')}
      onPress={onPress}
      scaleTo={0.9}
      style={[
        styles.btn,
        { width: size, height: size, borderRadius: size / 2 },
        filled && styles.filled,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <View style={styles.center}>
          <Animated.View style={[styles.abs, playStyle]}>
            <Icon name="play" size={iconSize} color={fg} style={{ marginLeft: iconSize * 0.08 }} />
          </Animated.View>
          <Animated.View style={[styles.abs, pauseStyle]}>
            <Icon name="pause" size={iconSize} color={fg} />
          </Animated.View>
        </View>
      )}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  btn: { alignItems: 'center', justifyContent: 'center' },
  filled: { backgroundColor: colors.accent },
  center: { width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' },
  abs: { position: 'absolute' },
});
