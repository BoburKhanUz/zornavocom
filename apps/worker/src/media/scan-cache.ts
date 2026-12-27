import type { MalwareScanner, ScanOptions, ScanResult } from './clamav';

/** Kesh ombori (prod: Redis). Xato — kesh "yo'q" deb hisoblanadi (fail closed: fayl skanerlanadi). */
export interface CacheStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSec: number): Promise<void>;
}

/** Natija keshini qo'llab-quvvatlaydigan skaner: joriy imzo bazasi versiyasini ayta oladi. */
export interface VersionedScanner extends MalwareScanner {
  /** Hozir skan qilinsa ishlatiladigan `daily` baza versiyasi; noma'lum bo'lsa null (kesh ishlatilmaydi). */
  currentDbVersion(): Promise<number | null>;
}

export interface CacheLog {
  warn(obj: object, msg: string): void;
}

export type ScanSource = 'scan' | 'cache';

/** Toza natija 30 kun saqlanadi (amalda baza versiyasi undan ancha oldin o'zgaradi — kalit versiyaga bog'langan). */
export const SCAN_CACHE_TTL_SEC = 30 * 24 * 3600;
const SHA256_RE = /^[0-9a-f]{64}$/;

export const cleanKey = (sha256: string, dbVersion: number) =>
  `clamav:clean:${sha256}:${dbVersion}`;
export const infectedKey = (sha256: string) => `clamav:infected:${sha256}`;

/**
 * Kontent xeshi bo'yicha skan natijasi keshi (bir xil fayl — qayta yuklash, bir muqova bir nechta relizda):
 * - toza: `clamav:clean:<sha256>:<dbVersion>` — faqat AYNAN SHU imzo bazasi versiyasi bilan tekshirilgan bo'lsa
 *   ishlatiladi; baza yangilangach (yangi imzolar) fayl qayta skanerlanadi;
 * - zararli: `clamav:infected:<sha256>` — versiyadan qat'i nazar darhol rad etiladi (hech qachon "toza" sifatida
 *   keshlanmaydi).
 * Redis xatosi yoki versiya noma'lum — oddiy skan (xavfsizlik darajasi kesh bilan pasaymaydi).
 */
export class CachingScanner implements MalwareScanner {
  constructor(
    private readonly inner: VersionedScanner,
    private readonly store: CacheStore,
    private readonly log: CacheLog,
    private readonly onResult?: (result: ScanResult, source: ScanSource) => void,
    private readonly ttlSec = SCAN_CACHE_TTL_SEC,
  ) {}

  private async safeGet(key: string): Promise<string | null> {
    try {
      return await this.store.get(key);
    } catch (err) {
      this.log.warn({ err: (err as Error).message }, "skan keshi o'qilmadi — fayl skanerlanadi");
      return null;
    }
  }

  async scanFile(path: string, opts?: ScanOptions): Promise<ScanResult> {
    const sha = opts?.sha256?.toLowerCase();
    if (!sha || !SHA256_RE.test(sha)) return this.report(await this.inner.scanFile(path), 'scan');

    const infected = await this.safeGet(infectedKey(sha));
    if (infected) return this.report({ clean: false, signature: infected, cached: true }, 'cache');

    const before = await this.inner.currentDbVersion().catch(() => null);
    if (before !== null && (await this.safeGet(cleanKey(sha, before))) === '1') {
      return this.report({ clean: true, cached: true }, 'cache');
    }

    const result = await this.inner.scanFile(path, opts);
    if (result.skipped) return this.report(result, 'scan');
    try {
      if (!result.clean) {
        await this.store.set(
          infectedKey(sha),
          (result.signature ?? 'unknown').slice(0, 200),
          this.ttlSec,
        );
      } else {
        // Skandan oldingi versiya (agar skan paytida RELOAD bo'lsa ham — eski versiya bilan yozish xavfsiz tomonda).
        const version = before ?? (await this.inner.currentDbVersion().catch(() => null));
        if (version !== null) await this.store.set(cleanKey(sha, version), '1', this.ttlSec);
      }
    } catch (err) {
      this.log.warn({ err: (err as Error).message }, 'skan natijasi keshga yozilmadi');
    }
    return this.report(result, 'scan');
  }

  private report(result: ScanResult, source: ScanSource): ScanResult {
    this.onResult?.(result, source);
    return result;
  }
}
