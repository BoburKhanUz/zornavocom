import NetInfo from '@react-native-community/netinfo';
import { onlineManager } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import Animated, { FadeInUp, FadeOutUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { colors } from '@/theme';
import { Icon } from './Icon';
import { Text } from './Text';

/** Internet yo'qolganda tepada ko'rinadigan banner; react-query ham shu holatga moslanadi. */
export function OfflineBanner() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [offline, setOffline] = useState(false);

  useEffect(
    () =>
      NetInfo.addEventListener((s) => {
        const isOffline = s.isConnected === false || s.isInternetReachable === false;
        setOffline(isOffline);
        onlineManager.setOnline(!isOffline);
      }),
    [],
  );

  if (!offline) return null;
  return (
    <Animated.View
      entering={FadeInUp}
      exiting={FadeOutUp}
      style={[styles.banner, { paddingTop: insets.top + 6 }]}
      accessibilityLiveRegion="assertive"
      accessibilityRole="alert"
    >
      <Icon name="cloud-offline-outline" size={18} color={colors.bg} />
      <Text variant="caption" color={colors.bg} style={styles.text} numberOfLines={2}>
        {t('offline.banner')}
      </Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  banner: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingBottom: 8,
    backgroundColor: colors.accent,
  },
  text: { flex: 1, fontFamily: 'Inter_600SemiBold' },
});
