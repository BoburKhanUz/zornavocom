import type { NativeOfflineDecryptor } from '../../../modules/zornavo-offline';
import { decryptZdl2, encryptZdl2, isZdl2 } from '../../../modules/zornavo-offline/src/zdl';
import { decryptBytes, type KeyProvider, type RandomBytes } from './crypto';

/**
 * Offline yuklab olishlar ombori (server litsenziyasi: features/offlineDownloads). Fayllar faqat shifrlangan holda
 * ilovaning shaxsiy papkasida saqlanadi va faqat ilova ichida ochiladi.
 *
 * Fayl formati — ZDL2 (chunk'li AES-256-GCM, `modules/zornavo-offline/src/zdl.ts`); eski v1 (butun faylga bitta GCM)
 * fayllar o'qiladi va native ijroda birinchi ochilishda ZDL2 ga o'tkaziladi.
 *
 * Ijro (`openForPlayback`):
 *  - **native modul bor** (dev client / store build): `ZornavoOffline` loopback serveri faylni xotirada, so'ralgan bayt
 *    oralig'i bo'yicha ochadi — `http://127.0.0.1:<port>/<token>/<handle>.m4a`. Shifrsiz nusxa diskka umuman yozilmaydi;
 *    litsenziya muddati native serverda ham tekshiriladi.
 *  - **fallback** (Expo Go / native modul yo'q): vaqtinchalik shifrsiz nusxa ilovaning SHAXSIY kesh papkasiga
 *    (`offline-tmp/`) TASODIFIY nom bilan (W21). Bir vaqtda faqat ijro oynasidagi (joriy + keyingi) treklar ochiq:
 *    qolganlari `releaseAllExcept`/`releaseAll` bilan darhol o'chiriladi, ishga tushishda `purgeTemp` hammasini tozalaydi.
 *
 * Litsenziya: `licenseExpiresAt` (server) VA onlayn qayta tekshiruv oralig'i (`recheckMs`, `offline_recheck_days`
 * sozlamasi) — oxirgi muvaffaqiyatli onlayn tekshiruvdan shu muddat o'tsa ijro to'xtaydi (obuna bekor qilingan /
 * qurilma bloklangan bo'lsa server keyingi tekshiruvda `revoked` qaytaradi). Qurilma soati orqaga surilsa ham ochilmaydi.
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
  /** Oxirgi muvaffaqiyatli onlayn tekshiruv (yo'q bo'lsa — `downloadedAt`). */
  lastValidatedAt?: number;
  /** Fayl formati: 2 — ZDL2; yo'q — v1 (eski). */
  format?: 2;
}

export interface OfflineStoreDeps {
  fs: OfflineFs;
  keys: KeyProvider;
  random: RandomBytes;
  now?: () => number;
  /** Litsenziya amal qilish muddati (standart 30 kun). */
  licenseTtlMs?: number;
  /** Onlayn qayta tekshiruv oralig'i (ms) — `offline_recheck_days` sozlamasidan; standart 7 kun. */
  recheckMs?: () => number;
  /** Native shifr ochuvchi (loopback server). `null` — JS fallback (vaqtinchalik shifrsiz nusxa). */
  native?: NativeOfflineDecryptor | null;
  /** ZDL2 chunk hajmi (testlar uchun). */
  chunkSize?: number;
}

const DATA_DIR = 'offline';
const MANIFEST = 'offline/manifest.json';
const TMP_DIR = 'offline-tmp';
const SAFE_ID = /^[0-9a-f-]{36}$/;
const DAY = 24 * 3600_000;
/** Soat orqaga surilishiga chidamlilik (vaqt zonasi/NTP tuzatishlari). */
const CLOCK_SKEW_MS = 10 * 60_000;

export type OfflineLicenseState =
  'valid' | 'expired' | 'recheck_required' | 'clock_rollback' | 'missing';

interface OpenItem {
  uri: string;
  /** Fallback: vaqtinchalik fayl yo'li; native: yo'q. */
  tmpPath?: string;
}

