import { Directory, File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { env } from '@/lib/env';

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

/**
 * Demo (mock) rejimdagi ichki server holati — ilova qayta ochilganda login saqlanishi uchun.
 * Faqat `EXPO_PUBLIC_USE_MOCKS=true` (preview) da; tokenlar soxta, shuning uchun oddiy faylda.
 * Mock server holatni sinxron o'qiydi, shuning uchun expo-file-system'ning sinxron API'si.
 */
export function mockSessionStorage(): {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
} | null {
  if (!env.useMocks) return null;
  const dir = () => new Directory(Paths.document, 'mock');
  const file = (key: string) => new File(dir(), `${key.replace(/[^a-z0-9._-]/gi, '_')}.json`);
  return {
    getItem: (key) => {
      try {
        const f = file(key);
        return f.exists ? f.textSync() : null;
      } catch {
        return null;
      }
    },
    setItem: (key, value) => {
      try {
        const d = dir();
        if (!d.exists) d.create({ intermediates: true, idempotent: true });
        const f = file(key);
        if (!f.exists) f.create();
        f.write(value);
      } catch {
        // Saqlab bo'lmadi — sessiya faqat xotirada qoladi.
      }
    },
    removeItem: (key) => {
      try {
        const f = file(key);
        if (f.exists) f.delete();
      } catch {
        // e'tiborsiz
      }
    },
  };
}
