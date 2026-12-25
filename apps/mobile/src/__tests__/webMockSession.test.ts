import { userMeSchema } from '@zornavo/shared';
import { loginResponseSchema } from '@/api';
import { createApiClient, type StoredTokens } from '@/api/client';
import { MOCK_OTP_CODE } from '@/api/mock/data';
import { createMockServer } from '@/api/mock/server';
import {
  createWebSecureStorage,
  MOCK_STORAGE_PREFIX,
  type KeyValueWebStorage,
} from '@/lib/secure/secureStorage.web';

/** W21: web'da mock login sahifa yangilanganda (yangi JS konteksti) saqlanishi. */
function fakeSessionStorage(): KeyValueWebStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

/** "Sahifa": yangi mock server + yangi klient, faqat sessionStorage umumiy. */
function boot(storage: KeyValueWebStorage) {
  const server = createMockServer({
    persistence: {
      load: () => storage.getItem('zornavo.mock.server'),
      save: (v) => storage.setItem('zornavo.mock.server', v),
    },
  });
  const secure = createWebSecureStorage(storage);
  let cache: StoredTokens | null | undefined;
  const tokenStore = {
    get: async () =>
      cache !== undefined
        ? cache
        : (cache = JSON.parse((await secure.get('tokens')) ?? 'null') as StoredTokens | null),
    set: async (t: StoredTokens | null) => {
      cache = t;
      if (t) await secure.set('tokens', JSON.stringify(t));
      else await secure.remove('tokens');
    },
  };
  return createApiClient({ transport: server.transport, tokenStore: tokenStore as never });
}

describe('web mock sessiyasi', () => {
  it('sahifa yangilangandan keyin ham mock login saqlanadi', async () => {
    const storage = fakeSessionStorage();
    const page1 = boot(storage);
    await page1.post('/auth/phone/request', { phone: '+998901234567' }, { auth: 'none' });
    const res = await page1.post(
      '/auth/phone/verify',
      { phone: '+998901234567', code: MOCK_OTP_CODE },
      { auth: 'none', schema: loginResponseSchema },
    );
    await page1.setTokens(res as never);
    const me1 = await page1.get('/me', { auth: 'required', schema: userMeSchema });

    const page2 = boot(storage);
    const me2 = await page2.get('/me', { auth: 'required', schema: userMeSchema });
    expect(me2.id).toBe(me1.id);
    expect(me2.phone).toBe(me1.phone);
  });

  it("haqiqiy rejimda (persistent yo'q) faqat xotirada — hech narsa saqlanmaydi", async () => {
    const storage = fakeSessionStorage();
    const mem = createWebSecureStorage(null);
    await mem.set('tokens', 'x');
    expect(await mem.get('tokens')).toBe('x');
    expect(storage.data.size).toBe(0);
    const persisted = createWebSecureStorage(storage);
    await persisted.set('tokens', 'y');
    expect(storage.data.get(`${MOCK_STORAGE_PREFIX}tokens`)).toBe('y');
    await persisted.remove('tokens');
    expect(storage.data.size).toBe(0);
  });
});
