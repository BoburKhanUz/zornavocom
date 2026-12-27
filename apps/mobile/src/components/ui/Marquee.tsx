import { useEffect, useState } from 'react';
import { StyleSheet, View, type TextStyle, type StyleProp } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { Text, type AppTextProps } from './Text';

/**
 * Uzun nomlar uchun yuguruvchi satr: matn sig'sa oddiy, sig'masa sekin suriladi.
 * Reduce motion yoqilsa — oddiy "…" bilan qisqartiriladi.
 */
export function Marquee({
  children,
  variant = 'title',
  style,
  color,
}: {
  children: string;
  variant?: AppTextProps['variant'];
  style?: StyleProp<TextStyle>;
  color?: string;
}) {
  const reduce = useReducedMotion();
  const [containerW, setContainerW] = useState(0);
  const [textW, setTextW] = useState(0);
  const x = useSharedValue(0);
  const overflow = textW - containerW;
  const shouldScroll = !reduce && containerW > 0 && overflow > 4;

  useEffect(() => {
    cancelAnimation(x);
    x.value = 0;
    if (!shouldScroll) return;
    const distance = overflow + 32;
    const duration = Math.max(3000, distance * 28);
    x.value = withRepeat(
      withSequence(
        withDelay(1800, withTiming(-distance, { duration, easing: Easing.linear })),
        withDelay(1200, withTiming(0, { duration: 0 })),
      ),
      -1,
    );
  }, [shouldScroll, overflow, x, children]);

  const anim = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));

  return (
    <View
      style={styles.clip}
      onLayout={(e) => setContainerW(e.nativeEvent.layout.width)}
      accessible
      accessibilityRole="header"
      accessibilityLabel={children}
    >
      {/* O'lchash uchun ko'rinmas nusxa (bir qatorda, kesilmasdan) */}
      <View style={styles.measure} pointerEvents="none">
        <Text
          variant={variant}
          style={[style, styles.nowrap]}
          numberOfLines={1}
          onLayout={(e) => setTextW(e.nativeEvent.layout.width)}
          importantForAccessibility="no"
        >
          {children}
        </Text>
      </View>
      {shouldScroll ? (
        <Animated.View style={[styles.row, anim]}>
          <Text variant={variant} style={style} color={color} numberOfLines={1}>
            {children}
          </Text>
        </Animated.View>
      ) : (
        <Text variant={variant} style={style} color={color} numberOfLines={1} ellipsizeMode="tail">
          {children}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: 'hidden', alignSelf: 'stretch' },
  measure: { position: 'absolute', opacity: 0, left: 0, top: 0, flexDirection: 'row', width: 4000 },
  nowrap: { flexShrink: 0 },
  row: { flexDirection: 'row', width: 4000 },
});
