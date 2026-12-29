import type { Locale } from '@zornavo/shared';
import { api } from '@/lib/api';
import { createHttpApi } from '@/lib/api/http';
import type { ZornavoApi } from '@/lib/api/types';
import { readServerRuntimeConfig, serverApiBaseUrl } from '@/lib/runtime-config';

const clients = new Map<string, ZornavoApi>();

/** Server render uchun mehmon nomidan so'raydigan klient: so'rov tili, qisqa timeout, sessiya/refresh yo'q. */
export function serverApi(locale: Locale): ZornavoApi {
  if (readServerRuntimeConfig().useMocks) return api;
  const base = serverApiBaseUrl();
  const key = `${locale}|${base}`;
  let client = clients.get(key);
  if (!client) clients.set(key, (client = createHttpApi(base, { ssr: { locale } })));
  return client;
}
