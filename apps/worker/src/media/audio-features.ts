/**
 * Audio xususiyatlari — og'ir ML kutubxonalarisiz: ffmpeg mono PCM'ga dekodlaydi (trek o'rtasidan bo'lak),
 * qolgani sof TypeScript DSP. Natija taxminiy (docs/OQIM.md "Cheklovlar"):
 *  - tempo (BPM): spektral oqim (spectral flux) onset konverti + avtokorrelyatsiya, 120 BPM atrofida log-gauss prior;
 *    2× (yarim/ikki baravar) xatolari bo'lishi mumkin — oqim filtri buni kechiradi;
 *  - energiya 0..1: o'rtacha RMS (dBFS) + onset zichligi + yuqori chastota ulushi;
 *  - dinamik diapazon (dB): kadr RMS p95 − p10;
 *  - nutq belgisi 0..1: past energiyali kadrlar ulushi (pauzalar) + ZCR o'zgaruvchanligi;
 *  - instrumental belgisi 0..1: "vokal" diapazon (300–3400 Hz) energiyasi modulyatsiyasi pastligi — ZAIF evristika.
 * Kayfiyat (valence) hisoblanmaydi.
 */
import { run } from '../common/exec';
import { safeInput } from './ffmpeg-safety';

export const FEATURE_SAMPLE_RATE = 11025;
const FRAME = 1024;
const HOP = 256;

export interface AudioFeatures {
  tempoBpm: number | null;
  tempoConfidence: number;
  energy: number;
  rmsDb: number;
  dynamicRangeDb: number;
  onsetRate: number;
  speechHint: number;
  instrumentalHint: number;
  analyzedSeconds: number;
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const norm = (x: number, lo: number, hi: number) => clamp01((x - lo) / (hi - lo));
const round = (x: number, d = 3) => Math.round(x * 10 ** d) / 10 ** d;

function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return 0;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)));
  return sorted[i];
}

/** Radix-2 FFT (in-place, re/im). */
export function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let j = 0; j < len / 2; j++) {
        const ur = re[i + j];
        const ui = im[i + j];
        const vr = re[i + j + len / 2] * cr - im[i + j + len / 2] * ci;
        const vi = re[i + j + len / 2] * ci + im[i + j + len / 2] * cr;
        re[i + j] = ur + vr;
        im[i + j] = ui + vi;
        re[i + j + len / 2] = ur - vr;
        im[i + j + len / 2] = ui - vi;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
}

/** Onset konvertidan tempo: avtokorrelyatsiya 60–200 BPM, prior markazi 120 BPM. */
export function estimateTempo(
  onset: Float64Array,
  framesPerSec: number,
): { bpm: number | null; confidence: number } {
  const n = onset.length;
  if (n < framesPerSec * 6) return { bpm: null, confidence: 0 };
  let mean = 0;
  for (const v of onset) mean += v;
  mean /= n;
  const x = Float64Array.from(onset, (v) => v - mean);
  const minLag = Math.floor((60 / 200) * framesPerSec);
  const maxLag = Math.ceil((60 / 60) * framesPerSec);
  const ac = new Float64Array(maxLag + 2);
  for (let lag = minLag - 1; lag <= maxLag + 1; lag++) {
    let s = 0;
    for (let i = 0; i + lag < n; i++) s += x[i] * x[i + lag];
    ac[lag] = s / (n - lag);
  }
  let best = -1;
  let bestScore = -Infinity;
  let sum = 0;
  let cnt = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    const bpm = (60 * framesPerSec) / lag;
    const prior = Math.exp(-0.5 * (Math.log2(bpm / 120) / 0.9) ** 2);
    const score = ac[lag] * prior;
    if (ac[lag] > 0) {
      sum += ac[lag];
      cnt++;
    }
    if (score > bestScore) {
      bestScore = score;
      best = lag;
    }
  }
  if (best < 0 || ac[best] <= 0) return { bpm: null, confidence: 0 };
  // Parabolik interpolyatsiya (aniqroq lag).
  const a = ac[best - 1];
  const b = ac[best];
  const c = ac[best + 1];
  const denom = a - 2 * b + c;
  const shift = denom !== 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / denom)) : 0;
  const bpm = (60 * framesPerSec) / (best + shift);
  // Ishonch: normallashtirilgan avtokorrelyatsiya (0..1) — shovqin/doimiy tovushda ~0, aniq ritmda yuqori.
  let energy0 = 0;
  for (const v of x) energy0 += v * v;
  energy0 /= n;
  void sum;
  void cnt;
  const confidence = energy0 > 1e-12 ? Math.max(0, ac[best] / energy0) : 0;
  return { bpm: round(bpm, 1), confidence: round(confidence, 2) };
}

