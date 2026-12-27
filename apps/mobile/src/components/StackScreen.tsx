import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { colors, contentColumn } from '@/theme';
import { useChromeInset } from './chrome/useChromeInset';
import { IconButton } from './ui/IconButton';
import { Text } from './ui/Text';

/** Oddiy stek ekrani: orqaga tugmasi + sarlavha + aylantiriladigan tarkib (pull-to-refresh ixtiyoriy). */
export function StackScreen({
  title,
  children,
  right,
  refreshing,
  onRefresh,
  fallback = '/search',
}: {
  title: string;
  children: ReactNode;
  right?: ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
  fallback?: string;
}) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const bottom = useChromeInset();
  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={[styles.header, contentColumn]}>
        <IconButton
          icon="chevron-back"
          label={t('common.back')}
          onPress={() => (router.canGoBack() ? router.back() : router.replace(fallback as never))}
        />
        <Text variant="title" accessibilityRole="header" style={styles.title} numberOfLines={2}>
          {title}
        </Text>
        {right}
      </View>
      <ScrollView
        contentContainerStyle={[contentColumn, { paddingBottom: bottom + 24 }]}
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
        {children}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingTop: 8,
    paddingBottom: 8,
    minHeight: 56,
  },
  title: { flex: 1 },
});
