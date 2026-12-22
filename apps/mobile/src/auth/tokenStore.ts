import { z } from 'zod';
import type { StoredTokens, TokenStore } from '@/api/client';
import { secureStorage } from '@/lib/secure/secureStorage';

const KEY = 'zornavo.auth.tokens.v1';

const storedSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  expiresIn: z.number(),
  expiresAt: z.number(),
});

/** Tokenlar faqat expo-secure-store da; xotirada kesh (har so'rovda Keychain'ga murojaat qilmaslik uchun). */
export function createSecureTokenStore(): TokenStore {
  let cache: StoredTokens | null | undefined;
  return {
    async get() {
      if (cache !== undefined) return cache;
      const raw = await secureStorage.get(KEY);
      if (!raw) return (cache = null);
      try {
        const parsed = storedSchema.safeParse(JSON.parse(raw));
        cache = parsed.success ? parsed.data : null;
      } catch {
        cache = null;
      }
      if (!cache) await secureStorage.remove(KEY);
      return cache;
    },
    async set(tokens) {
      cache = tokens;
      await secureStorage.set(KEY, JSON.stringify(tokens));
    },
    async clear() {
      cache = null;
      await secureStorage.remove(KEY);
    },
  };
}

/** Testlar uchun xotiradagi do'kon. */
export function createMemoryTokenStore(initial: StoredTokens | null = null): TokenStore {
  let value = initial;
  return {
    get: async () => value,
    set: async (t) => {
      value = t;
    },
    clear: async () => {
      value = null;
    },
  };
}
