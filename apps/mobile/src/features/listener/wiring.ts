import NetInfo from '@react-native-community/netinfo';
import { randomUUID } from 'expo-crypto';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { listenerApi } from '@/api/listener';
import { getInstallId } from '@/auth/deviceId';
import { i18n } from '@/i18n';
import { kvStorage } from '@/lib/kvStorage';
import { logger } from '@/lib/logger';
import { playerStore } from '@/player';
import { useAuth } from '@/stores/auth';
import { useLibrary } from '@/stores/library';
import { useFreeTier } from '@/stores/freeTier';
import {
  appVersion,
  devicePlatform,
  useClientConfig,
  type ClientConfigFetchers,
} from './clientConfig';
import { createPlayReporter, type PlayReporter } from './playReporting';

const fetchers: ClientConfigFetchers = {
  flags: listenerApi.flags,
  publicSettings: listenerApi.publicSettings,
  appVersion: listenerApi.appVersion,
};

let reporter: PlayReporter | null = null;
export function getPlayReporter(): PlayReporter {
  if (!reporter) {
    const p = devicePlatform();
    reporter = createPlayReporter({
      storage: kvStorage,
      send: listenerApi.recordPlays,
      uuid: randomUUID,
      platform: p,
      appVersion: appVersion(),
    });
  }
  return reporter;
}

/** Bayroqlar va ochiq sozlamalarni yangilash (`force` — kesh muddatidan qat'i nazar). */
export async function refreshClientConfig(force = false) {
  let deviceId: string | undefined;
  try {
    deviceId = await getInstallId();
  } catch {
    deviceId = undefined;
  }
  await useClientConfig.getState().refresh(fetchers, { force, locale: i18n.language, deviceId });
}

/**
 * Bepul tarif holati serverdan (`GET /player/entitlements`): skip limiti (Premium/cheksiz — null), faqat aralash ijro
 * (`shuffleOnly`) va xush kelibsiz sinov muddati (`trialEndsAt`).
 */
export async function syncSkipLimit() {
  try {
    const e = await listenerApi.entitlements();
    playerStore
      .getState()
      .setSkipLimit(e.skipLimitPerHour && e.skipLimitPerHour > 0 ? e.skipLimitPerHour : null);
    useFreeTier
      .getState()
      .setEntitlements({ shuffleOnly: e.shuffleOnly ?? false, trialEndsAt: e.trialEndsAt ?? null });
  } catch (e) {
    logger.warn('entitlements fetch failed', e);
  }
}

/**
 * Tinglovchi funksiyalari uchun global obunalar: tinglash hodisalari (offline navbat), bayroqlar va ochiq sozlamalar,
 * ilova versiyasi tekshiruvi (ishga tushganda va ilova qayta ochilganda), skip limiti, server obunalari.
 */
export function useListenerWiring() {
  const status = useAuth((s) => s.status);
  const userId = useAuth((s) => s.user?.id ?? null);

  useEffect(() => {
    const rep = getPlayReporter();
    let prev = playerStore.getState();
    rep.onPlayerState(prev, null);
    const unsubPlayer = playerStore.subscribe((s) => {
      rep.onPlayerState(s, prev);
      prev = s;
    });
    // Limit tugadi — bitta joyda (pleyer, mini-pleyer, qulf ekrani tugmalari): Premium upsell oynasi, teskari sanoq bilan.
    const unsubSkip = playerStore.subscribe((s, p) => {
      if (!s.skipDenied || s.skipDenied === p.skipDenied) return;
      const sec = s.skipDenied.retryAfterSec;
      useFreeTier
        .getState()
        .openUpsell({
          reason: 'skip',
          retryAt: sec ? Date.now() + sec * 1000 : null,
          limit: s.skipLimit,
        });
    });
    const unsubNet = NetInfo.addEventListener((n) => {
      if (n.isConnected && n.isInternetReachable !== false) void rep.flush();
    });
    const appSub = AppState.addEventListener('change', (st) => {
      if (st === 'active') {
        void rep.flush();
        void refreshClientConfig();
        void useClientConfig.getState().checkVersion(fetchers);
        if (useAuth.getState().status === 'authed') void syncSkipLimit();
      } else if (st === 'background') {
        void rep.persistCurrent().then(() => rep.flush());
      }
    });
    void refreshClientConfig(true);
    void useClientConfig.getState().checkVersion(fetchers);
    const interval = setInterval(() => void rep.flush(), 60_000);
    return () => {
      unsubPlayer();
      unsubSkip();
      unsubNet();
      appSub.remove();
      clearInterval(interval);
      rep.dispose();
    };
  }, []);

  useEffect(() => {
    void getPlayReporter().setUser(status === 'authed' ? userId : null);
    if (status !== 'authed') {
      useFreeTier.getState().setEntitlements({ shuffleOnly: false, trialEndsAt: null });
      return;
    }
    void syncSkipLimit();
    void useLibrary.getState().hydrateFollows();
    void refreshClientConfig(true);
  }, [status, userId]);
}
