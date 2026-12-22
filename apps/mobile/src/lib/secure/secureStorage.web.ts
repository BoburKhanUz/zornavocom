/**
 * Web (faqat dizayn ko'rigi uchun): Keychain yo'q, shuning uchun qiymatlar faqat xotirada
 * saqlanadi va sahifa yangilanganda o'chadi. localStorage ga token yozilmaydi (XSS xavfi).
 */
const memory = new Map<string, string>();

export const secureStorage = {
  get: async (key: string) => memory.get(key) ?? null,
  set: async (key: string, value: string) => {
    memory.set(key, value);
  },
  remove: async (key: string) => {
    memory.delete(key);
  },
};
