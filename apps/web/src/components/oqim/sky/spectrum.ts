/** Oqim osmoni uchun spektr yordamchilari (sof funksiyalar — testlanadi). 64 polosa, qiymatlar 0..1. */
export const SKY_BINS = 64;

/**
 * Analyser bo'lmaganda (WebAudio grafigi yo'q, masalan Safari'da native HLS) ijro "musiqaga o'xshash" harakat:
 * ~126 BPM zarb + o'rta/yuqori chastotalar. Deterministik — `t` bo'yicha.
 */
export function syntheticSpectrum(t: number, out: Float32Array): Float32Array {
  const n = out.length;
  const beat = Math.pow(Math.max(0, Math.cos(t * 2.1 * Math.PI)), 6);
  for (let i = 0; i < n; i++) {
    const x = i / n;
    const base = Math.exp(-x * 2.6) * (0.55 + 0.45 * beat);
    const mid =
      0.32 * Math.exp(-Math.pow((x - 0.35) / 0.18, 2)) * (0.6 + 0.4 * Math.sin(t * 3.3 + i * 0.7));
    const hi = 0.18 * (0.5 + 0.5 * Math.sin(t * 7.1 + i * 1.9)) * (1 - x * 0.6);
    out[i] = Math.max(0.02, Math.min(1, base + mid + hi));
  }
  return out;
}

/** AnalyserNode baytlari (0..255, `frequencyBinCount` ta) → `out` (0..1). Hammasi jim bo'lsa `false`. */
export function foldBytes(bytes: Uint8Array, out: Float32Array): boolean {
  let sum = 0;
  const k = bytes.length / out.length;
  for (let i = 0; i < out.length; i++) {
    const v = (bytes[Math.min(bytes.length - 1, Math.floor(i * k))] ?? 0) / 255;
    out[i] = v;
    sum += v;
  }
  return sum > 0.01;
}

export const levelOf = (s: ArrayLike<number>): number => {
  let a = 0;
  for (let i = 0; i < s.length; i++) a += s[i]!;
  return s.length ? a / s.length : 0;
};
export const bassOf = (s: ArrayLike<number>): number =>
  ((s[0] ?? 0) + (s[1] ?? 0) + (s[2] ?? 0) + (s[3] ?? 0)) / 4;

/** Eksponensial yaqinlashish: `tau` ≈ 0.28 s → ~800 ms ichida maqsadga yetadi. */
export const approach = (cur: number, target: number, dt: number, tau = 0.28): number =>
  cur + (target - cur) * (1 - Math.exp(-Math.max(0, dt) / tau));
