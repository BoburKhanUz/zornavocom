import { useEffect } from 'react';
import {
  StyleSheet,
  View,
  type DimensionValue,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
  Easing,
} from 'react-native-reanimated';
import { colors, radius } from '@/theme';

export function Skeleton({
  width,
  height,
  round,
  style,
}: {
  width: DimensionValue;
  height: number;
  round?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const reduce = useReducedMotion();
  const v = useSharedValue(0);
  useEffect(() => {
    if (!reduce)
      v.value = withRepeat(
        withTiming(1, { duration: 900, easing: Easing.inOut(Easing.ease) }),
        -1,
        true,
      );
  }, [reduce, v]);
  const anim = useAnimatedStyle(() => ({ opacity: 0.55 + v.value * 0.45 }));
  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        { width, height, borderRadius: round ? 9999 : radius.sm, backgroundColor: colors.skeleton },
        anim,
        style,
      ]}
    />
  );
}

/** Trek qatori skeleti — TrackRow bilan bir xil o'lchamda. */
export function TrackRowSkeleton() {
  return (
    <View style={styles.row}>
      <Skeleton width={48} height={48} />
      <View style={styles.lines}>
        <Skeleton width="60%" height={14} />
        <Skeleton width="35%" height={12} />
      </View>
    </View>
  );
}

export function CardRowSkeleton({ size = 148, round }: { size?: number; round?: boolean }) {
  return (
    <View style={styles.cards}>
      {[0, 1, 2].map((i) => (
        <View key={i} style={{ width: size, gap: 8 }}>
          <Skeleton width={size} height={size} round={round} />
          <Skeleton width="80%" height={12} />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, height: 64 },
  lines: { flex: 1, gap: 8 },
  cards: { flexDirection: 'row', gap: 14, paddingHorizontal: 16 },
});
