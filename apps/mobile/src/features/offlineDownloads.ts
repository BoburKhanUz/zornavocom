import type { AudioQuality, ClientDownloadLicense, ClientDownloadValidateResult } from '@zornavo/shared';
import type { OfflineStore } from '@/lib/offline/store';

/**
 * Offline yuklab olish: server litsenziyasi (`/downloads` kontrakti) + mahalliy AES-GCM ombor.
 * - `download`: `POST /downloads` → qisqa muddatli havola → baytlar → shifrlab saqlash (litsenziya ID va muddati bilan).
 * - `validate`: onlayn bo'lganda `POST /downloads/validate {ids}` → `valid` yangilanadi, `revoked` (obuna tugagan,
 *   qurilma bloklangan, trek olib tashlangan) fayli bilan o'chiriladi. Litsenziyasi yo'q eski yozuvlar ham o'chiriladi.
 * - `remove`: faylni o'chiradi va serverdagi litsenziyani bo'shatadi (qurilma limiti uchun).
 *
 * Eslatma: HLS (`.m3u8`) havolasi qaytsa, segmentlarni qadoqlash native modul talab qiladi — hozircha faqat
 * progressiv fayl havolasi qo'llab-quvvatlanadi (`UNSUPPORTED_FORMAT`).
 */
export interface OfflineDownloadsDeps {
  api: {
    request(trackId: string, quality?: AudioQuality): Promise<ClientDownloadLicense>;
    validate(licenseIds: string[]): Promise<ClientDownloadValidateResult>;
    remove(licenseId: string): Promise<unknown>;
  };
  store: Pick<OfflineStore, 'save' | 'remove' | 'list' | 'renewLicense' | 'has' | 'entry'>;
  /** Havoladan baytlarni yuklash (native: fetch → arrayBuffer). */
  fetchBytes(url: string): Promise<Uint8Array>;
}

export class DownloadError extends Error {
  constructor(public readonly code: 'NO_URL' | 'NOT_ACTIVE' | 'FETCH_FAILED' | 'UNSUPPORTED_FORMAT') {
    super(code);
    this.name = 'DownloadError';
  }
}

const isHls = (url: string) => /\.m3u8(\?|$)/i.test(url);

export function createOfflineDownloads(deps: OfflineDownloadsDeps) {
  return {
    async download(trackId: string, quality?: AudioQuality) {
      const lic = await deps.api.request(trackId, quality);
      if (lic.status !== 'active' && lic.status !== 'pending') throw new DownloadError('NOT_ACTIVE');
      if (!lic.url) throw new DownloadError('NO_URL');
      if (isHls(lic.url)) {
        await deps.api.remove(lic.id).catch(() => undefined);
        throw new DownloadError('UNSUPPORTED_FORMAT');
      }
      let bytes: Uint8Array;
      try {
        bytes = await deps.fetchBytes(lic.url);
      } catch {
        throw new DownloadError('FETCH_FAILED');
      }
      return deps.store.save(trackId, bytes, { id: lic.id, expiresAt: Date.parse(lic.licenseExpiresAt) });
    },

    async validate(): Promise<{ renewed: string[]; removed: string[] }> {
      const entries = deps.store
        .list()
        .map((trackId) => ({ trackId, licenseId: deps.store.entry(trackId)?.licenseId }));
      const renewed: string[] = [];
      const removed: string[] = [];
      const withLicense = entries.filter((e): e is { trackId: string; licenseId: string } => Boolean(e.licenseId));
      for (const e of entries) {
        if (!e.licenseId) {
          deps.store.remove(e.trackId);
          removed.push(e.trackId);
        }
      }
      if (!withLicense.length) return { renewed, removed };
      const result = await deps.api.validate(withLicense.map((e) => e.licenseId));
      const valid = new Map(result.valid.map((v) => [v.id, v.licenseExpiresAt]));
      for (const e of withLicense) {
        const until = valid.get(e.licenseId);
        if (until) {
          await deps.store.renewLicense(e.trackId, Date.parse(until));
          renewed.push(e.trackId);
        } else {
          // `revoked` ro'yxatida yoki javobda umuman yo'q — fayl qurilmada qolmaydi.
          deps.store.remove(e.trackId);
          removed.push(e.trackId);
        }
      }
      return { renewed, removed };
    },

    async remove(trackId: string) {
      const licenseId = deps.store.entry(trackId)?.licenseId;
      deps.store.remove(trackId);
      if (licenseId) await deps.api.remove(licenseId).catch(() => undefined);
    },
  };
}
