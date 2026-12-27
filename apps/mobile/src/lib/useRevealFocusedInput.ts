import { useCallback, useEffect, useRef } from 'react';
import {
  Keyboard,
  Platform,
  TextInput,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
} from 'react-native';
import { scrollToReveal } from './responsive';

/**
 * Klaviatura ochilganda fokusdagi matn maydonini ScrollView ichida ko'rinadigan joyga suradi. Kichik telefonlarda
 * (iPhone SE 1, 360×640 Android) kirish ekranidagi `autoFocus` maydon brend va sarlavha ostida, klaviatura orqasida
 * qolardi: KeyboardAvoidingView faqat joy bo'shatadi, maydonga aylantirmaydi.
 * Ishlatish: `<ScrollView ref={scrollRef} onLayout={onLayout} onScroll={onScroll} scrollEventThrottle={32}>`.
 */
export function useRevealFocusedInput() {
  const ref = useRef<ScrollViewInstance>(null);
  const scrollY = useRef(0);
  const height = useRef(0);
  const keyboardOpen = useRef(false);

  const reveal = useCallback(() => {
    const sv = ref.current;
    const input = TextInput.State.currentlyFocusedInput();
    if (!sv || !input || height.current <= 0) return;
    const inner = sv.getInnerViewRef();
    if (!inner) return;
    input.measureLayout(
      inner,
      (_x: number, y: number, _w: number, h: number) => {
        const target = scrollToReveal({
          fieldTop: y,
          fieldBottom: y + h,
          scrollY: scrollY.current,
          visibleHeight: height.current,
        });
        if (target !== null) sv.scrollTo({ y: target, animated: true });
      },
      () => undefined,
    );
  }, []);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    let frame: number | null = null;
    const show = Keyboard.addListener('keyboardDidShow', () => {
      keyboardOpen.current = true;
      // KeyboardAvoidingView padding'i qo'llanib, ScrollView qisqargandan keyin (onLayout ham chaqiradi).
      frame = requestAnimationFrame(reveal);
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => {
      keyboardOpen.current = false;
    });
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      show.remove();
      hide.remove();
    };
  }, [reveal]);

  const onLayout = useCallback(
    (e: LayoutChangeEvent) => {
      height.current = e.nativeEvent.layout.height;
      if (keyboardOpen.current) reveal();
    },
    [reveal],
  );
  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrollY.current = e.nativeEvent.contentOffset.y;
  }, []);

  return { scrollRef: ref, onLayout, onScroll };
}
