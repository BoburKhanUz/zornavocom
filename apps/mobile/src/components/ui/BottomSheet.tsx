import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import {
  GestureDetector,
  GestureHandlerRootView,
  usePanGesture,
} from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { colors, radius } from '@/theme';
import { SheetPortal } from './SheetPortal';

/**
 * Pastdan chiquvchi panel: fon bosilsa yoki pastga surilsa yopiladi. Balandligi ekranning 88% bilan cheklangan, shuning
 * uchun tarkib standart holatda ScrollView ichida (kichik telefon, katta shrift yoki landshaftda pastki tugmalar
 * kesilib, bosib bo'lmaydigan bo'lib qolmasin). O'z ScrollView'i bor tarkib `scrollable={false}` beradi.
 */
export function BottomSheet({
  visible,
  onClose,
  children,
  scrollable = true,
}: {
  visible: boolean;
  onClose: () => void;
  children: ReactNode;
  scrollable?: boolean;
}) {
  const { t } = useTranslation();
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduce = useReducedMotion();
  const [mounted, setMounted] = useState(visible);
  const y = useSharedValue(height);
  const backdrop = useSharedValue(0);
  // Yopilish animatsiyasi tugaganda panel faqat hali ham yopiq bo'lsa olib tashlanadi: animatsiya davomida qayta
  // ochilsa (yoki web'da bekor qilingan animatsiya `done=true` bilan chaqirilsa) panel ekrandan tashqarida qolmasin.
  const visibleRef = useRef(visible);
  useEffect(() => {
    visibleRef.current = visible;
  }, [visible]);
  const unmountIfClosed = () => {
    if (!visibleRef.current) setMounted(false);
  };
  // Ochilishda darhol mount qilamiz (render vaqtida holatni moslash — effektsiz).
  if (visible && !mounted) setMounted(true);

  useEffect(() => {
    if (visible) {
      y.value = height;
      y.value = reduce
        ? withTiming(0, { duration: 120 })
        : withSpring(0, { damping: 24, stiffness: 240 });
      backdrop.value = withTiming(1, { duration: 200 });
    } else if (mounted) {
      backdrop.value = withTiming(0, { duration: 180 });
      y.value = withTiming(height, { duration: 200 }, (done) => {
        if (done) runOnJS(unmountIfClosed)();
      });
    }
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  const pan = usePanGesture({
    activeOffsetY: 8,
    onUpdate: (e) => {
      'worklet';
      y.set(Math.max(0, e.translationY));
    },
    onDeactivate: (e) => {
      'worklet';
      if (e.translationY > 100 || e.velocityY > 800) runOnJS(onClose)();
      else y.set(withSpring(0, { damping: 24, stiffness: 240 }));
    },
  });

  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  const backdropStyle = useAnimatedStyle(() => ({ opacity: backdrop.value }));

  if (!mounted) return null;
  return (
    // Yopilayotganda (`visible=false`, animatsiya davom etmoqda) panel bosishlarni ushlamaydi (web): aks holda ~200 ms
    // davomida ostidagi tugmalar (masalan, profil → "Audio sifati") bosilsa hech narsa bo'lmasdi.
    <SheetPortal interactive={visible} onRequestClose={onClose}>
      <GestureHandlerRootView style={styles.flex} pointerEvents={visible ? 'auto' : 'none'}>
        {/* Panel ichidagi matn maydoni (yangi pleylist nomi) klaviatura ostida qolmasin. Android edge-to-edge'da
            (SDK 54+ majburiy) oyna klaviatura uchun qisqarmaydi, shuning uchun ikkala platformada `padding`:
            KAV haqiqiy qoplanishni o'lchaydi, oyna baribir qisqarsa qo'shimcha joy qo'shilmaydi. */}
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'web' ? undefined : 'padding'}
        >
          <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, backdropStyle]}>
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel={t('common.close')}
            />
          </Animated.View>
          <Animated.View
            style={[
              styles.sheet,
              { paddingBottom: insets.bottom + 12, maxHeight: height * 0.88 },
              sheetStyle,
            ]}
            accessibilityViewIsModal
          >
            <GestureDetector gesture={pan}>
              <View style={styles.handleArea}>
                <View style={styles.handle} />
              </View>
            </GestureDetector>
            {scrollable ? (
              <ScrollView
                testID="bottom-sheet-scroll"
                bounces={false}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                {children}
              </ScrollView>
            ) : (
              children
            )}
          </Animated.View>
        </KeyboardAvoidingView>
      </GestureHandlerRootView>
    </SheetPortal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { backgroundColor: colors.overlay },
  sheet: {
    backgroundColor: '#17171b',
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  handleArea: { alignItems: 'center', paddingTop: 10, paddingBottom: 8 },
  handle: { width: 40, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.25)' },
});
