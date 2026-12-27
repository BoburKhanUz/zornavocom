import type { ReactNode } from 'react';
import {
  Platform,
  Pressable,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export interface PressableScaleProps extends Omit<PressableProps, 'style' | 'children'> {
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
  /** Bosilganda kichrayish darajasi. */
  scaleTo?: number;
}

/**
 * react-native-web `hitSlop` ni qo'llamaydi: mobil QA auditi (scripts/mobile-qa) native'dagi haqiqiy bosish maydonini
 * hisoblashi uchun qiymat DOM'ga `data-hitslop="top,right,bottom,left"` bo'lib yoziladi. Native'da — hech narsa.
 */
function hitSlopData(slop: PressableProps['hitSlop']): object | null {
  if (Platform.OS !== 'web' || !slop) return null;
  const s =
    typeof slop === 'number' ? { top: slop, right: slop, bottom: slop, left: slop } : { ...slop };
  return {
    dataSet: { hitslop: [s.top, s.right, s.bottom, s.left].map((v) => v ?? 0).join(',') },
  };
}

/** Bosilganda yengil kichrayadigan tugma (reduce motion yoqilsa faqat shaffoflik o'zgaradi). */
export function PressableScale({
  style,
  children,
  scaleTo = 0.96,
  onPressIn,
  onPressOut,
  ...rest
}: PressableScaleProps) {
  const reduce = useReducedMotion();
  const pressed = useSharedValue(0);
  const animated = useAnimatedStyle(() => ({
    transform: reduce ? [] : [{ scale: 1 - (1 - scaleTo) * pressed.value }],
    opacity: 1 - pressed.value * 0.15,
  }));
  return (
    <AnimatedPressable
      accessibilityRole="button"
      {...rest}
      {...hitSlopData(rest.hitSlop)}
      onPressIn={(e) => {
        pressed.value = withTiming(1, { duration: 90 });
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        pressed.value = withSpring(0, { damping: 15, stiffness: 300 });
        onPressOut?.(e);
      }}
      style={[style, animated]}
    >
      {children}
    </AnimatedPressable>
  );
}
