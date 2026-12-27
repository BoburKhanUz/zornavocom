import { guestAccessAllowed } from '@zornavo/shared';
import { router, useGlobalSearchParams, usePathname } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { onLoginRequired } from '@/api';
import { guestGateDecision, returnTargetOf, useGuestReturn } from '@/features/guestAccess';
import { useAuth } from '@/stores/auth';
import { colors } from '@/theme';
import { usePublicSettings } from './clientConfig';
import { refreshClientConfig } from './wiring';

/** `guest_access_mobile = false` va foydalanuvchi kirmagan bo'lsa — true (kirish ekranidan tashqari hech narsa yo'q). */
export function useGuestAccessClosed(): boolean {
  const settings = usePublicSettings();
  const status = useAuth((s) => s.status);
  return !guestAccessAllowed(settings, 'mobile') && status !== 'authed';
}

/**
 * "Faqat akkaunt bilan" (`guest_access_mobile = false`) — ildiz maketida. Mehmon (splashdan keyin, deep link yoki
 * ulashilgan havola bilan ham) faqat auth stekiga tushadi; ochmoqchi bo'lgan sahifa eslab qolinadi va kirgandan
 * keyin ochiladi (`closeAuth`). Oxirgi ma'lum sozlama qurilmada saqlanadi (oflayn sovuq startda ham amal qiladi);
 * API `401 LOGIN_REQUIRED` qaytarsa sozlamalar darhol yangilanadi.
 */
export function GuestAccessGate() {
  const settings = usePublicSettings();
  const status = useAuth((s) => s.status);
  const pathname = usePathname() ?? '/';
  const params = useGlobalSearchParams();
  const decision = guestGateDecision({
    closed: !guestAccessAllowed(settings, 'mobile'),
    status,
    pathname,
  });

  useEffect(() => {
    const off = onLoginRequired(() => void refreshClientConfig(true));
    return () => {
      off();
    };
  }, []);

  useEffect(() => {
    if (decision !== 'redirect') return;
    useGuestReturn
      .getState()
      .remember(returnTargetOf(pathname, params as Record<string, string | string[] | undefined>));
    router.replace('/login');
    // params obyekti har renderda yangi — faqat yo'l va qaror o'zgarganda.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [decision, pathname]);

  if (decision === 'allow') return null;
  // Yo'naltirish paytida katalog bir lahza ham ko'rinmasin.
  return (
    <View
      style={[StyleSheet.absoluteFill, styles.cover]}
      testID="guest-gate"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <ActivityIndicator color={colors.accent} />
    </View>
  );
}

const styles = StyleSheet.create({
  cover: {
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 90,
    elevation: 90,
  },
});
