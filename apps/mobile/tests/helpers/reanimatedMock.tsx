/** Reanimated'ning native qismi jest'da yo'q: animatsiyasiz (reduce motion) almashtirgich. */
import type { ComponentType } from 'react';
import * as RN from 'react-native';

const Easing = { out: () => 0, in: () => 0, inOut: () => 0, linear: 0, quad: 0, cubic: 0, ease: 0 };
const same = (v: unknown) => v;

module.exports = {
  __esModule: true,
  default: {
    View: RN.View,
    Text: RN.Text,
    ScrollView: RN.ScrollView,
    createAnimatedComponent: (c: ComponentType) => c,
  },
  Easing,
  interpolate: () => 0,
  Extrapolation: { CLAMP: 'clamp' },
  useAnimatedStyle: (fn: () => object) => fn(),
  useAnimatedScrollHandler: () => () => undefined,
  useReducedMotion: () => true,
  useSharedValue: (value: unknown) => ({ value, set: () => undefined, get: () => value }),
  withSpring: same,
  withTiming: same,
  withRepeat: same,
  withSequence: same,
  ZoomIn: { duration: () => undefined },
  FadeIn: { duration: () => undefined },
  FadeOut: { duration: () => undefined },
  cancelAnimation: () => undefined,
  runOnJS: same,
};
