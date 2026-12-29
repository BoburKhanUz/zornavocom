import NetInfo from '@react-native-community/netinfo';
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  Inter_900Black,
  useFonts,
} from '@expo-google-fonts/inter';
import { QueryClientProvider } from '@tanstack/react-query';
import { DarkTheme, Stack, ThemeProvider, router, usePathname } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { AppState, Platform, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { adController, refreshAdEntitlements } from '@/ads';
import { api, onMfaRequired, onSessionEnd } from '@/api';
import { openNotificationTarget } from '@/features/notifications/openNotification';
import { queryClient } from '@/api/hooks';
import { AnimatedSplash, splashIntroPlayed } from '@/components/brand/AnimatedSplash';
import { BottomChrome } from '@/components/chrome/BottomChrome';
import { FullPlayer } from '@/components/player/FullPlayer';
import { SheetHost } from '@/components/sheets/SheetHost';
import { OfflineBanner } from '@/components/ui/OfflineBanner';
import { ToastHost } from '@/components/ui/ToastHost';
import { i18n, setLocale } from '@/i18n';
import { logger } from '@/lib/logger';
import { setObservabilityUser } from '@/lib/observability';
import { getOfflineStore } from '@/lib/offline';
import { useDownloads } from '@/lib/offline/downloads';
import { listenNotificationOpens, syncPushToken } from '@/lib/push';
import { handlePushOpen } from '@/features/notifications/pushOpen';
import { bindOfflinePlayback } from '@/features/offlinePlayback';
import { scheduleOfflineRecheck } from '@/features/offlineLicense';
import { bindStreamRefresh } from '@/features/streamRefresh';
import { AppUpdateGate } from '@/features/listener/AppUpdateGate';
import { GuestAccessGate } from '@/features/listener/GuestAccessGate';
import { useListenerWiring } from '@/features/listener/wiring';
import { offlineWindow, playerEngine, playerStore, streamResolver } from '@/player';
import { onLogout, useAuth } from '@/stores/auth';
import { useLibrary } from '@/stores/library';
import { usePlayerUi } from '@/stores/playerUi';
import { useSettings } from '@/stores/settings';
import { toast } from '@/stores/toast';
import { colors } from '@/theme';
import { RadioAutoTopUp } from '@/social/radioRuntime';
import { Autoplay } from '@/oqim/autoplayRuntime';
import { OqimAutoTopUp } from '@/oqim/runtime';
import { PremiumUpsellSheet } from '@/components/premium/PremiumUpsellSheet';
import { orientationPolicy } from '@/lib/orientation';

void SplashScreen.preventAutoHideAsync().catch(() => undefined);

const theme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: colors.bg,
    card: colors.bg,
    primary: colors.accent,
    text: colors.text,
    border: colors.border,
  },
};

const PUSH_OPEN_DEPS = {
  open: (n: Parameters<typeof openNotificationTarget>[0]) => openNotificationTarget(n),
  markRead: (ids: string[]) => api.notifications.markRead(ids),
  openInbox: () => router.push('/notifications'),
};

