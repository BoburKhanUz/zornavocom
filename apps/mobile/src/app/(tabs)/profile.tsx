import type { Locale } from '@zornavo/shared';
import Constants from 'expo-constants';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Alert, Platform, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { useChromeInset } from '@/components/chrome/useChromeInset';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Button } from '@/components/ui/Button';
import { Icon, type IconName } from '@/components/ui/Icon';
import { PressableScale } from '@/components/ui/PressableScale';
import { Text } from '@/components/ui/Text';
import { useAccountT } from '@/account/i18n';
import { billingBundle } from '@/billing/i18n';
import { Cover } from '@/components/ui/Cover';
import { LOCALE_LABELS } from '@/i18n';
import { formatE164ForDisplay } from '@/auth/phone';
import { setHapticsEnabled } from '@/lib/haptics';
import { usePlayer } from '@/player';
import { useAuth } from '@/stores/auth';
import { useSettings } from '@/stores/settings';
import { useSheet } from '@/stores/sheet';
import { useEffectiveQuality } from '@/features/useQuality';
import { colors, radius, contentColumn } from '@/theme';
import { openLegalPage } from '@/features/legal/LegalBanner';
import { useUnreadCount } from '@/features/notifications/queries';
import { TrialBanner } from '@/components/premium/FreeTierBanners';

function SettingRow({
  icon,
  label,
  value,
  hint,
  onPress,
  right,
  testID,
}: {
  icon: IconName;
  label: string;
  value?: string;
  hint?: string;
  onPress?: () => void;
  right?: ReactNode;
  testID?: string;
}) {
  const content = (
    <>
      <View style={styles.rowIcon}>
        <Icon name={icon} size={20} color={colors.text} />
      </View>
      <View style={styles.rowBody}>
        <View style={styles.rowText}>
          <Text variant="bodyStrong">{label}</Text>
          {hint ? <Text variant="caption">{hint}</Text> : null}
        </View>
        {value ? <Text variant="caption">{value}</Text> : null}
      </View>
      {right ??
        (onPress ? <Icon name="chevron-forward" size={18} color={colors.textMuted} /> : null)}
    </>
  );
  if (!onPress) return <View style={styles.row}>{content}</View>;
  return (
    <PressableScale
      testID={testID}
      style={styles.row}
      onPress={onPress}
      scaleTo={0.98}
      accessibilityLabel={value ? `${label}: ${value}` : label}
    >
      {content}
    </PressableScale>
  );
}

