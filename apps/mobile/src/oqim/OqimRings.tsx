import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withRepeat, withTiming } from 'react-native-reanimated';
import { colors } from '@/theme';

function Ring({ i, active, reduce }: { i: number; active: boolean; reduce: boolean }) {
  const p = useSharedValue(0);
  useEffect(() => {
    if (active && !reduce) p.value = withDelay(i * 930, withRepeat(withTiming(1, { duration: 2800, easing: Easing.out(Easing.quad) }), -1, false));
    else p.value = 0;
  }, [active, reduce, i, p]);
  const style = useAnimatedStyle(() =>
    active && !reduce
      ? { transform: [{ scale: 1 + p.value * 0.75 }], opacity: 0.55 * (1 - p.value) }
      : { transform: [{ scale: 1.18 + i * 0.2 }], opacity: (active ? 0.7 : 0.45) - i * 0.14 },
  );
  return <Animated.View style={[StyleSheet.absoluteFill, styles.ring, style]} />;
}

/** Oltin halqalar — ijroda tarqaladi; "harakatni kamaytirish" yoqilgan bo'lsa statik. */
export function OqimRings({ active }: { active: boolean }) {
  const reduce = useReducedMotion();
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      {[0, 1, 2].map((i) => (
        <Ring key={i} i={i} active={active} reduce={reduce} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({ ring: { borderRadius: 999, borderWidth: 1.5, borderColor: colors.accent } });