export function createOfflineStore(deps: OfflineStoreDeps) {
  const now = deps.now ?? Date.now;
  const ttl = deps.licenseTtlMs ?? 30 * DAY;
  const recheckMs = () => {
    const v = deps.recheckMs?.() ?? 7 * DAY;
    return Number.isFinite(v) && v > 0 ? v : 7 * DAY;
  };
  const native = deps.native ?? null;
  const manifest = new Map<string, OfflineEntry>();
  /** Kuzatilgan eng katta vaqt (soat orqaga surilishini aniqlash uchun), manifest bilan saqlanadi. */
  let lastSeenAt = 0;

  const dataPath = (id: string) => {
    if (!SAFE_ID.test(id)) throw new Error('INVALID_TRACK_ID');
    return `${DATA_DIR}/${id}.zdl`;
  };
  /** Tasodifiy 128-bit nom: trek ID'si fayl tizimida ko'rinmaydi va oldingi nusxa nomini taxmin qilib bo'lmaydi. */
  const randomTmpPath = () =>
    `${TMP_DIR}/${[...deps.random(16)].map((b) => b.toString(16).padStart(2, '0')).join('')}.m4a`;
  /** Ochiq ijro manbalari: trackId → URI (native URL yoki vaqtinchalik fayl). */
  const open = new Map<string, OpenItem>();
  const dropTmp = (path: string) => {
    try {
      if (deps.fs.exists(path)) deps.fs.remove(path);
    } catch {
      // Fayl allaqachon o'chirilgan yoki band — ishga tushishdagi purgeTemp tozalaydi.
    }
  };
  const closeItem = (item: OpenItem) => {
    if (item.tmpPath) dropTmp(item.tmpPath);
    else {
      try {
        native?.unregister(item.uri);
      } catch {
        // Native tomonda allaqachon yopilgan.
      }
    }
  };
  /** Manifest (litsenziya muddatlari) diskda saqlanadi — ilova qayta ochilganda offline ijro ishlashi uchun. */
  const persist = async () => {
    const body = { v: 2, lastSeenAt, entries: [...manifest.values()] };
    await deps.fs.write(MANIFEST, new TextEncoder().encode(JSON.stringify(body)));
  };
  const encrypt = (key: Uint8Array, plain: Uint8Array, trackId: string) =>
    encryptZdl2(key, plain, trackId, deps.random(8), deps.chunkSize);

  /** Ijro mumkin bo'lgan oxirgi lahza: server muddati va onlayn qayta tekshiruv oralig'ining kichigi. */
  const effectiveExpiry = (e: OfflineEntry) =>
    Math.min(e.licenseExpiresAt, (e.lastValidatedAt ?? e.downloadedAt) + recheckMs());

  const licenseState = (trackId: string): OfflineLicenseState => {
    const e = manifest.get(trackId);
    if (!e) return 'missing';
    const t = now();
    if (t + CLOCK_SKEW_MS < lastSeenAt) return 'clock_rollback';
    if (t > lastSeenAt) lastSeenAt = t;
    if (e.licenseExpiresAt <= t) return 'expired';
    if (effectiveExpiry(e) <= t) return 'recheck_required';
    return 'valid';
  };

  async function readDecrypted(trackId: string): Promise<Uint8Array> {
    const key = await deps.keys.getKey();
    const blob = await deps.fs.read(dataPath(trackId));
    return isZdl2(blob) ? decryptZdl2(key, blob, trackId) : decryptBytes(key, blob, trackId);
  }

  return {
    /** `license` — server litsenziyasi (`POST /downloads`): ID va muddat; berilmasa standart TTL. */
    async save(
      trackId: string,
      plaintext: Uint8Array,
      license?: { id: string; expiresAt: number },
    ): Promise<OfflineEntry> {
      const key = await deps.keys.getKey();
      const blob = encrypt(key, plaintext, trackId);
      await deps.fs.write(dataPath(trackId), blob);
      const t = now();
      const entry: OfflineEntry = {
        trackId,
        sizeBytes: blob.length,
        downloadedAt: t,
        licenseExpiresAt: license?.expiresAt ?? t + ttl,
        lastValidatedAt: t,
        format: 2,
        ...(license ? { licenseId: license.id } : {}),
      };
      manifest.set(trackId, entry);
      lastSeenAt = Math.max(lastSeenAt, t);
      await persist();
      return entry;
    },
    /** Diskdagi manifestni o'qiydi (fayli yo'q yozuvlar tashlab yuboriladi). Eski (massiv) formatni ham o'qiydi. */
    async hydrate() {
      if (!deps.fs.exists(MANIFEST)) return;
      try {
        const parsed = JSON.parse(new TextDecoder().decode(await deps.fs.read(MANIFEST))) as
          OfflineEntry[] | { lastSeenAt?: number; entries?: OfflineEntry[] };
        const rows = Array.isArray(parsed) ? parsed : (parsed.entries ?? []);
        if (!Array.isArray(parsed) && typeof parsed.lastSeenAt === 'number')
          lastSeenAt = Math.max(lastSeenAt, parsed.lastSeenAt);
        for (const r of rows) {
          if (
            r &&
            typeof r.trackId === 'string' &&
            SAFE_ID.test(r.trackId) &&
            deps.fs.exists(dataPath(r.trackId))
          )
            manifest.set(r.trackId, r);
        }
      } catch {
        // Buzilgan manifest — litsenziyalar onlayn qayta tasdiqlanadi.
      }
    },
    has: (trackId: string) => deps.fs.exists(dataPath(trackId)),
    entry: (trackId: string) => manifest.get(trackId) ?? null,
    licenseState,
    isLicenseValid: (trackId: string): boolean => licenseState(trackId) === 'valid',
    /** Onlayn tekshiruv kerakmi: biror yozuvning oxirgi tekshiruvidan `recheckMs / 2` o'tgan (oldindan yangilash). */
    validationDue(): boolean {
      const t = now();
      for (const e of manifest.values())
        if ((e.lastValidatedAt ?? e.downloadedAt) + recheckMs() / 2 <= t) return true;
      return false;
    },
    /** Litsenziya onlayn qayta tasdiqlanganda (server javobi — ishonchli vaqt nuqtasi). */
    async renewLicense(trackId: string, licenseExpiresAt?: number) {
      const e = manifest.get(trackId);
      if (e) {
        const t = now();
        manifest.set(trackId, {
          ...e,
          licenseExpiresAt: licenseExpiresAt ?? t + ttl,
          lastValidatedAt: t,
        });
        lastSeenAt = t;
        await persist();
      }
    },
    read: readDecrypted,
    /**
     * Ijro manbasini ochadi (shu trek allaqachon ochiq bo'lsa — o'sha URI). Native: loopback URL (diskda shifrsiz
     * nusxa yo'q); fallback: vaqtinchalik fayl URI'si.
     */
    async openForPlayback(trackId: string): Promise<string> {
      const state = licenseState(trackId);
      if (state !== 'valid')
        throw new Error(
          state === 'recheck_required' || state === 'clock_rollback'
            ? 'OFFLINE_RECHECK_REQUIRED'
            : 'OFFLINE_LICENSE_EXPIRED',
        );
      const existing = open.get(trackId);
      if (existing && (!existing.tmpPath || deps.fs.exists(existing.tmpPath))) return existing.uri;
      const entry = manifest.get(trackId)!;
      if (native) {
        const key = await deps.keys.getKey();
        if (entry.format !== 2) {
          // Bir martalik migratsiya: v1 → ZDL2 (xotirada; shifrsiz nusxa diskka yozilmaydi).
          const plain = await readDecrypted(trackId);
          const blob = encrypt(key, plain, trackId);
          plain.fill(0);
          await deps.fs.write(dataPath(trackId), blob);
          manifest.set(trackId, { ...entry, format: 2, sizeBytes: blob.length });
          await persist();
        }
        const uri = await native.register(
          deps.fs.uri(dataPath(trackId)),
          trackId,
          key,
          effectiveExpiry(manifest.get(trackId)!),
        );
        open.set(trackId, { uri });
        return uri;
      }
      const plain = await readDecrypted(trackId);
      const path = randomTmpPath();
      await deps.fs.write(path, plain);
      plain.fill(0);
      const uri = deps.fs.uri(path);
      open.set(trackId, { uri, tmpPath: path });
      return uri;
    },
    /** Native ijro (diskka shifrsiz nusxa yozilmaydi) yoqilganmi. */
    usesNativeDecryption: () => native !== null,
    /** URI shu omborning ochiq ijro manbasimi (qaysi trek — trackId), aks holda null. */
    tempTrackOf(uri: string): string | null {
      for (const [id, item] of open) if (item.uri === uri) return id;
      return null;
    },
    isOpen: (trackId: string) => open.has(trackId),
    release(trackId: string) {
      const item = open.get(trackId);
      if (item) closeItem(item);
      open.delete(trackId);
    },
    /** Ijro oynasidan tashqaridagi barcha ochiq manbalarni yopadi. */
    releaseAllExcept(keep: Iterable<string>) {
      const k = new Set(keep);
      for (const id of [...open.keys()]) if (!k.has(id)) this.release(id);
    },
    /** Barcha ochiq manbalar (shu jumladan ro'yxatda bo'lmagan qoldiq fayllar) — to'xtatish, chiqish, fon. */
    releaseAll() {
      try {
        native?.unregisterAll();
      } catch {
        // Native modul hali ishga tushmagan.
      }
      open.clear();
      this.purgeTemp();
    },
    remove(trackId: string) {
      this.release(trackId);
      if (deps.fs.exists(dataPath(trackId))) deps.fs.remove(dataPath(trackId));
      manifest.delete(trackId);
      void persist();
    },
    list: () =>
      deps.fs
        .list(DATA_DIR)
        .filter((n) => n.endsWith('.zdl'))
        .map((n) => n.replace(/\.zdl$/, '')),
    /** Ilova ishga tushganda: oldingi sessiyadan qolgan vaqtinchalik shifrsiz fayllarni tozalaydi. */
    purgeTemp() {
      for (const n of deps.fs.list(TMP_DIR)) dropTmp(`${TMP_DIR}/${n}`);
      for (const [id, item] of [...open]) if (item.tmpPath) open.delete(id);
    },
  };
}

export type OfflineStore = ReturnType<typeof createOfflineStore>;
