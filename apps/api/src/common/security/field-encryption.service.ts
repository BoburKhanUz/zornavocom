import { Injectable } from '@nestjs/common';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { AppConfig } from '../../config/app-config.service';

const ALGO = 'aes-256-gcm';
const IV_BYTES = 12;
/** GCM autentifikatsiya tegi doim to'liq 16 bayt (qisqartirilgan teg — soxtalashtirish ehtimolini oshiradi). */
const TAG_BYTES = 16;

/**
 * Ilova darajasidagi maydon shifrlash (AES-256-GCM).
 * Format: `v<version>:<iv b64>:<tag b64>:<ciphertext b64>`.
 * Kalitlar versiyali: yangi yozuvlar faol kalit bilan, eskilari o'z versiyasi bilan ochiladi
 * (kalit almashtirish — yangi versiya qo'shib, `FIELD_ENCRYPTION_ACTIVE_VERSION` ni o'zgartirish, keyin qayta shifrlash).
 * `aad` (qo'shimcha autentifikatsiya ma'lumoti) — masalan yozuv ID'si: shifrlangan qiymatni boshqa yozuvga ko'chirib bo'lmaydi.
 */
@Injectable()
export class FieldEncryptionService {
  private readonly keys = new Map<number, Buffer>();
  private readonly activeVersion: number;

  constructor(config: AppConfig) {
    const { keys, active } = FieldEncryptionService.parseKeys(
      config.get('FIELD_ENCRYPTION_KEYS'),
      config.get('FIELD_ENCRYPTION_ACTIVE_VERSION'),
    );
    this.keys = keys;
    this.activeVersion = active;
  }

  static parseKeys(raw: string, active: number): { keys: Map<number, Buffer>; active: number } {
    const keys = new Map<number, Buffer>();
    for (const part of raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)) {
      const idx = part.indexOf(':');
      const version = Number(part.slice(0, idx));
      const key = Buffer.from(part.slice(idx + 1), 'base64');
      if (!Number.isInteger(version) || version <= 0 || key.length !== 32) {
        throw new Error(
          "FIELD_ENCRYPTION_KEYS noto'g'ri: har bir kalit `<versiya>:<base64 32 bayt>` bo'lishi kerak",
        );
      }
      keys.set(version, key);
    }
    if (!keys.has(active))
      throw new Error(`FIELD_ENCRYPTION_ACTIVE_VERSION=${active} uchun kalit topilmadi`);
    return { keys, active };
  }

  encrypt(plaintext: string, aad?: string): string {
    const key = this.keys.get(this.activeVersion)!;
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv(ALGO, key, iv, { authTagLength: TAG_BYTES });
    if (aad) cipher.setAAD(Buffer.from(aad));
    const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `v${this.activeVersion}:${iv.toString('base64')}:${tag.toString('base64')}:${ct.toString('base64')}`;
  }

  decrypt(payload: string, aad?: string): string {
    const [v, ivB64, tagB64, ctB64] = payload.split(':');
    const version = Number(v?.slice(1));
    const key = this.keys.get(version);
    if (!key || !ivB64 || !tagB64 || ctB64 === undefined)
      throw new Error("Shifrlangan qiymat formati noto'g'ri yoki kalit yo'q");
    const iv = Buffer.from(ivB64, 'base64');
    const tag = Buffer.from(tagB64, 'base64');
    if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES)
      throw new Error("Shifrlangan qiymat formati noto'g'ri (IV/teg uzunligi)");
    const decipher = createDecipheriv(ALGO, key, iv, { authTagLength: TAG_BYTES });
    if (aad) decipher.setAAD(Buffer.from(aad));
    decipher.setAuthTag(tag);
    return Buffer.concat([
      decipher.update(Buffer.from(ctB64, 'base64')),
      decipher.final(),
    ]).toString('utf8');
  }

  encryptJson(value: unknown, aad?: string): string {
    return this.encrypt(JSON.stringify(value), aad);
  }

  decryptJson<T>(payload: string, aad?: string): T {
    return JSON.parse(this.decrypt(payload, aad)) as T;
  }

  /** Eski kalit bilan shifrlangan bo'lsa true (qayta shifrlash kerak). */
  needsRotation(payload: string): boolean {
    return !payload.startsWith(`v${this.activeVersion}:`);
  }
}
