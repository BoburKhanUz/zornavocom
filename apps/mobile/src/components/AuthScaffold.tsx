import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { colors } from '@/theme';
import { BrandLockup } from './brand/BrandLockup';
import { IconButton } from './ui/IconButton';
import { Text } from './ui/Text';
import { useRevealFocusedInput } from '@/lib/useRevealFocusedInput';

/**
 * Kirish ekranlari uchun umumiy karkas: yopish/orqaga, sarlavha, klaviaturadan qochish.
 * `brand` — sarlavha ustida ZoʻrNavo lockupi (kirish, ro'yxatdan o'tish, ism ekranlari).
 */
export function AuthScaffold({
  title,
  subtitle,
  children,
  footer,
  back = 'back',
  onBack,
  brand = false,
}: {
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  back?: 'back' | 'close' | 'none';
  onBack?: () => void;
  brand?: boolean;
}) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { scrollRef, onLayout, onScroll } = useRevealFocusedInput();
  const goBack = onBack ?? (() => (router.canGoBack() ? router.back() : router.replace('/')));
  return (
    <View style={styles.root}>
      <LinearGradient
        colors={['rgba(250,204,21,0.10)', 'rgba(250,204,21,0)']}
        style={styles.glow}
        pointerEvents="none"
      />
      {/* Android edge-to-edge (SDK 54+) oynani klaviatura uchun qisqartirmaydi — ikkala platformada `padding`. */}
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'web' ? undefined : 'padding'}
      >
        <View style={[styles.top, { paddingTop: insets.top + 4 }]}>
          {back !== 'none' ? (
            <IconButton
              icon={back === 'close' ? 'close' : 'chevron-back'}
              label={back === 'close' ? t('common.close') : t('common.back')}
              onPress={goBack}
            />
          ) : null}
        </View>
        <ScrollView
          ref={scrollRef}
          onLayout={onLayout}
          onScroll={onScroll}
          scrollEventThrottle={32}
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.inner}>
            {brand ? <BrandLockup style={styles.brand} /> : null}
            <Text variant="display" accessibilityRole="header">
              {title}
            </Text>
            {typeof subtitle === 'string' ? (
              <Text variant="body" style={styles.subtitle}>
                {subtitle}
              </Text>
            ) : (
              subtitle
            )}
            <View style={styles.body}>{children}</View>
          </View>
          {footer ? <View style={styles.inner}>{footer}</View> : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  glow: { position: 'absolute', top: 0, left: 0, right: 0, height: 320 },
  top: { paddingHorizontal: 8, minHeight: 52, flexDirection: 'row', alignItems: 'center' },
  content: { flexGrow: 1, paddingHorizontal: 24, justifyContent: 'space-between' },
  inner: { width: '100%', maxWidth: 440, alignSelf: 'center' },
  brand: { marginTop: 4, marginBottom: 28 },
  subtitle: { marginTop: 8, fontSize: 16, lineHeight: 24 },
  body: { marginTop: 28, gap: 16 },
});
