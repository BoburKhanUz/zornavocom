import type { ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useRevealFocusedInput } from '@/lib/useRevealFocusedInput';

/**
 * Matn maydonlari bor ekranlar uchun aylantiriladigan tarkib: klaviatura ochilganda joy bo'shatadi va fokusdagi maydonni
 * ko'rinadigan joyga suradi. `automaticallyAdjustKeyboardInsets` faqat iOS'da ishlaydi, Android edge-to-edge (SDK 54+)
 * esa oynani klaviatura uchun qisqartirmaydi — shu sabab ikkala platformada bitta yechim.
 * Ekranning pastki chetigacha cho'zilgan bo'lishi kerak (KeyboardAvoidingView joyni shunga qarab hisoblaydi).
 */
export function FormScrollView({
  children,
  contentContainerStyle,
}: {
  children: ReactNode;
  contentContainerStyle?: StyleProp<ViewStyle>;
}) {
  const { scrollRef, onLayout, onScroll } = useRevealFocusedInput();
  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'web' ? undefined : 'padding'}
    >
      <ScrollView
        ref={scrollRef}
        testID="form-scroll"
        onLayout={onLayout}
        onScroll={onScroll}
        scrollEventThrottle={32}
        contentContainerStyle={contentContainerStyle}
        keyboardShouldPersistTaps="handled"
      >
        {children}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({ flex: { flex: 1 } });
