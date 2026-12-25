import { create } from 'zustand';
import { api, client } from '@/api';
import { env } from '@/lib/env';
import { createOfflineDownloads, type DownloadProgress } from '@/features/offlineDownloads';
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
          const res = await fetch(`${base}/media/keys/${encodeURIComponent(keyId)}`, {
            headers: await client.authHeaders(),
            cache: 'no-store',
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return new Uint8Array(await res.arrayBuffer());
        },
      })
    : null;
  return instance;
}

/** Yuklash bosqichi → 0..1 (pleyerdagi progress halqasi uchun). */
export function downloadFraction(p: DownloadProgress): number {
  switch (p.phase) {
    case 'licensing':
      return 0.03;
    case 'playlist':
      return 0.06;
    case 'key':
      return 0.08;
    case 'segments':
      return 0.1 + 0.82 * (p.total ? Math.min(1, (p.done ?? 0) / p.total) : 0);
    case 'packaging':
      return 0.94;
    case 'saving':
      return 0.98;
    case 'done':
      return 1;
    default:
      return 0;
  }
}

interface DownloadsState {
  ids: string[];
  busy: string[];
  /** Yuklanayotgan treklar: trackId → 0..1. */
  progress: Record<string, number>;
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
  progress: {},
  refresh() {
    set({ ids: getOfflineStore()?.list() ?? [] });
  },
  async toggle(trackId) {
    const dl = getOfflineDownloads();
    if (!dl) throw new Error('OFFLINE_UNAVAILABLE');
    // Ikki marta bosish (menyu + pleyer tugmasi): bir trek uchun parallel ikkinchi yuklash/litsenziya boshlanmaydi.
    if (get().busy.includes(trackId)) throw new Error('OFFLINE_BUSY');
    set((s) => ({ busy: [...s.busy, trackId] }));
    try {
      if (get().ids.includes(trackId)) {
        await dl.remove(trackId);
        return 'removed';
      }
      await dl.download(trackId, undefined, (p) =>
        set((s) => ({ progress: { ...s.progress, [trackId]: downloadFraction(p) } })),
      );
      return 'downloaded';
    } finally {
      set((s) => {
        const progress = { ...s.progress };
        delete progress[trackId];
        return { busy: s.busy.filter((x) => x !== trackId), progress };
      });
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
