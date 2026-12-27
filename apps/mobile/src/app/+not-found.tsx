import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { EmptyState } from '@/components/ui/StateViews';
import { colors } from '@/theme';

export default function NotFound() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.root, { paddingTop: insets.top + 40 }]}>
      <EmptyState
        icon="compass-outline"
        title={t('errors.notFound')}
        hint={t('errors.notFoundHint')}
        actionLabel={t('errors.goHome')}
        onAction={() => router.replace('/')}
      />
    </View>
  );
}

const styles = StyleSheet.create({ root: { flex: 1, backgroundColor: colors.bg } });
