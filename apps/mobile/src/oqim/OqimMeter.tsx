import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { colors } from '@/theme';

const BARS = 22;

function Bar({ i, playing, reduce }: { i: number; playing: boolean; reduce: boolean }) {
  const v = useSharedValue(0.15);
  useEffect(() => {
    if (!playing || reduce) {
      v.value = withTiming(0.15, { duration: 300 });
      return;
    }
    // Bas (chap) polosalar balandroq va sekinroq — musiqaga o'xshash ritm (mobil pleyer spektr bermaydi).
    const peak = 0.45 + 0.55 * Math.exp(-i / 9);
    const ms = 240 + ((i * 97) % 5) * 70;
    v.value = withDelay(
      (i * 53) % 300,
      withRepeat(withTiming(peak, { duration: ms, easing: Easing.inOut(Easing.quad) }), -1, true),
    );
    return () => cancelAnimation(v);
  }, [i, playing, reduce, v]);
  const style = useAnimatedStyle(() => ({ transform: [{ scaleY: v.value }] }));
  return <Animated.View style={[styles.bar, style]} />;
}

/** Shisha kartadagi oltin daraja indikatori (bezak — ekran o'quvchidan yashirilgan). */
export function OqimMeter({ playing }: { playing: boolean }) {
  const reduce = useReducedMotion();
  return (
    <View
      style={styles.row}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      pointerEvents="none"
    >
      {Array.from({ length: BARS }, (_, i) => (
        <Bar key={i} i={i} playing={playing} reduce={reduce} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { marginTop: 14, height: 22, flexDirection: 'row', alignItems: 'center', gap: 4 },
  bar: { flex: 1, height: '100%', borderRadius: 2, backgroundColor: colors.accent, opacity: 0.85 },
});
