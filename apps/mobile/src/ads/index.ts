import { useStore } from 'zustand';
import { Linking } from 'react-native';
import { usePlayerUi } from '@/stores/playerUi';
import { adsApi } from './api';
import { createMobileAdController, type MobileAdState } from './controller';

export const adController = createMobileAdController({
  api: adsApi,
  openUrl: (url) => void Linking.openURL(url),
  onStart: () => usePlayerUi.getState().setExpanded(false),
});

export function useAdState<T>(selector: (s: MobileAdState) => T): T {
  return useStore(adController.store, selector);
}

/** Server huquqlarini yangilash (kirishda, ilova oldinga chiqqanda). Xato bo'lsa reklama ko'rsatilmaydi. */
export async function refreshAdEntitlements(): Promise<void> {
  try {
    adController.applyEntitlements(await adsApi().entitlements());
  } catch {
    adController.applyEntitlements(null);
  }
}
