import { randomUUID } from 'expo-crypto';
import { secureStorage } from '@/lib/secure/secureStorage';

const KEY = 'zornavo.device.install-id.v1';

/**
 * Qurilma o'rnatish identifikatori (`X-Device-Id`): ilova o'rnatilganda bir marta yaratiladi, secure-store'da.
 * API uni qurilmalar ro'yxati, offline litsenziyalar va bloklangan qurilmalar uchun ishlatadi. Shaxsiy ma'lumot emas.
 */
let cached: Promise<string> | null = null;

export function getInstallId(): Promise<string> {
  cached ??= (async () => {
    const existing = await secureStorage.get(KEY);
    if (existing && /^[A-Za-z0-9._-]{8,128}$/.test(existing)) return existing;
    const id = randomUUID();
    await secureStorage.set(KEY, id);
    return id;
  })().catch((e: unknown) => {
    cached = null;
    throw e;
  });
  return cached;
}
