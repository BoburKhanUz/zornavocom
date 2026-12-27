import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';
import { useSettings } from '@/stores/settings';

/**
 * Ilovadagi yagona tebranish (haptics) nuqtasi — `expo-haptics` ni to'g'ridan-to'g'ri import qilmang (ESLint taqiqlaydi).
 * Foydalanuvchi Sozlamalarda "Vibratsiya"ni o'chirgan bo'lsa yoki web'da — hech narsa qilmaydi. Hech qachon xato otmaydi.
 */
function enabled(): boolean {
  if (Platform.OS === 'web') return false;
  try {
    return useSettings.getState().hapticsEnabled !== false;
  } catch {
    return false;
  }
}

function fire(run: () => Promise<void>): void {
  if (!enabled()) return;
  try {
    void run().catch(() => undefined);
  } catch {
    // Native modul yo'q (Expo Go / eski build) — jim.
  }
}

/** Tanlash (tab, ro'yxat elementi, rejim almashtirish). */
export const tap = (): void => fire(() => Haptics.selectionAsync());
export const light = (): void => fire(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light));
export const medium = (): void =>
  fire(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium));
export const success = (): void =>
  fire(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));
export const warning = (): void =>
  fire(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning));
export const error = (): void =>
  fire(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error));

/** Sozlamalardagi "Vibratsiya" kaliti: holatni saqlaydi, yoqilganda tasdiq sifatida bitta yengil tebranish. */
export function setHapticsEnabled(v: boolean): void {
  useSettings.getState().setHapticsEnabled(v);
  if (v) light();
}

export const haptics = { tap, light, medium, success, warning, error };
