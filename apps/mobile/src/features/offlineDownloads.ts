import type { AudioQuality, ClientDownloadLicense } from '@zornavo/shared';
import type { OfflineStore } from '@/lib/offline/store';

/**
 * Offline yuklab olish: server litsenziyasi (`/downloads` kontrakti) + mahalliy AES-GCM ombor.
 * - `download`: `POST /downloads` → qisqa muddatli havola → baytlar → shifrlab saqlash (muddat serverdan).
 * - `validate`: onlayn bo'lganda barcha yuklanganlarni `POST /downloads/validate` bilan tekshiradi; bekor qilingan
 *   (obuna tugagan, qurilma bloklangan) litsenziyalar fayli bilan o'chiriladi, faollari yangilanadi.
 * - `remove`: serverdagi litsenziyani bo'shatadi (qurilma limiti uchun) va faylni o'chiradi.
 */
export interface OfflineDownloadsDeps {
  api: {
    request(trackId: string, quality?: AudioQuality): Promise<ClientDownloadLicense>;
    validate(trackIds: string[]): Promise<ClientDownloadLicense[]>;
    remove(trackId: string): Promise<unknown>;
  };
  store: Pick<OfflineStore, 'save' | 'remove' | 'list' | 'renewLicense' | 'has'>;
  /** Havoladan baytlarni yuklash (native: fetch → arrayBuffer). */
  fetchBytes(url: string): Promise<Uint8Array>;
}

export class DownloadError extends Error {
  constructor(public readonly code: 'NO_URL' | 'NOT_ACTIVE' | 'FETCH_FAILED') {
    super(code);
    this.name = 'DownloadError';
  }
}

export function createOfflineDownloads(deps: OfflineDownloadsDeps) {
  return {
    async download(trackId: string, quality?: AudioQuality) {
      const lic = await deps.api.request(trackId, quality);
      if (lic.status !== 'active') throw new DownloadError('NOT_ACTIVE');
      if (!lic.url) throw new DownloadError('NO_URL');
      let bytes: Uint8Array;
      try {
        bytes = await deps.fetchBytes(lic.url);
      } catch {
        throw new DownloadError('FETCH_FAILED');
      }
      return deps.store.save(trackId, bytes, Date.parse(lic.licenseExpiresAt));
    },

    async validate(): Promise<{ renewed: string[]; removed: string[] }> {
      const ids = deps.store.list();
      if (!ids.length) return { renewed: [], removed: [] };
      const result = await deps.api.validate(ids);
      const byId = new Map(result.map((l) => [l.trackId, l]));
      const renewed: string[] = [];
      const removed: string[] = [];
      for (const id of ids) {
        const lic = byId.get(id);
        if (lic && lic.status === 'active') {
          await deps.store.renewLicense(id, Date.parse(lic.licenseExpiresAt));
          renewed.push(id);
        } else {
          // Server javobida yo'q yoki faol emas — fayl qurilmada qolmaydi.
          deps.store.remove(id);
          removed.push(id);
        }
      }
      return { renewed, removed };
    },

    async remove(trackId: string) {
      deps.store.remove(trackId);
      await deps.api.remove(trackId).catch(() => undefined);
    },
  };
}
