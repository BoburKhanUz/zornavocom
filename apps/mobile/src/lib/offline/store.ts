import { decryptBytes, encryptBytes, type KeyProvider, type RandomBytes } from './crypto';

/**
 * Offline yuklab olishlar ombori (server litsenziyasi: features/offlineDownloads). Fayllar faqat shifrlangan holda
 * ilovaning shaxsiy papkasida saqlanadi va faqat ilova ichida ochiladi.
 *
 * Ijro uchun `openForPlayback` vaqtinchalik shifrsiz nusxani ilovaning SHAXSIY kesh papkasiga (`offline-tmp/`)
 * TASODIFIY nom bilan yozadi (fayl nomidan trek aniqlanmaydi). Bir vaqtda faqat ijro oynasidagi (joriy + keyingi)
 * treklar ochiq turadi: qolganlari `releaseAllExcept`/`releaseAll` bilan darhol o'chiriladi (trek almashganda,
 * to'xtatilganda, ilova fonga o'tganda — `features/offlinePlayback.ts`), ishga tushishda `purgeTemp` hammasini tozalaydi.
 * Qolgan xavf va native modul rejasi: apps/mobile/README.md → "Offline: vaqtinchalik shifrsiz nusxa".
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
  /** Tasodifiy 128-bit nom: trek ID'si fayl tizimida ko'rinmaydi va oldingi nusxa nomini taxmin qilib bo'lmaydi. */
  const randomTmpPath = () => `${TMP_DIR}/${[...deps.random(16)].map((b) => b.toString(16).padStart(2, '0')).join('')}.m4a`;
  /** Ochiq vaqtinchalik nusxalar: trackId → yo'l. */
  const open = new Map<string, string>();
  const dropTmp = (path: string) => {
    try {
      if (deps.fs.exists(path)) deps.fs.remove(path);
    } catch {
      // Fayl allaqachon o'chirilgan yoki band — ishga tushishdagi purgeTemp tozalaydi.
    }
  };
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
    /** Shifrsiz nusxani kesh papkasiga yozadi (shu trek allaqachon ochiq bo'lsa — o'sha fayl). URI qaytaradi. */
    async openForPlayback(trackId: string): Promise<string> {
      if (!this.isLicenseValid(trackId)) throw new Error('OFFLINE_LICENSE_EXPIRED');
      const existing = open.get(trackId);
      if (existing && deps.fs.exists(existing)) return deps.fs.uri(existing);
      const plain = await this.read(trackId);
      const path = randomTmpPath();
      await deps.fs.write(path, plain);
      plain.fill(0);
      open.set(trackId, path);
      return deps.fs.uri(path);
    },
    /** URI shu omborning ochiq vaqtinchalik nusxasimi (qaysi trek — trackId), aks holda null. */
    tempTrackOf(uri: string): string | null {
      for (const [id, path] of open) if (deps.fs.uri(path) === uri) return id;
      return null;
    },
    isOpen: (trackId: string) => open.has(trackId),
    release(trackId: string) {
      const path = open.get(trackId);
      if (path) dropTmp(path);
      open.delete(trackId);
    },
    /** Ijro oynasidan tashqaridagi barcha vaqtinchalik nusxalarni o'chiradi. */
    releaseAllExcept(keep: Iterable<string>) {
      const k = new Set(keep);
      for (const id of [...open.keys()]) if (!k.has(id)) this.release(id);
    },
    /** Barcha vaqtinchalik nusxalar (shu jumladan ro'yxatda bo'lmagan qoldiqlar) — to'xtatish, chiqish, fon. */
    releaseAll() {
      open.clear();
      this.purgeTemp();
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
      for (const n of deps.fs.list(TMP_DIR)) dropTmp(`${TMP_DIR}/${n}`);
      open.clear();
    },
  };
}

export type OfflineStore = ReturnType<typeof createOfflineStore>;
