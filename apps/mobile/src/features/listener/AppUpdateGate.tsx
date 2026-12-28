import { maintenanceMessage } from '@zornavo/shared';
import { LinearGradient } from 'expo-linear-gradient';
import { usePathname } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, Platform, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { Text } from '@/components/ui/Text';
import { ZornavoMark } from '@/components/ui/ZornavoMark';
import { usePlayer } from '@/player';
import { useFreeTier } from '@/stores/freeTier';
import { usePlayerUi } from '@/stores/playerUi';
import { useSheet } from '@/stores/sheet';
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

/** Bosh sahifa ochilib, ko'z o'rgangach chiqadi (ilova ochilishi bilan urilmaydi). */
export const SOFT_UPDATE_DELAY_MS = 1500;

/**
 * Yangi versiya oynasini hozir ko'rsatish o'rinlimi: faqat bosh sahifada, musiqa ijro etilmayotganda va boshqa panel
 * yoki to'liq pleyer ochiq bo'lmaganda (iOS bir vaqtda ikkita `Modal` ocholmaydi).
 */
function useCalmMoment(): boolean {
  const home = usePathname() === '/';
  const quiet = usePlayer((s) => s.status !== 'playing' && s.status !== 'loading');
  const expanded = usePlayerUi((s) => s.expanded);
  const sheet = useSheet((s) => s.content !== null);
  const upsell = useFreeTier((s) => s.upsell !== null);
  return home && quiet && !expanded && !sheet && !upsell;
}

/** Yumshoq yangilash oynasi: har versiya uchun bir marta (yopilsa ham, do'konga o'tilsa ham qayta chiqmaydi). */
export function SoftUpdateSheet({ due }: { due: boolean }) {
  const { t } = useTranslation('listener');
  const gate = useClientConfig((s) => s.gate);
  const dismiss = useClientConfig((s) => s.dismissUpdate);
  const calm = useCalmMoment();
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  const waiting = due && calm && !open && !done;
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setOpen(true), SOFT_UPDATE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [waiting]);
  const close = () => {
    setDone(true);
    setOpen(false);
    dismiss();
  };
  return (
    <BottomSheet visible={open} onClose={close}>
      <View style={styles.soft} testID="soft-update">
        <View style={styles.appIcon}>
          <ZornavoMark size={56} />
        </View>
        <Text variant="heading" accessibilityRole="header" style={styles.center}>
          {t('update.softTitle')}
        </Text>
        <Text variant="body" color={colors.textSecondary} style={styles.center}>
          {gate?.latest
            ? t('update.softBody', { version: gate.latest })
            : t('update.softBodyNoVersion')}
        </Text>
        <Button
          title={t('update.action')}
          size="lg"
          fullWidth
          style={styles.softAction}
          onPress={() => {
            close();
            void openStore(storeUrlFor(gate), t('update.openFailed'));
          }}
        />
        <Button title={t('update.later')} kind="ghost" fullWidth onPress={close} />
      </View>
    </BottomSheet>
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

/** Ildiz maketida: majburiy → bloklovchi ekran; yumshoq → pastki oyna; texnik ishlar → banner. `ready` — splash tugagan. */
export function AppUpdateGate({ ready = true }: { ready?: boolean }) {
  const { state, gate, dismissed } = useAppUpdate();
  const maintenance = usePublicSettings().maintenance_mode.enabled;
  // Sarlavha ustini doim yopmasligi uchun texnik ishlar bannerini foydalanuvchi yopa oladi (shu seans uchun).
  const [maintHidden, setMaintHidden] = useState(false);
  if (state === 'force') return <ForceUpdateScreen />;
  // Saqlangan qaror eski bo'lishi mumkin: ilova allaqachon shu versiyaga yangilangan bo'lsa eslatilmaydi.
  const due = ready && state === 'soft' && !dismissed && gate?.latest !== appVersion();
  return (
    <>
      {maintenance && !maintHidden ? (
        <View style={styles.top} pointerEvents="box-none">
          <MaintenanceBanner onClose={() => setMaintHidden(true)} />
        </View>
      ) : null}
      <SoftUpdateSheet due={due} />
    </>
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
  soft: { alignItems: 'center', gap: 8, paddingHorizontal: 24, paddingTop: 12 },
  appIcon: {
    width: 84,
    height: 84,
    marginBottom: 12,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  softAction: { marginTop: 16 },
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