/** Mono float32 PCM (−1..1) → xususiyatlar. */
export function analyzePcm(pcm: Float32Array, sampleRate = FEATURE_SAMPLE_RATE): AudioFeatures {
  const frames = Math.max(0, Math.floor((pcm.length - FRAME) / HOP) + 1);
  const analyzedSeconds = Math.round(pcm.length / sampleRate);
  if (frames < 8) {
    return {
      tempoBpm: null,
      tempoConfidence: 0,
      energy: 0,
      rmsDb: -100,
      dynamicRangeDb: 0,
      onsetRate: 0,
      speechHint: 0,
      instrumentalHint: 0,
      analyzedSeconds,
    };
  }
  const win = Float64Array.from(
    { length: FRAME },
    (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FRAME - 1)),
  );
  const bins = FRAME / 2;
  const binHz = sampleRate / FRAME;
  const vLo = Math.floor(300 / binHz);
  const vHi = Math.ceil(3400 / binHz);
  const hfLo = Math.floor(2500 / binHz);
  const rmsDb = new Float64Array(frames);
  const zcr = new Float64Array(frames);
  const flux = new Float64Array(frames);
  const vocal = new Float64Array(frames);
  let hfShare = 0;
  let prevMag = new Float64Array(bins);
  const re = new Float64Array(FRAME);
  const im = new Float64Array(FRAME);
  for (let f = 0; f < frames; f++) {
    const off = f * HOP;
    let sq = 0;
    let zc = 0;
    for (let i = 0; i < FRAME; i++) {
      const v = pcm[off + i];
      sq += v * v;
      if (i && v >= 0 !== pcm[off + i - 1] >= 0) zc++;
      re[i] = v * win[i];
      im[i] = 0;
    }
    rmsDb[f] = 10 * Math.log10(sq / FRAME + 1e-12);
    zcr[f] = zc / FRAME;
    fft(re, im);
    const mag = new Float64Array(bins);
    let total = 0;
    let hf = 0;
    let voc = 0;
    let fl = 0;
    for (let k = 1; k < bins; k++) {
      const m = Math.sqrt(re[k] * re[k] + im[k] * im[k]);
      const lm = Math.log1p(100 * m);
      mag[k] = lm;
      const d = lm - prevMag[k];
      if (d > 0) fl += d;
      total += m;
      if (k >= hfLo) hf += m;
      if (k >= vLo && k <= vHi) voc += m;
    }
    flux[f] = fl;
    vocal[f] = total > 0 ? voc / total : 0;
    hfShare += total > 0 ? hf / total : 0;
    prevMag = mag;
  }
  hfShare /= frames;
  const fps = sampleRate / HOP;
  // Onset konverti: oqimni mahalliy o'rtachadan ayirish (≈0.5 s), yarim to'lqinli to'g'rilash.
  const onset = new Float64Array(frames);
  const half = Math.round(fps * 0.25);
  let acc = 0;
  const prefix = new Float64Array(frames + 1);
  for (let i = 0; i < frames; i++) prefix[i + 1] = prefix[i] + flux[i];
  for (let i = 0; i < frames; i++) {
    const a = Math.max(0, i - half);
    const b = Math.min(frames, i + half + 1);
    const local = (prefix[b] - prefix[a]) / (b - a);
    onset[i] = Math.max(0, flux[i] - local);
    acc += onset[i];
  }
  const meanOnset = acc / frames;
  let peaks = 0;
  let maxOnset = 0;
  let varOnset = 0;
  for (const v of onset) {
    if (v > maxOnset) maxOnset = v;
    varOnset += (v - meanOnset) ** 2;
  }
  // Mutlaq chegara: kuchsiz tebranishlar (doimiy tovush, shovqin) onset hisoblanmaydi; cho'qqilar orasida ≥ 50 ms.
  const thr = Math.max(meanOnset + 2 * Math.sqrt(varOnset / frames), 0.25 * maxOnset, 5);
  const gap = Math.round(fps * 0.05);
  let lastPeak = -gap;
  for (let i = 1; i < frames - 1; i++) {
    if (
      onset[i] > thr &&
      onset[i] >= onset[i - 1] &&
      onset[i] > onset[i + 1] &&
      i - lastPeak >= gap
    ) {
      peaks++;
      lastPeak = i;
    }
  }
  const onsetRate = peaks / (frames / fps);
  const tempo = estimateTempo(onset, fps);

  // Raqamli jimjitlik (−120 dB) diapazonni buzmasin — pastki chegara −80 dBFS.
  const sortedDb = [...rmsDb].map((x) => Math.max(-80, x)).sort((a, b) => a - b);
  const meanPower = rmsDb.reduce((s, x) => s + 10 ** (x / 10), 0) / frames;
  const meanDb = 10 * Math.log10(meanPower + 1e-12);
  const dynamicRangeDb = percentile(sortedDb, 0.95) - percentile(sortedDb, 0.1);
  const audible = rmsDb.filter((x) => x > -60).length / frames;
  // Past energiyali kadrlar ulushi (o'rtacha quvvatning yarmidan past) — nutqda pauzalar ko'p.
  const lowEnergy = rmsDb.filter((x) => x < meanDb - 3).length / frames;
  const zMean = zcr.reduce((s, x) => s + x, 0) / frames;
  const zStd = Math.sqrt(zcr.reduce((s, x) => s + (x - zMean) ** 2, 0) / frames);
  const speechHint = clamp01(
    0.6 * norm(lowEnergy, 0.3, 0.6) + 0.4 * norm(zStd / (zMean + 1e-6), 0.4, 1.2),
  );
  // Vokal diapazon ulushining modulyatsiyasi (ovoz bo'g'inlari ~4 Hz) — past bo'lsa instrumentalga yaqin.
  const vMean = vocal.reduce((s, x) => s + x, 0) / frames;
  const vStd = Math.sqrt(vocal.reduce((s, x) => s + (x - vMean) ** 2, 0) / frames);
  const instrumentalHint =
    clamp01(1 - norm(vStd / (vMean + 1e-6), 0.08, 0.35)) * (audible > 0.5 ? 1 : 0.5);
  const energy = clamp01(
    0.55 * norm(meanDb, -38, -8) + 0.3 * norm(onsetRate, 0.5, 5) + 0.15 * norm(hfShare, 0.02, 0.25),
  );

  return {
    // Ishonchsiz tempo saqlanmaydi (shovqin, ambient, nutq).
    tempoBpm: tempo.confidence >= 0.1 ? tempo.bpm : null,
    tempoConfidence: tempo.confidence,
    energy: round(energy),
    rmsDb: round(meanDb, 2),
    dynamicRangeDb: round(dynamicRangeDb, 2),
    onsetRate: round(onsetRate, 2),
    speechHint: round(speechHint),
    instrumentalHint: round(instrumentalHint),
    analyzedSeconds,
  };
}

