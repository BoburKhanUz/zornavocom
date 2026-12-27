import {
  DEFAULT_PUBLIC_SETTINGS,
  appUpdateState,
  clientPublicSettingsSchema,
  resolveListenerFlag,
  type AppUpdateState,
  type AppVersionGate,
  type ClientPublicSettings,
  type ListenerFlagKey,
} from '@zornavo/shared';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { FlagsQuery } from '@/api/listener';
import { kvStorage } from '@/lib/kvStorage';
import { env } from '@/lib/env';
import { logger } from '@/lib/logger';

/** Bayroqlar va ochiq sozlamalar keshi: shu muddatdan yangi bo'lsa qayta so'ralmaydi. */
export const CLIENT_CONFIG_TTL_MS = 5 * 60_000;

export const appVersion = (): string => Constants.expoConfig?.version ?? '0.0.0';
export const devicePlatform = (): 'ios' | 'android' | 'web' =>
  Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web';

export interface ClientConfigFetchers {
  flags: (q: FlagsQuery) => Promise<{ flags: Record<string, boolean> }>;
  publicSettings: () => Promise<ClientPublicSettings>;
  appVersion: (platform: 'ios' | 'android', version: string) => Promise<AppVersionGate>;
}

interface ClientConfigState {
  flags: Record<string, boolean>;
  settings: ClientPublicSettings;
  fetchedAt: number;
  gate: AppVersionGate | null;
  /** Yumshoq yangilash bannerini yopgan versiya (shu versiya uchun qayta ko'rsatilmaydi). */
  dismissedUpdate: string | null;
  refresh(
    fetchers: ClientConfigFetchers,
    opts?: { force?: boolean; locale?: string; deviceId?: string },
  ): Promise<void>;
  checkVersion(fetchers: ClientConfigFetchers): Promise<void>;
  dismissUpdate(): void;
}

let inflight: Promise<void> | null = null;

/** `GET /flags` + `GET /settings/public` (kesh bilan) va `GET /app-version`. Oxirgi qiymatlar qurilmada saqlanadi. */
export const useClientConfig = create<ClientConfigState>()(
  persist(
    (set, get) => ({
      flags: {},
      settings: DEFAULT_PUBLIC_SETTINGS,
      fetchedAt: 0,
      gate: null,
      dismissedUpdate: null,

      refresh(fetchers, opts = {}) {
        if (!opts.force && Date.now() - get().fetchedAt < CLIENT_CONFIG_TTL_MS)
          return Promise.resolve();
        if (inflight) return inflight;
        const platform = devicePlatform();
        const version = appVersion();
        inflight = (async () => {
          const [flags, settings] = await Promise.allSettled([
            fetchers.flags({
              platform,
              ...(/^\d+\.\d+\.\d+$/.test(version) ? { appVersion: version } : {}),
              ...(opts.locale ? { locale: opts.locale } : {}),
              ...(opts.deviceId ? { deviceId: opts.deviceId } : {}),
            }),
            fetchers.publicSettings(),
          ]);
          const patch: Partial<ClientConfigState> = {};
          if (flags.status === 'fulfilled') patch.flags = flags.value.flags;
          else logger.warn('flags fetch failed', flags.reason);
          if (settings.status === 'fulfilled') patch.settings = settings.value;
          else logger.warn('public settings fetch failed', settings.reason);
          if (flags.status === 'fulfilled' && settings.status === 'fulfilled')
            patch.fetchedAt = Date.now();
          set(patch);
        })().finally(() => {
          inflight = null;
        });
        return inflight;
      },

      async checkVersion(fetchers) {
        const device = devicePlatform();
        // Web'da do'kon versiyasi yo'q; faqat mock rejimda (brauzer prevyu/skrinshot) iOS sifatida tekshiriladi.
        if (device === 'web' && !env.useMocks) return;
        const platform = device === 'web' ? 'ios' : device;
        try {
          set({ gate: await fetchers.appVersion(platform, appVersion()) });
        } catch (e) {
          // Tarmoq xatosida oldingi (saqlangan) qaror qoladi: majburiy yangilashni offline chetlab bo'lmasin.
          logger.warn('app-version check failed', e);
        }
      },

      dismissUpdate() {
        set({ dismissedUpdate: get().gate?.latest ?? null });
      },
    }),
    {
      name: 'zornavo.client-config.v1',
      storage: createJSONStorage(() => kvStorage),
      partialize: (s) => ({
        flags: s.flags,
        settings: s.settings,
        gate: s.gate,
        dismissedUpdate: s.dismissedUpdate,
      }),
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<ClientConfigState>;
        const settings = clientPublicSettingsSchema.safeParse(p.settings ?? {});
        return {
          ...current,
          ...p,
          settings: settings.success ? settings.data : DEFAULT_PUBLIC_SETTINGS,
          fetchedAt: 0,
        };
      },
    },
  ),
);

export function useFlag(key: ListenerFlagKey): boolean {
  return useClientConfig((s) => resolveListenerFlag(s.flags, key));
}
export const isFlagOn = (key: ListenerFlagKey) =>
  resolveListenerFlag(useClientConfig.getState().flags, key);

export function usePublicSettings(): ClientPublicSettings {
  return useClientConfig((s) => s.settings);
}

/**
 * Ilova versiyasi qarori. Saqlangan qaror joriy versiyaga tegishli bo'lmasligi mumkin (ilova yangilandi) —
 * shuning uchun `force` faqat server shu versiya uchun javob bergandan keyin ishonchli; yangilangandan so'ng
 * birinchi tekshiruv uni darhol yangilaydi.
 */
export function useAppUpdate(): {
  state: AppUpdateState;
  gate: AppVersionGate | null;
  dismissed: boolean;
} {
  const gate = useClientConfig((s) => s.gate);
  const dismissed = useClientConfig((s) => s.dismissedUpdate);
  const state = appUpdateState(gate);
  return {
    state,
    gate,
    dismissed: state === 'soft' && dismissed !== null && dismissed === gate?.latest,
  };
}

/** Do'kon havolasi: admin `storeUrl` → env → standart (Android: Google Play paket bo'yicha). */
export function storeUrlFor(
  gate: Pick<AppVersionGate, 'storeUrl'> | null,
  platform = devicePlatform(),
): string {
  const fromServer = gate?.storeUrl;
  if (fromServer && /^(https:\/\/|itms-apps:\/\/|market:\/\/)/i.test(fromServer)) return fromServer;
  if (platform === 'android') {
    if (env.androidStoreUrl) return env.androidStoreUrl;
    const pkg = Constants.expoConfig?.android?.package ?? 'com.zornavo.app';
    return `https://play.google.com/store/apps/details?id=${encodeURIComponent(pkg)}`;
  }
  return env.iosStoreUrl || env.webUrl;
}
