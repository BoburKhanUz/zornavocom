import { createHmac } from 'node:crypto';

/**
 * Forensik suv belgisi (xaridorga xos) — **seam** (V1.1). docs/PRESALE.md "Kontent himoyasi".
 *
 * Reja (A/B segment usuli): worker har bir presale treki uchun ikkita segment to'plamini tayyorlaydi — A va B
 * (B'da eshitilmaydigan belgi: masalan, tor polosali faza/echo modulyatsiyasi). Har bir xaridorga shaxsiy playlist
 * beriladi: i-segment A yoki B — `abPattern(userId)` bitlari bo'yicha. Sizib chiqqan yozuvdagi A/B ketma-ketligi
 * foydalanuvchini aniqlaydi (≥ 32 segment ≈ 3 daqiqa — bir necha million foydalanuvchini ajratadi; xatoga chidamli
 * bo'lishi uchun takrorlash/kod qo'shiladi).
 *
 * V1'da `NoopWatermarker` ishlatiladi (bitta to'plam, shaxsiy playlist yo'q) — interfeys va pattern funksiyasi
 * shu yerda, pleyer grant'i (`PlaybackService.stream`) shaxsiy playlist manziliga o'tishi uchun bitta joy qoladi.
 */
export interface ForensicWatermarker {
  readonly enabled: boolean;
  /** Foydalanuvchi uchun playlist manzili (watermark yoqilgan bo'lsa — shaxsiy A/B playlist). */
  playlistKeyFor(userId: string, baseStorageKey: string): string;
}

export class NoopWatermarker implements ForensicWatermarker {
  readonly enabled = false;
  playlistKeyFor(_userId: string, baseStorageKey: string): string {
    return baseStorageKey;
  }
}

/**
 * Foydalanuvchiga xos A/B ketma-ketligi: HMAC(secret, userId) bitlari, `segments` uzunlikda (0 → A, 1 → B).
 * Deterministik (bir foydalanuvchi — doim bir xil), sirsiz taxmin qilib bo'lmaydi.
 */
export function abPattern(secret: string, userId: string, segments: number): ('A' | 'B')[] {
  const out: ('A' | 'B')[] = [];
  let counter = 0;
  while (out.length < segments) {
    const block = createHmac('sha256', secret).update(`${userId}:${counter++}`).digest();
    for (const byte of block) {
      for (let b = 7; b >= 0 && out.length < segments; b--) out.push((byte >> b) & 1 ? 'B' : 'A');
    }
  }
  return out;
}

/** Sizib chiqqan yozuvdan olingan ketma-ketlikni nomzodlar bilan solishtirish (Hamming masofasi eng kichik). */
export function matchPattern(
  secret: string,
  observed: ('A' | 'B' | null)[],
  candidates: string[],
): { userId: string; mismatches: number } | null {
  let best: { userId: string; mismatches: number } | null = null;
  for (const userId of candidates) {
    const p = abPattern(secret, userId, observed.length);
    let mismatches = 0;
    observed.forEach((v, i) => {
      if (v && v !== p[i]) mismatches++;
    });
    if (!best || mismatches < best.mismatches) best = { userId, mismatches };
  }
  return best;
}
