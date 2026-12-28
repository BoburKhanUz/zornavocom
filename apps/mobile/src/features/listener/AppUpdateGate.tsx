import { maintenanceMessage } from '@zornavo/shared';
import { LinearGradient } from 'expo-linear-gradient';
import { useState } from 'react';
import { Linking, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { Text } from '@/components/ui/Text';
import { useFontScale } from '@/lib/qaFontScale';
import { toast } from '@/stores/toast';
import { colors, radius } from '@/theme';
import {
  appVersion,
  storeUrlFor,
  useAppUpdate,
  useClientConfig,
  usePublicSettings,
} from './clientConfig';

async function openStore(url: string, failMessage: string) {
  try {
    await Linking.openURL(url);
  } catch {
    toast({ message: failMessage, tone: 'error' });
  }
}

/** Majburiy yangilash: butun ekranni yopadi, orqaga qaytib bo'lmaydi (faqat do'konga o'tish). */
export function ForceUpdateScreen() {
  const { t } = useTranslation('listener');
  const insets = useSafeAreaInsets();
  const gate = useClientConfig((s) => s.gate);
  const url = storeUrlFor(gate);
  return (
    <View
      style={[
        StyleSheet.absoluteFill,
        styles.force,
        { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 },
      ]}
      accessibilityViewIsModal
      testID="force-update"
    >
      <LinearGradient
        colors={[colors.accentGlow, 'transparent']}
        style={styles.glow}
        pointerEvents="none"
      />
      <View style={styles.forceBody}>
        <View style={styles.badge}>
          <Icon name="arrow-up-circle" size={56} color={colors.accent} />
        </View>
        <Text variant="title" accessibilityRole="header" style={styles.center}>
          {t('update.forceTitle')}
        </Text>
        <Text variant="body" style={styles.center}>
          {t('update.forceBody')}
        </Text>
        <Text variant="caption" color={colors.textMuted} style={styles.center}>
          {t('update.currentVersion', { version: appVersion() })}
        </Text>
      </View>
      <Button
        title={
          Platform.OS === 'android' ? t('update.forceStoreAndroid') : t('update.forceStoreIos')
        }
        icon="open-outline"
        size="lg"
        fullWidth
        onPress={() => void openStore(url, t('update.openFailed'))}
        testID="force-update-open"
      />
    </View>
  );
}

/** Yumshoq yangilash banneri (yopsa — shu versiya uchun qayta chiqmaydi). */
export function SoftUpdateBanner({ belowBanner = false }: { belowBanner?: boolean }) {
  const { t } = useTranslation('listener');
  const insets = useSafeAreaInsets();
  const gate = useClientConfig((s) => s.gate);
  const dismiss = useClientConfig((s) => s.dismissUpdate);
  const { width } = useWindowDimensions();
  // Tor ekran yoki katta shriftda tugma matnni qisib qo'ymasin — pastki qatorga tushadi.
  const stacked = width / useFontScale() < 380;
  const action = (
    <Button
      title={t('update.action')}
      size="sm"
      fullWidth={stacked}
      style={stacked ? undefined : styles.softAction}
      onPress={() => void openStore(storeUrlFor(gate), t('update.openFailed'))}
    />
  );
  return (
    <Animated.View
      entering={FadeInDown}
      exiting={FadeOutDown}
      style={[styles.soft, { marginTop: belowBanner ? 8 : insets.top + 8 }]}
      accessibilityRole="alert"
      testID="soft-update"
    >
      <View style={styles.softRow}>
        <Icon name="sparkles" size={20} color={colors.accent} />
        <View style={styles.softText}>
          <Text variant="label" numberOfLines={2}>
            {t('update.softTitle')}
          </Text>
          <Text variant="caption" numberOfLines={2}>
            {gate?.latest
              ? t('update.softBody', { version: gate.latest })
              : t('update.softBodyNoVersion')}
          </Text>
        </View>
        {stacked ? null : action}
        <IconButton
          icon="close"
          label={t('update.later')}
          size={20}
          color={colors.textSecondary}
          onPress={dismiss}
        />
      </View>
      {stacked ? action : null}
    </Animated.View>
  );
}

/** Texnik ishlar banneri (`settings.maintenance_mode`). */
export function MaintenanceBanner({ onClose }: { onClose: () => void }) {
  const { t, i18n } = useTranslation('listener');
  const { t: tc } = useTranslation();
  const insets = useSafeAreaInsets();
  const settings = usePublicSettings();
  const msg = maintenanceMessage(settings, i18n.language) ?? t('maintenance.fallback');
  return (
    <View
      style={[styles.maint, { paddingTop: insets.top + 6 }]}
      accessibilityRole="alert"
      testID="maintenance-banner"
    >
      <Icon name="construct-outline" size={18} color={colors.onAccent} />
      <Text variant="caption" color={colors.onAccent} style={styles.maintText} numberOfLines={3}>
        {`${t('maintenance.title')}: ${msg}`}
      </Text>
      <IconButton
        icon="close"
        label={tc('common.close')}
        size={18}
        color={colors.onAccent}
        onPress={onClose}
      />
    </View>
  );
}

/** Ildiz maketida: majburiy → bloklovchi ekran; yumshoq → banner; texnik ishlar → banner. */
export function AppUpdateGate() {
  const { state, dismissed } = useAppUpdate();
  const maintenance = usePublicSettings().maintenance_mode.enabled;
  // Sarlavha ustini doim yopmasligi uchun texnik ishlar bannerini foydalanuvchi yopa oladi (shu seans uchun).
  const [maintHidden, setMaintHidden] = useState(false);
  if (state === 'force') return <ForceUpdateScreen />;
  const showMaint = maintenance && !maintHidden;
  const showSoft = state === 'soft' && !dismissed;
  if (!showMaint && !showSoft) return null;
  // Ikkala banner bitta ustunda — bir-birini yopmaydi.
  return (
    <View style={styles.top} pointerEvents="box-none">
      {showMaint ? <MaintenanceBanner onClose={() => setMaintHidden(true)} /> : null}
      {showSoft ? <SoftUpdateBanner belowBanner={showMaint} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  force: {
    backgroundColor: colors.bg,
    paddingHorizontal: 24,
    justifyContent: 'space-between',
    zIndex: 100,
    elevation: 100,
  },
  glow: { position: 'absolute', top: 0, left: 0, right: 0, height: 320 },
  forceBody: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    maxWidth: 480,
    alignSelf: 'center',
  },
  badge: {
    width: 104,
    height: 104,
    borderRadius: 52,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  center: { textAlign: 'center' },
  top: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 50, elevation: 50 },
  soft: {
    marginHorizontal: 12,
    gap: 10,
    padding: 12,
    borderRadius: radius.lg,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  softRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  softText: { flex: 1, gap: 2 },
  softAction: { alignSelf: 'center' },
  maint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingBottom: 8,
    backgroundColor: colors.warning,
  },
  maintText: { flex: 1, fontFamily: 'Inter_600SemiBold' },
});
