import { gcm } from '@noble/ciphers/aes.js';

/**
 * ZDL2 — offline fayllar uchun chunk'li AES-256-GCM formati (JS etalon implementatsiyasi).
 *
 * Nega chunk'li GCM (AES-CTR emas): ijro paytida pleyer ixtiyoriy bayt oralig'ini so'raydi (seek, `moov`), shuning uchun
 * faylni boshidan oxirigacha ochish shart bo'lmasligi kerak. Har bir chunk alohida GCM bilan muhrlangan — tasodifiy
 * kirish (random access) va har bir chunk uchun autentifikatsiya (o'zgartirilgan/almashtirilgan chunk rad etiladi).
 * CTR tasodifiy kirish beradi, lekin butunlikni tekshirmaydi.
 *
 * Fayl tuzilishi (barcha sonlar big-endian):
 *   sarlavha (32 bayt):
 *     [0..4)   magic "ZDL2" (0x5A 0x44 0x4C 0x32)
 *     [4]      versiya = 2
 *     [5..8)   zaxira (0)
 *     [8..12)  chunkSize (u32, ochiq matn baytlari; 16 .. 4 MiB)
 *     [12..20) plainLength (u64)
 *     [20..28) noncePrefix (8 tasodifiy bayt)
 *     [28..32) zaxira (0)
 *   chunk i (i = 0 .. chunkCount-1), offset = 32 + i * (chunkSize + 16):
 *     ciphertext(min(chunkSize, plainLength - i*chunkSize)) || tag(16)
 *     nonce_i = noncePrefix || u32(i)
 *     AAD_i   = utf8(trackId) || 0x00 || header[0..32] || u32(i)
 *   Fayl uzunligi aniq 32 + plainLength + 16 * chunkCount bo'lishi shart (qisqartirish aniqlanadi).
 *
 * Native implementatsiyalar (Kotlin: `android/.../ZdlCipher.kt`, Swift: `ios/ZdlCipher.swift`) aynan shu formatni
 * o'qiydi va `test-vectors/zdl2-vectors.json` dagi bir xil test vektorlaridan o'tadi.
 */

export const ZDL2_MAGIC = [0x5a, 0x44, 0x4c, 0x32] as const;
export const ZDL2_VERSION = 2;
export const ZDL2_HEADER_LEN = 32;
export const ZDL2_TAG_LEN = 16;
export const ZDL2_DEFAULT_CHUNK = 64 * 1024;
export const ZDL2_MIN_CHUNK = 16;
export const ZDL2_MAX_CHUNK = 4 * 1024 * 1024;

export class ZdlError extends Error {
  constructor(public readonly code: 'ZDL_FORMAT' | 'ZDL_AUTH' | 'ZDL_RANGE') {
    super(code);
    this.name = 'ZdlError';
  }
}

export interface ZdlHeader {
  chunkSize: number;
  plainLength: number;
  noncePrefix: Uint8Array;
  raw: Uint8Array;
}

