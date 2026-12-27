import { env } from '@/lib/env';

/**
 * Web (faqat dizayn ko'rigi uchun): Keychain yo'q. Haqiqiy API rejimida qiymatlar faqat xotirada saqlanadi va sahifa
 * yangilanganda o'chadi — localStorage/sessionStorage ga haqiqiy token yozilmaydi (XSS xavfi).
 * Mock rejimida (`EXPO_PUBLIC_USE_MOCKS`, faqat preview/dev — production build'da mock rad etiladi) tokenlar soxta,
 * shuning uchun localStorage'da saqlanadi: sahifa yangilanganda, yangi tabda yoki yangi brauzer kontekstida (demo
 * yozuvi, Playwright `storageState`) mock login yo'qolmasin. Mock server sessiyasi ham shu yerda (`api/index.ts`).
 */
export interface KeyValueWebStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const MOCK_STORAGE_PREFIX = 'zornavo.mock.';

export function createWebSecureStorage(persistent: KeyValueWebStorage | null) {
  const memory = new Map<string, string>();
  return {
    get: async (key: string) =>
      (persistent ? persistent.getItem(MOCK_STORAGE_PREFIX + key) : memory.get(key)) ?? null,
    set: async (key: string, value: string) => {
      if (persistent) persistent.setItem(MOCK_STORAGE_PREFIX + key, value);
      else memory.set(key, value);
    },
    remove: async (key: string) => {
      if (persistent) persistent.removeItem(MOCK_STORAGE_PREFIX + key);
      else memory.delete(key);
    },
  };
}

/** Faqat mock rejimida va brauzerda localStorage mavjud bo'lsa (haqiqiy API rejimida — doim null, faqat xotira). */
export function mockSessionStorage(useMocks: boolean = env.useMocks): KeyValueWebStorage | null {
  if (!useMocks) return null;
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

export const secureStorage = createWebSecureStorage(mockSessionStorage());
