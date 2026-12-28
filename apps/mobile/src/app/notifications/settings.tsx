import {
  notificationDefaultEnabled,
  USER_NOTIFICATION_CHANNELS,
  type NotificationType,
} from '@zornavo/shared';
import { router } from 'expo-router';
import { ScrollView, StyleSheet, Switch, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { useChromeInset } from '@/components/chrome/useChromeInset';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState, ErrorState } from '@/components/ui/StateViews';
import { Text } from '@/components/ui/Text';
import { visibleNotificationTypes } from '@/features/notifications/preferenceTypes';
import {
  useNotificationPreferences,
  useUpdateNotificationPreference,
} from '@/features/notifications/queries';
import { TelegramCard, useTelegramStatus } from '@/features/notifications/TelegramCard';
import { useFontScale } from '@/lib/qaFontScale';
import { useAuth } from '@/stores/auth';
import { colors, radius, contentColumn } from '@/theme';

type Channel = (typeof USER_NOTIFICATION_CHANNELS)[number];

/** Bildirishnoma sozlamalari: har tur uchun push/email (marketing — sukut bo'yicha o'chiq). */
export default function NotificationSettingsScreen() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const bottom = useChromeInset();
  const authed = useAuth((s) => s.status === 'authed');
  const roles = useAuth((s) => s.user?.roles);
  const prefs = useNotificationPreferences();
  const update = useUpdateNotificationPreference();
  const { width } = useWindowDimensions();
  const fontScale = useFontScale();
  // Telegram ustuni faqat bot ulanganda (aks holda tugmalar hech narsa qilmaydi).
  const telegram = useTelegramStatus().data;
  const channels = USER_NOTIFICATION_CHANNELS.filter(
    (c) => c !== 'telegram' || (telegram?.available && telegram.linked && !telegram.blocked),
  );
  // Uchta tugma yonida matnga joy qolmasa — nom alohida qatorda.
  const stacked = channels.length === 3 && width / fontScale < 420;
  const cellStyle = stacked
    ? styles.cellWide
    : channels.length === 3
      ? styles.cellThree
      : styles.cell;
  const enabled = (type: NotificationType, channel: Channel) =>
    prefs.data?.find((p) => p.type === type && p.channel === channel)?.enabled ??
    notificationDefaultEnabled(type, channel);

  const header = (
    <ScreenHeader
      title={t('inbox.prefs_title')}
      right={
        <IconButton
          icon="close"
          label={t('common.close')}
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/notifications'))}
        />
      }
    />
  );
  if (!authed) {
    return (
      <View style={[styles.root, { paddingTop: insets.top }]}>
        {header}
        <EmptyState
          icon="notifications-outline"
          title={t('inbox.loginTitle')}
          actionLabel={t('profile.loginCta')}
          onAction={() => router.push('/login')}
        />
      </View>
    );
  }

  const toggle = (type: NotificationType, channel: Channel, label: string, locked = false) => (
    <View style={cellStyle} key={channel}>
      {prefs.isPending && !locked ? (
        <Skeleton width={46} height={26} round />
      ) : (
        <Switch
          value={locked ? true : enabled(type, channel)}
          disabled={locked}
          onValueChange={(v) => update.mutate({ type, channel, enabled: v })}
          trackColor={{ true: colors.accent, false: '#3f3f46' }}
          thumbColor={colors.text}
          {...({ activeThumbColor: colors.text } as object)}
          accessibilityLabel={t('inbox.prefs_toggle', {
            type: label,
            channel: t(`inbox.prefs_${channel}`),
          })}
        />
      )}
    </View>
  );

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      {header}
      <ScrollView contentContainerStyle={[contentColumn, { paddingBottom: bottom + 24 }]}>
        <Text variant="caption" style={styles.hint}>
          {t('inbox.prefs_hint')}
        </Text>
        {prefs.isError ? (
          <ErrorState error={prefs.error} onRetry={() => void prefs.refetch()} />
        ) : (
          <>
            <TelegramCard />
            <View style={styles.group}>
              <View style={[styles.row, styles.headRow]}>
                {stacked ? null : (
                  <Text variant="overline" style={styles.flex}>
                    {t('inbox.prefs_type')}
                  </Text>
                )}
                {channels.map((c) => (
                  <Text key={c} variant="overline" style={[cellStyle, styles.cellHead]}>
                    {t(`inbox.prefs_${c}`)}
                  </Text>
                ))}
              </View>
              {visibleNotificationTypes(roles).map((type) => {
                const label = t(`inbox.types_${type}`);
                return (
                  <View key={type} style={[styles.row, stacked && styles.rowStacked]}>
                    <Text
                      variant="bodyStrong"
                      style={stacked ? styles.full : styles.flex}
                      numberOfLines={2}
                    >
                      {label}
                    </Text>
                    {channels.map((c) => toggle(type, c, label))}
                  </View>
                );
              })}
              <View style={[styles.row, stacked && styles.rowStacked, styles.lockedRow]}>
                <View style={stacked ? styles.full : styles.flex}>
                  <View style={styles.lockedTitle}>
                    <Icon name="lock-closed-outline" size={14} color={colors.textMuted} />
                    <Text variant="bodyStrong">{t('inbox.prefs_systemTitle')}</Text>
                  </View>
                  <Text variant="caption" color={colors.textMuted}>
                    {t('inbox.prefs_systemLocked')}
                  </Text>
                </View>
                {channels.map((c) => toggle('system', c, t('inbox.prefs_systemTitle'), true))}
              </View>
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  hint: { paddingHorizontal: 20, marginBottom: 12 },
  group: {
    marginHorizontal: 16,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    minHeight: 56,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  headRow: { minHeight: 40 },
  lockedRow: { paddingVertical: 10, backgroundColor: colors.surfaceRaised, borderBottomWidth: 0 },
  lockedTitle: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  flex: { flex: 1 },
  cell: { width: 58, alignItems: 'center' },
  cellThree: { width: 84, alignItems: 'center' },
  cellWide: { flex: 1, alignItems: 'center' },
  cellHead: { textAlign: 'center' },
  rowStacked: { flexWrap: 'wrap', paddingVertical: 10 },
  full: { width: '100%' },
});
