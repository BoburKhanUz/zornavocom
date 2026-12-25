import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { IconButton } from '@/components/ui/IconButton';
import { Text } from '@/components/ui/Text';
import { useAuth } from '@/stores/auth';
import { colors } from '@/theme';
import { useUnreadCount } from './queries';

/** Bosh sahifa sarlavhasidagi qo'ng'iroqcha: o'qilmaganlar soni (99+) → inbox. Mehmonga ko'rsatilmaydi. */
export function NotificationBell() {
  const { t } = useTranslation();
  const authed = useAuth((s) => s.status === 'authed');
  const { data: unread = 0 } = useUnreadCount();
  if (!authed) return null;
  const label = unread > 0 ? t('inbox.bellUnread', { count: unread }) : t('inbox.bell');
  return (
    <View>
      <IconButton
        testID="notification-bell"
        icon={unread > 0 ? 'notifications' : 'notifications-outline'}
        label={label}
        onPress={() => router.push('/notifications')}
      />
      {unread > 0 ? (
        <View
          style={styles.badge}
          pointerEvents="none"
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
        >
          <Text
            variant="overline"
            color={colors.onAccent}
            style={styles.badgeText}
            maxFontSizeMultiplier={1}
          >
            {unread > 99 ? '99+' : String(unread)}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    position: 'absolute',
    top: 6,
    right: 4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.bg,
  },
  badgeText: { fontSize: 10, lineHeight: 12, letterSpacing: 0, textTransform: 'none' },
});
