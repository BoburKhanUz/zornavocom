import { decryptBytes, encryptBytes, type KeyProvider, type RandomBytes } from './crypto';

/**
 * Offline yuklab olishlar ombori (server litsenziyasi: features/offlineDownloads). Fayllar faqat shifrlangan holda
 * ilovaning shaxsiy papkasida saqlanadi va faqat ilova ichida ochiladi.
 *
 * Ijro uchun `openForPlayback` vaqtinchalik shifrsiz nusxani ilova kesh papkasiga yozadi va
 * `release` bilan o'chiriladi. TODO(native): to'liq himoya uchun shifrni xotirada ochadigan
 * lokal proksi yoki native AVAssetResourceLoader/ExoPlayer DataSource moduli kerak.
 */
export interface OfflineFs {
  write(path: string, bytes: Uint8Array): Promise<void>;
  read(path: string): Promise<Uint8Array>;
  exists(path: string): boolean;
  remove(path: string): void;
  list(dir: string): string[];
  /** Fayl URI'si (ijro uchun). */
  uri(path: string): string;
}

export interface OfflineEntry {
  trackId: string;
  sizeBytes: number;
  downloadedAt: number;
  /** Litsenziya muddati: shundan keyin onlayn tekshiruv talab qilinadi (obuna holati). */
  licenseExpiresAt: number;
  /** Server litsenziyasi ID (`/downloads/:id`). */
  licenseId?: string;
}

export interface OfflineStoreDeps {
  fs: OfflineFs;
  keys: KeyProvider;
  random: RandomBytes;
  now?: () => number;
  /** Litsenziya amal qilish muddati (standart 30 kun). */
  licenseTtlMs?: number;
}

const DATA_DIR = 'offline';
const MANIFEST = 'offline/manifest.json';
const TMP_DIR = 'offline-tmp';
const SAFE_ID = /^[0-9a-f-]{36}$/;

export function createOfflineStore(deps: OfflineStoreDeps) {
  const now = deps.now ?? Date.now;
  const ttl = deps.licenseTtlMs ?? 30 * 24 * 3600_000;
  const manifest = new Map<string, OfflineEntry>();

  const dataPath = (id: string) => {
    if (!SAFE_ID.test(id)) throw new Error('INVALID_TRACK_ID');
    return `${DATA_DIR}/${id}.zdl`;
  };
  const tmpPath = (id: string) => `${TMP_DIR}/${id}.m4a`;
  /** Manifest (litsenziya muddatlari) diskda saqlanadi — ilova qayta ochilganda offline ijro ishlashi uchun. */
  const persist = async () => {
    await deps.fs.write(MANIFEST, new TextEncoder().encode(JSON.stringify([...manifest.values()])));
  };

  return {
    /** `license` — server litsenziyasi (`POST /downloads`): ID va muddat; berilmasa standart TTL. */
    async save(trackId: string, plaintext: Uint8Array, license?: { id: string; expiresAt: number }): Promise<OfflineEntry> {
      const key = await deps.keys.getKey();
      const blob = encryptBytes(key, plaintext, trackId, deps.random);
      await deps.fs.write(dataPath(trackId), blob);
      const entry: OfflineEntry = {
        trackId,
        sizeBytes: blob.length,
        downloadedAt: now(),
        licenseExpiresAt: license?.expiresAt ?? now() + ttl,
        ...(license ? { licenseId: license.id } : {}),
      };
      manifest.set(trackId, entry);
      await persist();
      return entry;
    },
    /** Diskdagi manifestni o'qiydi (fayli yo'q yozuvlar tashlab yuboriladi). */
    async hydrate() {
      if (!deps.fs.exists(MANIFEST)) return;
      try {
        const rows = JSON.parse(new TextDecoder().decode(await deps.fs.read(MANIFEST))) as OfflineEntry[];
        for (const r of rows) {
          if (r && typeof r.trackId === 'string' && SAFE_ID.test(r.trackId) && deps.fs.exists(dataPath(r.trackId))) manifest.set(r.trackId, r);
        }
      } catch {
        // Buzilgan manifest — litsenziyalar onlayn qayta tasdiqlanadi.
      }
    },
    has: (trackId: string) => deps.fs.exists(dataPath(trackId)),
    entry: (trackId: string) => manifest.get(trackId) ?? null,
    isLicenseValid(trackId: string): boolean {
      const e = manifest.get(trackId);
      return Boolean(e && e.licenseExpiresAt > now());
    },
    /** Litsenziya onlayn qayta tasdiqlanganda. */
    async renewLicense(trackId: string, licenseExpiresAt?: number) {
      const e = manifest.get(trackId);
      if (e) {
        manifest.set(trackId, { ...e, licenseExpiresAt: licenseExpiresAt ?? now() + ttl });
        await persist();
      }
    },
    async read(trackId: string): Promise<Uint8Array> {
      const key = await deps.keys.getKey();
      return decryptBytes(key, await deps.fs.read(dataPath(trackId)), trackId);
    },
    async openForPlayback(trackId: string): Promise<string> {
      if (!this.isLicenseValid(trackId)) throw new Error('OFFLINE_LICENSE_EXPIRED');
      const plain = await this.read(trackId);
      await deps.fs.write(tmpPath(trackId), plain);
      return deps.fs.uri(tmpPath(trackId));
    },
    release(trackId: string) {
      if (deps.fs.exists(tmpPath(trackId))) deps.fs.remove(tmpPath(trackId));
    },
    remove(trackId: string) {
      this.release(trackId);
      if (deps.fs.exists(dataPath(trackId))) deps.fs.remove(dataPath(trackId));
      manifest.delete(trackId);
      void persist();
    },
    list: () => deps.fs.list(DATA_DIR).filter((n) => n.endsWith('.zdl')).map((n) => n.replace(/\.zdl$/, '')),
    /** Ilova ishga tushganda: oldingi sessiyadan qolgan vaqtinchalik shifrsiz fayllarni tozalaydi. */
    purgeTemp() {
      for (const n of deps.fs.list(TMP_DIR)) deps.fs.remove(`${TMP_DIR}/${n}`);
    },
  };
}

export type OfflineStore = ReturnType<typeof createOfflineStore>;
