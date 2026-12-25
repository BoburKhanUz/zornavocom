import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { colors, contentColumn } from '@/theme';
import { useChromeInset } from './chrome/useChromeInset';
import { IconButton } from './ui/IconButton';
import { Text } from './ui/Text';

/** Janr / kayfiyat sahifasi maketi: gradient sarlavha (ustki yozuv + nom + amallar) va bo'limlar. */
export function GradientHero({
  overline,
  title,
  gradient,
  actions,
  children,
  refreshing,
  onRefresh,
}: {
  overline: string;
  title: string;
  gradient: readonly [string, string];
  actions?: ReactNode;
  children: ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
}) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const bottom = useChromeInset();
  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={{ paddingBottom: bottom + 24 }}
      refreshControl={
        onRefresh ? (
          <RefreshControl
            refreshing={Boolean(refreshing)}
            onRefresh={onRefresh}
            tintColor={colors.accent}
          />
        ) : undefined
      }
    >
      <LinearGradient
        colors={[gradient[0], gradient[1], colors.bg]}
        locations={[0, 0.6, 1]}
        style={[styles.hero, { paddingTop: insets.top + 8 }]}
      >
        <IconButton
          icon="chevron-back"
          label={t('common.back')}
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/search'))}
        />
        <View style={styles.text}>
          <Text variant="overline" color="rgba(255,255,255,0.85)">
            {overline}
          </Text>
          <Text variant="display" accessibilityRole="header" numberOfLines={2}>
            {title}
          </Text>
        </View>
        {actions ? <View style={styles.actions}>{actions}</View> : null}
      </LinearGradient>
      <View style={contentColumn}>{children}</View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  hero: { paddingHorizontal: 8, paddingBottom: 8, minHeight: 220 },
  text: { paddingHorizontal: 8, paddingTop: 40, gap: 6 },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 8,
    paddingTop: 12,
  },
});
