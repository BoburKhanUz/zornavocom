import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { EmptyState } from '@/components/ui/StateViews';
import { Text } from '@/components/ui/Text';
import { validateDeepLink } from '@/lib/deeplink';
import { socialApi } from '@/social/api';
import { useSocialT } from '@/social/i18n';
import { colors } from '@/theme';

/** Qisqa havola (`/s/<code>`): API orqali nishon aniqlanadi; faqat ruxsat etilgan ichki yo'lga o'tiladi. */
export default function ShortLinkScreen() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const { t } = useSocialT();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    socialApi
      .resolveShortLink(code)
      .then((r) => {
        // Serverdagi pleylist mobil ilovada to'plam ekrani orqali ochiladi.
        const path = validateDeepLink(
          r.targetType === 'playlist' ? `/collection/${r.targetId}` : r.path,
        );
        if (!alive) return;
        if (path && !path.startsWith('/s/')) router.replace(path as never);
        else setFailed(true);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [code]);

  return (
    <View style={styles.root}>
      {failed ? (
        <EmptyState
          icon="link-outline"
          title={t('shortLinkInvalid')}
          actionLabel={t('goHome')}
          onAction={() => router.replace('/')}
        />
      ) : (
        <View style={styles.center}>
          <ActivityIndicator color={colors.accent} />
          <Text variant="caption">{t('shortLinkOpening')}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg, justifyContent: 'center' },
  center: { alignItems: 'center', gap: 12 },
});
