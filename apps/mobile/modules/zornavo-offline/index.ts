/**
 * `ZornavoOffline` native moduli uchun JS o'rami. Native modul faqat dev client / store build'da bor; Expo Go, web va
 * jest'da `nativeOffline === null` — chaqiruvchi JS fallback'ga o'tadi (`src/lib/offline/store.ts`: vaqtinchalik
 * shifrsiz nusxa ilova keshida, W21 cheklovlari bilan).
 */
import { requireOptionalNativeModule } from 'expo';
import { bytesToBase64 } from './src/base64';

interface NativeOfflineModule {
  readonly formatVersion: number;
  register(
    fileUri: string,
    trackId: string,
    keyBase64: string,
    expiresAtMs: number,
  ): Promise<string>;
  unregister(urlOrHandle: string): void;
  unregisterAll(): void;
  stop(): void;
  isRunning(): boolean;
}

export interface NativeOfflineDecryptor {
  /**
   * Shifrlangan `.zdl` (ZDL2) faylni ijro uchun ochadi: `http://127.0.0.1:<port>/<token>/<handle>.m4a` URL qaytaradi.
   * Kalit faqat xotirada uzatiladi; `expiresAtMs` dan keyin server 410 qaytaradi (litsenziya muddati native'da ham).
   */
  register(fileUri: string, trackId: string, key: Uint8Array, expiresAtMs: number): Promise<string>;
  unregister(url: string): void;
  unregisterAll(): void;
}

export function createNativeOfflineDecryptor(
  mod: NativeOfflineModule | null,
): NativeOfflineDecryptor | null {
  if (!mod || mod.formatVersion !== 2) return null;
  return {
    register: (fileUri, trackId, key, expiresAtMs) =>
      mod.register(fileUri, trackId, bytesToBase64(key), expiresAtMs),
    unregister: (url) => mod.unregister(url),
    unregisterAll: () => mod.unregisterAll(),
  };
}

export const nativeOffline: NativeOfflineDecryptor | null = createNativeOfflineDecryptor(
  requireOptionalNativeModule<NativeOfflineModule>('ZornavoOffline'),
);

export * from './src/zdl';
