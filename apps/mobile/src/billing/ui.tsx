import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ApiError } from '@/api/errors';
import { apiErrorText } from '@/i18n';
import { useChromeInset } from '@/components/chrome/useChromeInset';
import { FormScrollView } from '@/components/FormScrollView';
import { Icon } from '@/components/ui/Icon';
import { PressableScale } from '@/components/ui/PressableScale';
import { Text } from '@/components/ui/Text';
import { colors, contentColumn, radius } from '@/theme';
import { useBillingT } from './i18n';

/** Billing ekranlari uchun umumiy skelet: orqaga tugmasi, sarlavha, aylantiriladigan kontent. */
export function BillingScreen({ title, children }: { title: string; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const bottom = useChromeInset();
  const { t } = useBillingT();
  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={[styles.header, contentColumn]}>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={t('common.close')}
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
          style={styles.back}
        >
          <Icon name="chevron-back" size={24} color={colors.text} />
        </PressableScale>
        <Text variant="heading" accessibilityRole="header" numberOfLines={2} style={styles.title}>
          {title}
        </Text>
      </View>
      <FormScrollView contentContainerStyle={[styles.content, { paddingBottom: bottom + 32 }]}>
        {children}
      </FormScrollView>
    </View>
  );
}

export function Panel({ children, style }: { children: ReactNode; style?: object }) {
  return <View style={[styles.panel, style]}>{children}</View>;
}

export function Pill({ label, tone }: { label: string; tone: 'gold' | 'green' | 'red' | 'muted' }) {
  const c =
    tone === 'gold'
      ? colors.accent
      : tone === 'green'
        ? colors.success
        : tone === 'red'
          ? colors.error
          : colors.textSecondary;
  return (
    <View style={[styles.pill, { backgroundColor: `${c}${tone === 'red' ? '14' : '26'}` }]}>
      <Text variant="caption" color={c} style={styles.pillText}>
        {label}
      </Text>
    </View>
  );
}

export function useBillingError() {
  const { t } = useBillingT();
  return (e: unknown) => {
    const code = e instanceof ApiError ? e.code : 'default';
    return t(`errors.${code}`, { defaultValue: apiErrorText(code) ?? t('errors.default') });
  };
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    minHeight: 56,
    gap: 4,
  },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22 },
  title: { flex: 1 },
  content: { paddingHorizontal: 16, gap: 16, maxWidth: 720, width: '100%', alignSelf: 'center' },
  panel: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: 16,
    gap: 12,
  },
  pill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 2, alignSelf: 'flex-start' },
  pillText: { fontSize: 12 },
});
