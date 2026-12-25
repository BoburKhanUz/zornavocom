import { gcm } from '@noble/ciphers/aes.js';
import { base64ToBytes, bytesToBase64, utf8 } from '../bytes';

/**
 * Offline fayllarni shifrlash: AES-256-GCM, har bir o'rnatish uchun alohida 256-bit kalit.
 * Kalit faqat secure-store (Keychain/Keystore) da, ilova o'chirilsa kalit ham yo'qoladi va
 * fayllarni ochib bo'lmaydi. Har bir fayl trek ID'siga bog'langan (AAD) — fayllarni almashtirib
 * bo'lmaydi.
 *
 * Fayl formati: [versiya:1][nonce:12][shifrlangan ma'lumot + GCM teg:16]
 */
export const FORMAT_VERSION = 1;
const NONCE_LEN = 12;
export const OFFLINE_KEY_NAME = 'zornavo.offline.key.v1';

export type RandomBytes = (n: number) => Uint8Array;

export interface KeyValueSecureStorage {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

export interface KeyProvider {
  getKey(): Promise<Uint8Array>;
}

export function createInstallKeyProvider(
  storage: KeyValueSecureStorage,
  random: RandomBytes,
): KeyProvider {
  let cached: Promise<Uint8Array> | null = null;
  return {
    getKey() {
      cached ??= (async () => {
        const existing = await storage.get(OFFLINE_KEY_NAME);
        if (existing) {
          const key = base64ToBytes(existing);
          if (key.length === 32) return key;
        }
        const key = random(32);
        await storage.set(OFFLINE_KEY_NAME, bytesToBase64(key));
        return key;
      })().catch((e) => {
        cached = null;
        throw e;
      });
      return cached;
    },
  };
}

export function encryptBytes(
  key: Uint8Array,
  plaintext: Uint8Array,
  aad: string,
  random: RandomBytes,
): Uint8Array {
  const nonce = random(NONCE_LEN);
  const sealed = gcm(key, nonce, utf8(aad)).encrypt(plaintext);
  const out = new Uint8Array(1 + NONCE_LEN + sealed.length);
  out[0] = FORMAT_VERSION;
  out.set(nonce, 1);
  out.set(sealed, 1 + NONCE_LEN);
  return out;
}

export function decryptBytes(key: Uint8Array, blob: Uint8Array, aad: string): Uint8Array {
  if (blob.length < 1 + NONCE_LEN + 16 || blob[0] !== FORMAT_VERSION) {
    throw new Error('OFFLINE_FILE_CORRUPT');
  }
  const nonce = blob.subarray(1, 1 + NONCE_LEN);
  // GCM teg mos kelmasa (fayl o'zgartirilgan yoki boshqa qurilmadan) xato tashlaydi.
  return gcm(key, nonce, utf8(aad)).decrypt(blob.subarray(1 + NONCE_LEN));
}