const u32be = (n: number) =>
  new Uint8Array([(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]);
const readU32 = (b: Uint8Array, o: number) =>
  ((b[o]! << 24) >>> 0) + (b[o + 1]! << 16) + (b[o + 2]! << 8) + b[o + 3]!;

export const chunkCount = (plainLength: number, chunkSize: number) =>
  Math.ceil(plainLength / chunkSize);
export const encryptedLength = (plainLength: number, chunkSize: number) =>
  ZDL2_HEADER_LEN + plainLength + ZDL2_TAG_LEN * chunkCount(plainLength, chunkSize);

export function isZdl2(blob: Uint8Array): boolean {
  return blob.length >= 4 && ZDL2_MAGIC.every((b, i) => blob[i] === b);
}

export function buildHeader(
  chunkSize: number,
  plainLength: number,
  noncePrefix: Uint8Array,
): Uint8Array {
  if (!Number.isInteger(chunkSize) || chunkSize < ZDL2_MIN_CHUNK || chunkSize > ZDL2_MAX_CHUNK)
    throw new ZdlError('ZDL_FORMAT');
  if (!Number.isSafeInteger(plainLength) || plainLength < 0) throw new ZdlError('ZDL_FORMAT');
  if (noncePrefix.length !== 8) throw new ZdlError('ZDL_FORMAT');
  const h = new Uint8Array(ZDL2_HEADER_LEN);
  h.set(ZDL2_MAGIC, 0);
  h[4] = ZDL2_VERSION;
  h.set(u32be(chunkSize), 8);
  h.set(u32be(Math.floor(plainLength / 2 ** 32)), 12);
  h.set(u32be(plainLength >>> 0), 16);
  h.set(noncePrefix, 20);
  return h;
}

export function parseHeader(blob: Uint8Array): ZdlHeader {
  if (blob.length < ZDL2_HEADER_LEN || !isZdl2(blob) || blob[4] !== ZDL2_VERSION)
    throw new ZdlError('ZDL_FORMAT');
  const raw = blob.slice(0, ZDL2_HEADER_LEN);
  if (raw[5] || raw[6] || raw[7] || raw[28] || raw[29] || raw[30] || raw[31])
    throw new ZdlError('ZDL_FORMAT');
  const chunkSize = readU32(raw, 8);
  const hi = readU32(raw, 12);
  const lo = readU32(raw, 16);
  const plainLength = hi * 2 ** 32 + lo;
  if (
    chunkSize < ZDL2_MIN_CHUNK ||
    chunkSize > ZDL2_MAX_CHUNK ||
    !Number.isSafeInteger(plainLength)
  )
    throw new ZdlError('ZDL_FORMAT');
  return { chunkSize, plainLength, noncePrefix: raw.slice(20, 28), raw };
}

export function chunkNonce(noncePrefix: Uint8Array, index: number): Uint8Array {
  const n = new Uint8Array(12);
  n.set(noncePrefix, 0);
  n.set(u32be(index), 8);
  return n;
}

export function chunkAad(trackId: string, header: Uint8Array, index: number): Uint8Array {
  const id = new TextEncoder().encode(trackId);
  const out = new Uint8Array(id.length + 1 + ZDL2_HEADER_LEN + 4);
  out.set(id, 0);
  out[id.length] = 0;
  out.set(header, id.length + 1);
  out.set(u32be(index), id.length + 1 + ZDL2_HEADER_LEN);
  return out;
}

/** Ochiq matnni ZDL2 ga shifrlaydi. `noncePrefix` — 8 tasodifiy bayt (har fayl uchun yangi). */
export function encryptZdl2(
  key: Uint8Array,
  plaintext: Uint8Array,
  trackId: string,
  noncePrefix: Uint8Array,
  chunkSize = ZDL2_DEFAULT_CHUNK,
): Uint8Array {
  if (key.length !== 32) throw new ZdlError('ZDL_FORMAT');
  const header = buildHeader(chunkSize, plaintext.length, noncePrefix);
  const n = chunkCount(plaintext.length, chunkSize);
  const out = new Uint8Array(encryptedLength(plaintext.length, chunkSize));
  out.set(header, 0);
  for (let i = 0; i < n; i++) {
    const part = plaintext.subarray(i * chunkSize, Math.min(plaintext.length, (i + 1) * chunkSize));
    const sealed = gcm(key, chunkNonce(noncePrefix, i), chunkAad(trackId, header, i)).encrypt(part);
    out.set(sealed, ZDL2_HEADER_LEN + i * (chunkSize + ZDL2_TAG_LEN));
  }
  return out;
}

/** Bitta chunk'ni ochadi (`blob` — butun fayl). */
export function decryptChunk(
  key: Uint8Array,
  blob: Uint8Array,
  trackId: string,
  header: ZdlHeader,
  index: number,
): Uint8Array {
  const n = chunkCount(header.plainLength, header.chunkSize);
  if (index < 0 || index >= n) throw new ZdlError('ZDL_RANGE');
  const plainLen = Math.min(header.chunkSize, header.plainLength - index * header.chunkSize);
  const off = ZDL2_HEADER_LEN + index * (header.chunkSize + ZDL2_TAG_LEN);
  const sealed = blob.subarray(off, off + plainLen + ZDL2_TAG_LEN);
  if (sealed.length !== plainLen + ZDL2_TAG_LEN) throw new ZdlError('ZDL_FORMAT');
  try {
    return gcm(
      key,
      chunkNonce(header.noncePrefix, index),
      chunkAad(trackId, header.raw, index),
    ).decrypt(sealed);
  } catch {
    throw new ZdlError('ZDL_AUTH');
  }
}

function checkLength(blob: Uint8Array, h: ZdlHeader) {
  if (blob.length !== encryptedLength(h.plainLength, h.chunkSize)) throw new ZdlError('ZDL_FORMAT');
}

/** Butun faylni ochadi (JS fallback: Expo Go / native modul yo'q). */
export function decryptZdl2(key: Uint8Array, blob: Uint8Array, trackId: string): Uint8Array {
  const h = parseHeader(blob);
  checkLength(blob, h);
  const out = new Uint8Array(h.plainLength);
  const n = chunkCount(h.plainLength, h.chunkSize);
  for (let i = 0; i < n; i++) out.set(decryptChunk(key, blob, trackId, h, i), i * h.chunkSize);
  return out;
}

/**
 * Ochiq matndagi [start, endInclusive] oralig'i — faqat kerakli chunk'lar ochiladi (native loopback server xuddi
 * shunday ishlaydi; bu funksiya test vektorlari va JS testlari uchun etalon).
 */
export function decryptRange(
  key: Uint8Array,
  blob: Uint8Array,
  trackId: string,
  start: number,
  endInclusive: number,
): Uint8Array {
  const h = parseHeader(blob);
  checkLength(blob, h);
  if (start < 0 || endInclusive < start || endInclusive >= h.plainLength)
    throw new ZdlError('ZDL_RANGE');
  const first = Math.floor(start / h.chunkSize);
  const last = Math.floor(endInclusive / h.chunkSize);
  const out = new Uint8Array(endInclusive - start + 1);
  let o = 0;
  for (let i = first; i <= last; i++) {
    const plain = decryptChunk(key, blob, trackId, h, i);
    const cs = i * h.chunkSize;
    const from = Math.max(start, cs) - cs;
    const to = Math.min(endInclusive + 1, cs + plain.length) - cs;
    out.set(plain.subarray(from, to), o);
    o += to - from;
  }
  return out;
}

// ---------------------------------------------------------------------------
// HTTP Range (RFC 9110 §14) — native serverlar bilan bir xil qoidalar (test vektorlarida ham bor)
// ---------------------------------------------------------------------------

export type RangeResult =
  { kind: 'full' } | { kind: 'partial'; start: number; end: number } | { kind: 'unsatisfiable' };

/**
 * `Range` sarlavhasi → oraliq. Faqat bitta `bytes=` oraliq qo'llab-quvvatlanadi (pleyerlar shuni yuboradi);
 * bir nechta oraliq yoki noto'g'ri sintaksis — butun fayl (RFC: tushunilmagan Range e'tiborsiz qoldiriladi).
 */
export function parseRange(header: string | null | undefined, total: number): RangeResult {
  if (!header) return { kind: 'full' };
  const m = /^\s*bytes\s*=\s*(\d*)\s*-\s*(\d*)\s*$/i.exec(header);
  if (!m) return { kind: 'full' };
  const [, a, b] = m;
  if (!a && !b) return { kind: 'full' };
  if (!a) {
    const suffix = Number(b);
    if (!Number.isSafeInteger(suffix) || suffix === 0 || total === 0)
      return { kind: 'unsatisfiable' };
    return { kind: 'partial', start: Math.max(0, total - suffix), end: total - 1 };
  }
  const start = Number(a);
  if (!Number.isSafeInteger(start) || start >= total) return { kind: 'unsatisfiable' };
  let end = b ? Number(b) : total - 1;
  if (!Number.isSafeInteger(end)) end = total - 1;
  if (end < start) return { kind: 'full' };
  return { kind: 'partial', start, end: Math.min(end, total - 1) };
}
