import { router } from 'expo-router';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '@/theme';
import { IconButton } from './ui/IconButton';
import { Skeleton, TrackRowSkeleton } from './ui/Skeleton';
import { ErrorState } from './ui/StateViews';

/** Detal ekranlari skeleti — DetailLayout bilan bir xil joylashuv. Sekin tarmoqda ham orqaga qaytish mumkin. */
export function DetailSkeleton({ round }: { round?: boolean }) {
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();
  const { width } = useWindowDimensions();
  const size = Math.min(width * 0.62, 280);
  return (
    <View style={[styles.root, { paddingTop: insets.top + 56 }]}>
      <View style={styles.center}>
        <Skeleton width={size} height={size} round={round} />
      </View>
      <View style={styles.info}>
        <Skeleton width="70%" height={26} />
        <Skeleton width="40%" height={14} />
      </View>
      {[0, 1, 2, 3, 4].map((i) => (
        <TrackRowSkeleton key={i} />
      ))}
      <IconButton
        icon="chevron-back"
        label={t('common.back')}
        onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
        style={[styles.back, styles.backFloating, { top: insets.top + 4 }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  center: { alignItems: 'center', paddingBottom: 20 },
  info: { paddingHorizontal: 16, gap: 10, marginBottom: 16 },
  back: { marginLeft: 8 },
  backFloating: { position: 'absolute', left: 0 },
});

/** Detal ekranidagi xato: orqaga tugmasi bilan. */
export function DetailError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();
  return (
    <View style={[styles.root, { paddingTop: insets.top + 4 }]}>
      <IconButton
        icon="chevron-back"
        label={t('common.back')}
        onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
        style={styles.back}
      />
      <ErrorState error={error} onRetry={onRetry} />
    </View>
  );
}
