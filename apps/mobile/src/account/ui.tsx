import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { StyleSheet, TextInput, View, type TextInputProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { isApiError } from '@/api/errors';
import { useChromeInset } from '@/components/chrome/useChromeInset';
import { FormScrollView } from '@/components/FormScrollView';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Icon, type IconName } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { PressableScale } from '@/components/ui/PressableScale';
import { Text } from '@/components/ui/Text';
import { apiErrorText } from '@/i18n';
import { colors, noOutline, radius, contentColumn } from '@/theme';

/** API xatosi → foydalanuvchi matni (API'ning umumiy xato matnlari; tarmoq; umumiy). */
export function useErrorText() {
  const { t } = useTranslation();
  return (e: unknown): string => {
    if (isApiError(e)) {
      if (e.code === 'NETWORK_ERROR') return t('errors.network');
      return apiErrorText(e.code, e.details) ?? t('errors.generic');
    }
    return t('errors.generic');
  };
}

export const goBack = (fallback = '/profile') =>
  router.canGoBack() ? router.back() : router.replace(fallback as never);

/** Akkaunt ekrani: sarlavha (yopish tugmasi bilan), klaviatura uchun joy, pastki player/tab joyi. */
export function AccountScreen({
  title,
  children,
  fallback,
  right,
  scroll = true,
}: {
  title: string;
  children: ReactNode;
  fallback?: string;
  right?: ReactNode;
  scroll?: boolean;
}) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const bottom = useChromeInset();
  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <ScreenHeader
        title={title}
        right={
          <View style={styles.headerRight}>
            {right}
            <IconButton icon="close" label={t('common.close')} onPress={() => goBack(fallback)} />
          </View>
        }
      />
      {scroll ? (
        <FormScrollView
          contentContainerStyle={[styles.content, contentColumn, { paddingBottom: bottom + 32 }]}
        >
          {children}
        </FormScrollView>
      ) : (
        <View style={[styles.flex, { paddingBottom: bottom }]}>{children}</View>
      )}
    </View>
  );
}

export function Card({ children, tone }: { children: ReactNode; tone?: 'danger' }) {
  return <View style={[styles.card, tone === 'danger' && styles.cardDanger]}>{children}</View>;
}

export function Field({
  label,
  hint,
  error,
  ...input
}: TextInputProps & { label: string; hint?: string; error?: string | null }) {
  return (
    <View style={styles.field}>
      <Text variant="label">{label}</Text>
      <TextInput
        placeholderTextColor={colors.textMuted}
        accessibilityLabel={label}
        accessibilityHint={hint}
        {...input}
        style={[
          styles.input,
          input.multiline && styles.multiline,
          error ? styles.inputError : null,
          input.style,
        ]}
      />
      {error ? (
        <Text variant="caption" color={colors.error} accessibilityRole="alert">
          {error}
        </Text>
      ) : hint ? (
        <Text variant="caption">{hint}</Text>
      ) : null}
    </View>
  );
}

/** Tanlov (radio) qatori. */
export function Choice({
  label,
  hint,
  selected,
  onPress,
  testID,
}: {
  label: string;
  hint?: string;
  selected: boolean;
  onPress: () => void;
  testID?: string;
}) {
  return (
    <PressableScale
      onPress={onPress}
      scaleTo={0.98}
      style={[styles.choice, selected && styles.choiceOn]}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={label}
      testID={testID}
    >
      <Icon
        name={selected ? 'radio-button-on' : 'radio-button-off'}
        size={20}
        color={selected ? colors.accent : colors.textMuted}
      />
      <View style={styles.flex}>
        <Text variant="bodyStrong">{label}</Text>
        {hint ? <Text variant="caption">{hint}</Text> : null}
      </View>
    </PressableScale>
  );
}

export function LinkRow({
  icon,
  label,
  hint,
  inCard,
  onPress,
  testID,
}: {
  icon: IconName;
  label: string;
  hint?: string;
  /** Karta ichida: kartaning o'z chekkasi bor — ikki karra chekka uzun so'zni (ru, 320 dp) bo'lib yubormasin. */
  inCard?: boolean;
  onPress: () => void;
  testID?: string;
}) {
  return (
    <PressableScale
      onPress={onPress}
      scaleTo={0.98}
      style={[styles.linkRow, inCard && styles.linkRowInCard]}
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={testID}
    >
      <Icon name={icon} size={20} color={colors.accent} />
      <View style={styles.flex}>
        <Text variant="bodyStrong">{label}</Text>
        {hint ? <Text variant="caption">{hint}</Text> : null}
      </View>
      <Icon name="chevron-forward" size={18} color={colors.textMuted} />
    </PressableScale>
  );
}

export function Pill({ label, tone = 'muted' }: { label: string; tone?: 'accent' | 'muted' }) {
  return (
    <View style={[styles.pill, tone === 'accent' && styles.pillAccent]}>
      <Text
        variant="caption"
        color={tone === 'accent' ? colors.onAccent : colors.textSecondary}
        style={styles.pillText}
      >
        {label}
      </Text>
    </View>
  );
}

export const accountStyles = StyleSheet.create({
  gap: { gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  end: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
});

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  headerRight: { flexDirection: 'row', alignItems: 'center' },
  content: { paddingHorizontal: 16, gap: 16 },
  card: {
    gap: 12,
    padding: 16,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  cardDanger: { borderColor: 'rgba(239,68,68,0.45)' },
  field: { gap: 6 },
  input: {
    ...noOutline,
    minHeight: 48,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 16,
    fontFamily: 'Inter_500Medium',
  },
  multiline: { minHeight: 110, textAlignVertical: 'top' },
  inputError: { borderColor: colors.error },
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  choiceOn: { borderColor: colors.accent, backgroundColor: 'rgba(250,204,21,0.08)' },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 56,
  },
  linkRowInCard: { paddingHorizontal: 2, gap: 10 },
  pill: {
    alignSelf: 'flex-start',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 3,
    backgroundColor: colors.surfaceRaised,
  },
  pillAccent: { backgroundColor: colors.accent },
  pillText: { fontSize: 12 },
});
