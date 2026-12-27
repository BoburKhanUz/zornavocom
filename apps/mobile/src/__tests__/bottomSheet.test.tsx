import { render, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { Text } from 'react-native';
import { BottomSheet } from '@/components/ui/BottomSheet';

jest.mock('react-native-reanimated', () => {
  const RN = jest.requireActual('react-native');
  return {
    __esModule: true,
    default: { View: RN.View, ScrollView: RN.ScrollView },
    useAnimatedStyle: (fn: () => object) => fn(),
    useReducedMotion: () => true,
    useSharedValue: (init: unknown) => ({ value: init, set: jest.fn() }),
    withSpring: (v: unknown) => v,
    withTiming: (v: unknown) => v,
    runOnJS: (fn: unknown) => fn,
  };
});
jest.mock('react-native-gesture-handler', () => {
  const RN = jest.requireActual('react-native');
  return {
    GestureDetector: ({ children }: { children: ReactNode }) => children,
    GestureHandlerRootView: RN.View,
    usePanGesture: () => ({}),
  };
});
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }),
}));
jest.mock('@/components/ui/SheetPortal', () => ({
  SheetPortal: ({ children }: { children: ReactNode }) => children,
}));

// Kichik telefon (320x568) / katta shriftda panel tarkibi 88% balandlikdan oshadi: pastki tugmalar aylantirib yetiladigan
// bo'lishi shart (PremiumUpsellSheet, uyqu taymeri, til tanlash avval oddiy View ichida kesilib qolardi).
describe('BottomSheet: uzun tarkib aylantiriladi', () => {
  it('standart holatda tarkib ScrollView ichida', async () => {
    await render(
      <BottomSheet visible onClose={() => undefined}>
        <Text>CTA</Text>
      </BottomSheet>,
    );
    const scroll = screen.getByTestId('bottom-sheet-scroll');
    expect(scroll.props.keyboardShouldPersistTaps).toBe('handled');
    expect(screen.getByText('CTA')).toBeTruthy();
  });

  it('o`z ScrollView`i bor tarkib uchun `scrollable={false}` — ichma-ich aylantirish yo`q', async () => {
    await render(
      <BottomSheet visible onClose={() => undefined} scrollable={false}>
        <Text>Ro`yxat</Text>
      </BottomSheet>,
    );
    expect(screen.queryByTestId('bottom-sheet-scroll')).toBeNull();
  });
});
