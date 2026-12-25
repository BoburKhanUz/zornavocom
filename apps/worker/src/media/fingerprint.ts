import { createHash } from 'node:crypto';
import { ExecError, run } from '../common/exec';
import { safeInput } from './ffmpeg-safety';

/** Barmoq izi uchun tahlil qilinadigan davomiylik (soniya) — Chromaprint standarti (fpcalc -length 120). */
export const FINGERPRINT_SECONDS = 120;
/** Shu o'xshashlikdan yuqori — dublikat nomzodi (moderatsiyaga bayroq). */
export const DUPLICATE_THRESHOLD = 0.85;

export interface Fingerprint {
  /** Xom Chromaprint qiymatlari (uint32). */
  raw: Uint32Array;
  /** DB'da saqlanadigan ko'rinish: base64(uint32 LE). */
  encoded: string;
  /** Aniq dublikatlar uchun tezkor indeks: sha256(encoded). */
  hash: string;
}

export function encodeFingerprint(raw: Uint32Array): Fingerprint {
  const buf = Buffer.alloc(raw.length * 4);
  raw.forEach((v, i) => buf.writeUInt32LE(v >>> 0, i * 4));
  const encoded = buf.toString('base64');
  return { raw, encoded, hash: createHash('sha256').update(encoded).digest('hex') };
}

export function decodeFingerprint(encoded: string): Uint32Array {
  const buf = Buffer.from(encoded, 'base64');
  const out = new Uint32Array(Math.floor(buf.length / 4));
  for (let i = 0; i < out.length; i++) out[i] = buf.readUInt32LE(i * 4);
  return out;
}

function popcount(x: number): number {
  x -= (x >>> 1) & 0x55555555;
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  x = (x + (x >>> 4)) & 0x0f0f0f0f;
  return (x * 0x01010101) >>> 24;
}

/**
 * Ikki barmoq izining o'xshashligi (0..1): ±maxOffset siljishlar ichida eng yaxshi moslik, 1 − bit xato ulushi.
 * Kamida 10 ta umumiy qiymat kerak (juda qisqa fayllar solishtirilmaydi).
 */
export function compareFingerprints(
  a: Uint32Array,
  b: Uint32Array,
  maxOffset = 30,
): { score: number; offset: number } {
  let best = { score: 0, offset: 0 };
  for (let off = -maxOffset; off <= maxOffset; off++) {
    let bits = 0;
    let n = 0;
    for (let i = Math.max(0, off); i < a.length && i - off < b.length; i++) {
      if (i - off < 0) continue;
      bits += popcount((a[i] ^ b[i - off]) >>> 0);
      n++;
    }
    if (n < 10) continue;
    const score = 1 - bits / (n * 32);
    if (score > best.score) best = { score, offset: off };
  }
  return best;
}

/** Chromaprint barmoq izi: `fpcalc` bo'lsa u, aks holda ffmpeg'ning chromaprint muxeri (bir xil algoritm). */
export async function computeFingerprint(
  opts: { ffmpeg: string; fpcalc?: string },
  file: string,
  timeoutMs: number,
): Promise<Fingerprint | null> {
  if (opts.fpcalc) {
    try {
      const { stdout } = await run(
        opts.fpcalc,
        ['-raw', '-json', '-length', String(FINGERPRINT_SECONDS), file],
        { timeoutMs, maxStdoutBytes: 4 * 1024 * 1024 },
      );
      const j = JSON.parse(stdout.toString('utf8')) as { fingerprint: number[] };
      if (Array.isArray(j.fingerprint) && j.fingerprint.length)
        return encodeFingerprint(Uint32Array.from(j.fingerprint));
    } catch (err) {
      if (!(err instanceof ExecError) || err.code !== null) throw err;
      // fpcalc o'rnatilmagan — ffmpeg'ga o'tamiz
    }
  }
  const { stdout } = await run(
    opts.ffmpeg,
    [
      '-hide_banner',
      '-nostdin',
      '-v',
      'error',
      ...safeInput(file),
      '-t',
      String(FINGERPRINT_SECONDS),
      '-vn',
      '-f',
      'chromaprint',
      '-fp_format',
      'raw',
      '-',
    ],
    { timeoutMs, maxStdoutBytes: 4 * 1024 * 1024 },
  );
  if (stdout.length < 4) return null;
  const raw = new Uint32Array(Math.floor(stdout.length / 4));
  for (let i = 0; i < raw.length; i++) raw[i] = stdout.readUInt32LE(i * 4);
  return encodeFingerprint(raw);
}
