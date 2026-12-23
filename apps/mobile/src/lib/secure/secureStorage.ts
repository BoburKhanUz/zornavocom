import * as SecureStore from 'expo-secure-store';

/**
 * Maxfiy qiymatlar faqat Keychain (iOS) / Keystore (Android) da.
 * AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: ekran qulflangan holda fonda tinglash davomida token
 * yangilanishi mumkin, lekin qiymat iCloud/zaxira nusxaga ko'chmaydi.
 */
const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

export const secureStorage = {
  get: (key: string) => SecureStore.getItemAsync(key, OPTIONS),
  set: (key: string, value: string) => SecureStore.setItemAsync(key, value, OPTIONS),
  remove: (key: string) => SecureStore.deleteItemAsync(key, OPTIONS),
};

/** Web'dagi mock sessiya saqlash joyi (`secureStorage.web.ts`); native'da kerak emas (Keychain/Keystore). */
export function mockSessionStorage(): { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void } | null {
  return null;
}