/** ffmpeg: trek o'rtasidan `seconds` soniyalik bo'lakni mono f32le PCM'ga dekodlash. */
export async function decodeSegment(
  ffmpeg: string,
  file: string,
  durationSec: number,
  seconds: number,
  timeoutMs: number,
): Promise<Float32Array> {
  const start =
    durationSec > seconds + 20 ? Math.max(0, Math.floor((durationSec - seconds) / 2)) : 0;
  const { stdout } = await run(
    ffmpeg,
    [
      '-hide_banner',
      '-nostdin',
      '-v',
      'error',
      '-ss',
      String(start),
      ...safeInput(file),
      '-t',
      String(seconds),
      '-vn',
      '-ac',
      '1',
      '-ar',
      String(FEATURE_SAMPLE_RATE),
      '-f',
      'f32le',
      '-acodec',
      'pcm_f32le',
      '-',
    ],
    { timeoutMs, maxStdoutBytes: (seconds + 5) * FEATURE_SAMPLE_RATE * 4 },
  );
  const buf = stdout.buffer.slice(
    stdout.byteOffset,
    stdout.byteOffset + (stdout.length - (stdout.length % 4)),
  );
  return new Float32Array(buf);
}

export async function extractAudioFeatures(
  ffmpeg: string,
  file: string,
  durationSec: number,
  seconds: number,
  timeoutMs: number,
): Promise<AudioFeatures> {
  return analyzePcm(await decodeSegment(ffmpeg, file, durationSec, seconds, timeoutMs));
}