export default function ProfileScreen() {
  const { t, i18n } = useTranslation();
  const { t: ta } = useAccountT();
  const insets = useSafeAreaInsets();
  const bottom = useChromeInset();
  const status = useAuth((s) => s.status);
  const user = useAuth((s) => s.user);
  const logout = useAuth((s) => s.logout);
  const settings = useSettings();
  const openSheet = useSheet((s) => s.open);
  const { quality } = useEffectiveQuality();
  const sleepEndsAt = usePlayer((s) => s.sleepTimerEndsAt);
  const sleepAtEnd = usePlayer((s) => s.sleepAtTrackEnd);
  const version = Constants.expoConfig?.version ?? '1.0.0';
  const { data: unread = 0 } = useUnreadCount();

  const sleepValue = sleepEndsAt
    ? t('profile.sleepActive', {
        time: new Date(sleepEndsAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      })
    : sleepAtEnd
      ? t('profile.sleepEndOfTrack')
      : t('profile.sleepOff');

  const confirmLogout = () => {
    if (Platform.OS === 'web') {
      void logout();
      return;
    }
    Alert.alert(t('profile.logoutTitle'), t('profile.logoutMessage'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('profile.logout'), style: 'destructive', onPress: () => void logout() },
    ]);
  };

  const name = user?.displayName?.trim() || t('profile.listener');
  const initials = name
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <ScreenHeader title={t('profile.title')} />
      <ScrollView contentContainerStyle={[contentColumn, { paddingBottom: bottom + 24 }]}>
        {status === 'authed' ? (
          <PressableScale
            style={styles.card}
            onPress={() => router.push('/account/profile')}
            scaleTo={0.98}
            accessibilityRole="button"
            accessibilityLabel={`${name}. ${ta('profile.edit')}`}
            testID="profile-card"
          >
            {user?.avatarUrl ? (
              <Cover uri={user.avatarUrl} size={64} round label={name} />
            ) : (
              <View style={styles.avatar}>
                <Text variant="title" color={colors.onAccent} maxFontSizeMultiplier={1}>
                  {initials}
                </Text>
              </View>
            )}
            <View style={styles.cardText}>
              <Text variant="heading" numberOfLines={1}>
                {name}
              </Text>
              <Text variant="caption" numberOfLines={1}>
                {user?.phone
                  ? formatE164ForDisplay(user.phone)
                  : (user?.email ?? t('profile.listener'))}
              </Text>
            </View>
            <Icon name="create-outline" size={20} color={colors.textMuted} />
          </PressableScale>
        ) : (
          <View style={[styles.card, styles.guest]}>
            <Icon name="person-circle" size={56} color={colors.accent} />
            <Text variant="heading" style={styles.center}>
              {t('profile.guestTitle')}
            </Text>
            <Text variant="body" style={styles.center}>
              {t('profile.guestHint')}
            </Text>
            <Button
              testID="profile-login"
              title={t('profile.loginCta')}
              onPress={() => router.push('/login')}
              style={styles.cta}
              size="lg"
            />
          </View>
        )}

        {status === 'authed' ? <TrialBanner style={styles.trial} /> : null}

        <Text variant="overline" style={styles.section}>
          {t('profile.settings')}
        </Text>
        <View style={styles.group}>
          <SettingRow
            icon="diamond-outline"
            label={billingBundle(i18n.language).nav.premium}
            onPress={() => router.push('/premium')}
          />
          {status === 'authed' ? (
            <SettingRow
              icon="notifications-outline"
              label={t('inbox.title')}
              value={unread > 0 ? t('inbox.unreadCount', { count: unread }) : undefined}
              onPress={() => router.push('/notifications')}
            />
          ) : null}
          {status === 'authed' ? (
            <SettingRow
              icon="options-outline"
              label={t('inbox.settings')}
              onPress={() => router.push('/notifications/settings')}
            />
          ) : null}
          <SettingRow
            icon="language-outline"
            label={t('profile.language')}
            value={LOCALE_LABELS[(i18n.language as Locale) ?? 'uz-Latn']}
            onPress={() => openSheet({ kind: 'language' })}
          />
          <SettingRow
            icon="eye-off-outline"
            label={t('profile.hideExplicit')}
            hint={t('profile.hideExplicitHint')}
            right={
              <Switch
                value={settings.hideExplicit}
                onValueChange={settings.setHideExplicit}
                trackColor={{ true: colors.accent, false: '#3f3f46' }}
                thumbColor={colors.text}
                {...({ activeThumbColor: colors.text } as object)}
                accessibilityLabel={t('profile.hideExplicit')}
              />
            }
          />
          <SettingRow
            icon="hand-left-outline"
            label={t('profile.haptics')}
            hint={t('profile.hapticsHint')}
            right={
              <Switch
                value={settings.hapticsEnabled}
                onValueChange={setHapticsEnabled}
                trackColor={{ true: colors.accent, false: '#3f3f46' }}
                thumbColor={colors.text}
                {...({ activeThumbColor: colors.text } as object)}
                accessibilityLabel={t('profile.haptics')}
                testID="settings-haptics"
              />
            }
          />
        </View>

        <Text variant="overline" style={styles.section}>
          {t('profile.playback')}
        </Text>
        <View style={styles.group}>
          <SettingRow
            icon="pulse-outline"
            label={t('profile.audioQuality')}
            value={t(`profile.quality_${quality}`)}
            onPress={() => openSheet({ kind: 'quality' })}
          />
          <SettingRow
            icon="moon-outline"
            label={t('profile.sleepTimer')}
            value={sleepValue}
            onPress={() => openSheet({ kind: 'sleep' })}
          />
          <SettingRow
            icon="options-outline"
            label={t('audioFx.title')}
            value={
              settings.eqPreset !== 'flat'
                ? t(`audioFx.preset_${settings.eqPreset}`)
                : settings.crossfadeSec > 0
                  ? t('audioFx.secondsShort', { count: settings.crossfadeSec })
                  : undefined
            }
            onPress={() => router.push('/audio-effects')}
          />
          <SettingRow
            icon="infinite-outline"
            label={t('profile.autoplay')}
            hint={t('profile.autoplayHint')}
            right={
              <Switch
                value={settings.autoplay}
                onValueChange={settings.setAutoplay}
                trackColor={{ true: colors.accent, false: '#3f3f46' }}
                thumbColor={colors.text}
                {...({ activeThumbColor: colors.text } as object)}
                accessibilityLabel={t('profile.autoplay')}
                testID="settings-autoplay"
              />
            }
          />
          <SettingRow
            icon="volume-medium-outline"
            label={t('profile.normalize')}
            hint={t('profile.normalizeHint')}
            right={
              <Switch
                value={settings.normalize}
                onValueChange={settings.setNormalize}
                trackColor={{ true: colors.accent, false: '#3f3f46' }}
                thumbColor={colors.text}
                {...({ activeThumbColor: colors.text } as object)}
                accessibilityLabel={t('profile.normalize')}
              />
            }
          />
          <SettingRow
            icon="wifi-outline"
            label={t('profile.wifiOnly')}
            right={
              <Switch
                value={settings.wifiOnlyDownloads}
                onValueChange={settings.setWifiOnlyDownloads}
                trackColor={{ true: colors.accent, false: '#3f3f46' }}
                thumbColor={colors.text}
                {...({ activeThumbColor: colors.text } as object)}
                accessibilityLabel={t('profile.wifiOnly')}
              />
            }
          />
        </View>
        <Text variant="caption" style={styles.note}>
          {t('profile.playbackNote')}
        </Text>

        <View style={[styles.group, styles.groupGap]}>
          <SettingRow
            icon="document-text-outline"
            label={t('legal.terms')}
            onPress={() => openLegalPage('terms')}
          />
          <SettingRow
            icon="shield-checkmark-outline"
            label={t('legal.privacy')}
            onPress={() => openLegalPage('privacy')}
          />
          <SettingRow
            icon="people-outline"
            label={t('legal.communityGuidelines')}
            onPress={() => openLegalPage('community-guidelines')}
          />
          <SettingRow
            icon="information-circle-outline"
            label={t('profile.about')}
            value={t('profile.version', { version })}
          />
          {status === 'authed' ? (
            <SettingRow
              icon="key-outline"
              label={t('loginMethods.title')}
              testID="row-login-methods"
              onPress={() => router.push('/login-methods')}
            />
          ) : null}
          {status === 'authed' ? (
            <SettingRow
              icon="lock-closed-outline"
              label={ta('links.privacy')}
              hint={ta('links.privacyHint')}
              onPress={() => router.push('/account/privacy')}
            />
          ) : null}
          <SettingRow
            icon="help-buoy-outline"
            label={ta('links.support')}
            hint={ta('links.supportHint')}
            testID="row-support"
            onPress={() => router.push('/support')}
          />
          {status === 'authed' ? (
            <SettingRow
              icon="phone-portrait-outline"
              label={t('account.sessions')}
              hint={t('account.sessionsHint')}
              testID="row-sessions"
              onPress={() => router.push('/sessions')}
            />
          ) : null}
          {status === 'authed' ? (
            <SettingRow
              icon="log-out-outline"
              label={t('profile.logout')}
              onPress={confirmLogout}
            />
          ) : null}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  trial: { marginHorizontal: 16, marginTop: 16 },
  root: { flex: 1, backgroundColor: colors.bg },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    marginHorizontal: 16,
    padding: 18,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  guest: { flexDirection: 'column', gap: 10, paddingVertical: 28 },
  center: { textAlign: 'center' },
  cta: { alignSelf: 'center', marginTop: 8 },
  avatar: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardText: { flex: 1, gap: 4 },
  section: { paddingHorizontal: 20, marginTop: 28, marginBottom: 8 },
  group: {
    marginHorizontal: 16,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  groupGap: { marginTop: 24 },
  note: { paddingHorizontal: 20, marginTop: 8 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    minHeight: 56,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  rowIcon: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Qiymat o'ngda; nom bilan bitta qatorga sig'masa (320 dp, katta shrift) — nom so'z o'rtasidan bo'linmaydi, qiymat pastga
  // tushadi.
  rowBody: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 12,
    rowGap: 2,
  },
  // `flexShrink: 1` bo'lsa Yoga (Android/iOS) qiymatni pastga tushirmay, nomni siqib bo'lib yuboradi (brauzer unday emas).
  rowText: { flexGrow: 1, flexShrink: 0, maxWidth: '100%', gap: 2 },
});
