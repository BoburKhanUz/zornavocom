import { create } from 'zustand';
import { api, client } from '@/api';
import { env } from '@/lib/env';
import { createOfflineDownloads } from '@/features/offlineDownloads';
import { logger } from '@/lib/logger';
import { getOfflineStore } from './index';

/**
 * Offline yuklab olishlar (ilova darajasidagi yagona nusxa). Web preview'da ombor yo'q — `null`.
 */
let instance: ReturnType<typeof createOfflineDownloads> | null | undefined;

export function getOfflineDownloads() {
  if (instance !== undefined) return instance;
  const store = getOfflineStore();
  instance = store
    ? createOfflineDownloads({
        api: api.downloads,
        store,
        fetchBytes: async (url) => {
          const res = await fetch(url);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return new Uint8Array(await res.arrayBuffer());
        },
        fetchText: async (url) => {
          const res = await fetch(url);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.text();
        },
        // Kalit faqat API'dan, bearer + X-Device-Id bilan; javob keshlanmaydi (`no-store`), faqat xotirada ishlatiladi.
        fetchKey: async (keyId) => {
          const base = env.apiUrl.replace(/\/$/, '');
          const res = await fetch(`${base}/media/keys/${encodeURIComponent(keyId)}`, { headers: await client.authHeaders(), cache: 'no-store' });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return new Uint8Array(await res.arrayBuffer());
        },
      })
    : null;
  return instance;
}

interface DownloadsState {
  ids: string[];
  busy: string[];
  refresh(): void;
  toggle(trackId: string): Promise<'downloaded' | 'removed'>;
  /** Ilova ochilganda (kirgan foydalanuvchi): manifestni o'qish + onlayn litsenziya tekshiruvi. */
  hydrateAndValidate(): Promise<void>;
  /** Onlayn qayta tekshiruv vaqti kelganmi (`offline_recheck_days` oralig'ining yarmi o'tgan). */
  validationDue(): boolean;
}

export const useDownloads = create<DownloadsState>()((set, get) => ({
  ids: [],
  busy: [],
  refresh() {
    set({ ids: getOfflineStore()?.list() ?? [] });
  },
  async toggle(trackId) {
    const dl = getOfflineDownloads();
    if (!dl) throw new Error('OFFLINE_UNAVAILABLE');
    set((s) => ({ busy: [...s.busy, trackId] }));
    try {
      if (get().ids.includes(trackId)) {
        await dl.remove(trackId);
        return 'removed';
      }
      await dl.download(trackId);
      return 'downloaded';
    } finally {
      set((s) => ({ busy: s.busy.filter((x) => x !== trackId) }));
      get().refresh();
    }
  },
  validationDue() {
    return getOfflineStore()?.validationDue() ?? false;
  },
  async hydrateAndValidate() {
    const store = getOfflineStore();
    const dl = getOfflineDownloads();
    if (!store || !dl) return;
    try {
      await store.hydrate();
      get().refresh();
      await dl.validate();
    } catch (e) {
      logger.warn('offline validate failed', e);
    } finally {
      get().refresh();
    }
  },
}));
