import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
  cancelAnimation,
} from 'react-native-reanimated';
import { colors } from '@/theme';

function Bar({ delay, active, reduce }: { delay: number; active: boolean; reduce: boolean }) {
  const h = useSharedValue(0.4);
  useEffect(() => {
    if (active && !reduce) {
      h.value = withDelay(
        delay,
        withRepeat(
          withSequence(
            withTiming(1, { duration: 320 }),
            withTiming(0.25, { duration: 280 }),
            withTiming(0.7, { duration: 260 }),
          ),
          -1,
          true,
        ),
      );
    } else {
      cancelAnimation(h);
      h.value = withTiming(active ? 0.7 : 0.35, { duration: 200 });
    }
  }, [active, delay, h, reduce]);
  const style = useAnimatedStyle(() => ({ transform: [{ scaleY: h.value }] }));
  return <Animated.View style={[styles.bar, style]} />;
}

/** Hozir ijro etilayotgan qatordagi animatsion ekvalayzer. */
export function Equalizer({ active }: { active: boolean }) {
  const reduce = useReducedMotion();
  return (
    <View
      style={styles.wrap}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Bar delay={0} active={active} reduce={reduce} />
      <Bar delay={140} active={active} reduce={reduce} />
      <Bar delay={70} active={active} reduce={reduce} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', alignItems: 'flex-end', height: 16, gap: 2, width: 16 },
  bar: {
    width: 4,
    height: 16,
    borderRadius: 2,
    backgroundColor: colors.accent,
    transformOrigin: 'bottom',
  },
});