/** Bir martalik global obunalar (ilova ishga tushganda). */
function useAppWiring() {
  const status = useAuth((s) => s.status);
  // Xatolarni kuzatish: faqat ichki foydalanuvchi id (telefon/email emas).
  const userId = useAuth((s) => s.user?.id);
  useEffect(() => setObservabilityUser(userId ?? null), [userId]);
  const mfaPending = useAuth((s) => s.mfaPending);
  const pathname = usePathname();

  // Telefon — portret, planshet — erkin aylanadi.
  useEffect(() => orientationPolicy.start(), []);

  // SEC2-N01: istalgan so'rov `403 MFA_REQUIRED` qaytarsa yoki ilova 2FA tasdiqlanmagan sessiya bilan ochilsa — 2FA ekrani.
  useEffect(() => {
    const off = onMfaRequired(() => useAuth.getState().requireMfa());
    return () => {
      off();
    };
  }, []);
  // To'liq pleyer barcha ekranlar ustida turadi: marshrut o'zgarsa (push bildirishnoma, deep link, mehmon "like" →
  // /login) yangi ekran uning ortida yashirinib qolmasligi uchun varaq yopiladi.
  useEffect(() => {
    if (usePlayerUi.getState().expanded) usePlayerUi.getState().setExpanded(false);
  }, [pathname]);

  useEffect(() => {
    if (!mfaPending || pathname === '/mfa') return;
    const id = setTimeout(() => router.push('/mfa'), 0);
    return () => clearTimeout(id);
  }, [mfaPending, pathname]);

  useEffect(() => {
    void useAuth.getState().bootstrap();
    const offline = getOfflineStore();
    try {
      // Oldingi sessiyadan (ilova o'ldirilgan/qulagan) qolgan shifrsiz nusxalar.
      offline?.purgeTemp();
    } catch (e) {
      logger.warn('offline purge failed', e);
    }
    // Shifrsiz nusxa faqat joriy + keyingi trek uchun; trek almashganda/to'xtaganda/fonda (pauzada) o'chiriladi.
    const unbindOffline =
      offline && offlineWindow
        ? bindOfflinePlayback(playerStore, offlineWindow, AppState, (uri) =>
            offline.tempTrackOf(uri),
          )
        : () => undefined;
    // CDN havolalari: joriy + keyingi treklar uchun o'z vaqtida olinadi/yangilanadi (imzo muddati qisqa).
    const unbindStream = bindStreamRefresh(playerStore, streamResolver);
    // Tinglash tarixi: trek almashganda yoziladi.
    const unsubHistory = playerStore.subscribe((s, prev) => {
      if (s.index !== prev.index && s.index >= 0) {
        const tr = s.queue[s.index];
        if (tr && !tr.ad) useLibrary.getState().pushHistory(tr);
      }
    });
    const unsubLogout = onLogout(() => {
      void playerStore.getState().reset();
      usePlayerUi.getState().setExpanded(false);
      useLibrary.getState().reset();
      queryClient.clear();
    });
    const unsubSession = onSessionEnd((reason) => {
      if (reason !== 'logout')
        toast({ message: i18n.t('toast.sessionEnded'), tone: 'error', durationMs: 6000 });
    });
    return () => {
      unbindOffline();
      unbindStream();
      unsubHistory();
      unsubLogout();
      unsubSession();
    };
  }, []);

  useEffect(() => {
    if (status !== 'authed') return;
    void playerEngine.setup().catch((e) => logger.error('player setup failed', e));
    void useLibrary.getState().hydrateLikes();
    void useLibrary.getState().syncPlaylists();
    void useDownloads.getState().hydrateAndValidate();
    // Offline litsenziyalar: `offline_recheck_days` oralig'ida onlayn qayta tekshiruv (oldinga chiqqanda / tarmoq qaytganda).
    const detachOfflineRecheck = scheduleOfflineRecheck({
      isDue: () => useDownloads.getState().validationDue(),
      validate: () => useDownloads.getState().hydrateAndValidate(),
      appState: AppState,
      netInfo: NetInfo,
    });
    syncPushToken();
    // Reklama: chastota va "reklama yo'q" (premium / ads_enabled=false) serverdan; ilova oldinga chiqqanda yangilanadi.
    void refreshAdEntitlements();
    const detachAds = adController.attach(playerStore);
    const appState = AppState.addEventListener(
      'change',
      (st) => st === 'active' && void refreshAdEntitlements(),
    );
    // Push bosilganda — tegishli ekran (kirgan foydalanuvchi uchun).
    const unlisten = listenNotificationOpens((data) =>
      handlePushOpen(data, queryClient, { ...PUSH_OPEN_DEPS }),
    );
    return () => {
      unlisten();
      detachOfflineRecheck();
      detachAds();
      appState.remove();
      adController.applyEntitlements(null);
    };
  }, [status]);

  // Saqlangan til afzalligi (persist qayta tiklangach).
  useEffect(() => {
    const apply = () => {
      const l = useSettings.getState().locale;
      if (l && i18n.language !== l) setLocale(l);
    };
    apply();
    return useSettings.persist.onFinishHydration(apply);
  }, []);
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    Inter_900Black,
  });
  const authStatus = useAuth((s) => s.status);
  useAppWiring();
  useListenerWiring();

  const ready = (fontsLoaded || Boolean(fontError)) && authStatus !== 'loading';
  // Sovuq start: native splash (faqat belgi) → animatsion intro (AnimatedSplash o'zi native splashni yashiradi).
  // Fondan qaytish / issiq deep link'da intro yo'q — splash odatdagidek tayyor bo'lganda yashiriladi.
  const [intro, setIntro] = useState(() => !splashIntroPlayed());
  useEffect(() => {
    if (ready && !intro) void SplashScreen.hideAsync().catch(() => undefined);
  }, [ready, intro]);
  const splash = intro ? <AnimatedSplash ready={ready} onDone={() => setIntro(false)} /> : null;

  if (!fontsLoaded && !fontError) return <View style={styles.root}>{splash}</View>;

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <ThemeProvider value={theme}>
            <StatusBar style="light" />
            <View style={styles.root}>
              <Stack
                screenOptions={{
                  headerShown: false,
                  contentStyle: { backgroundColor: colors.bg },
                  animation: Platform.OS === 'android' ? 'fade_from_bottom' : 'default',
                }}
              >
                <Stack.Screen name="(tabs)" />
                <Stack.Screen
                  name="(auth)"
                  options={{
                    presentation: Platform.OS === 'ios' ? 'modal' : 'card',
                    animation: 'slide_from_bottom',
                  }}
                />
              </Stack>
              <BottomChrome />
              <FullPlayer />
              <OfflineBanner />
              <ToastHost />
              <SheetHost />
              <PremiumUpsellSheet />
              <RadioAutoTopUp />
              <OqimAutoTopUp />
              <Autoplay />
              <GuestAccessGate />
              <AppUpdateGate ready={!intro} />
              {splash}
            </View>
          </ThemeProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({ root: { flex: 1, backgroundColor: colors.bg } });
