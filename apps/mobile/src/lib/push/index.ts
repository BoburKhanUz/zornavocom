import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';
import { api } from '@/api';
import { createPushRegistration } from '@/features/pushRegistration';
import { i18n } from '@/i18n';
import { kvStorage } from '@/lib/kvStorage';
import { logger } from '@/lib/logger';

const LAST_KEY = 'zornavo.push.last-token';

/** Native qurilma tokeni (FCM — Android, APNs — iOS); server to'g'ridan-to'g'ri shu provayderlarga yuboradi. */
async function getToken() {
  if (!Device.isDevice) return null; // emulyatorda push yo'q
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== 'granted') return null;
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', { name: 'Zornavo', importance: AndroidImportance.DEFAULT });
  }
  const t = await Notifications.getDevicePushTokenAsync();
  if (typeof t.data !== 'string' || t.data.length < 8) return null;
  return { token: t.data, provider: t.type === 'ios' ? ('apns' as const) : ('fcm' as const) };
}

export const push = createPushRegistration({
  getToken,
  platform: Platform.OS === 'ios' ? 'ios' : 'android',
  locale: () => i18n.language,
  register: api.notifications.registerPushToken,
  unregister: api.notifications.unregisterPushToken,
  lastSent: {
    get: async () => (await kvStorage.getItem(LAST_KEY)) as string | null,
    set: async (v) => {
      if (v) await kvStorage.setItem(LAST_KEY, v);
      else await kvStorage.removeItem(LAST_KEY);
    },
  },
});

export function syncPushToken() {
  void push.sync().catch((e) => logger.warn('push token sync failed', e));
}
