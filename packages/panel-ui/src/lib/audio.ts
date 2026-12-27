/**
 * Namuna audio (mock rejim uchun): brauzerda sintez qilingan qisqa WAV. Tashqi fayl kerak emas.
 * Waveform uchun audio "peaks" hisoblash.
 */
function writeWav(samples: Float32Array, sampleRate: number): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const w = (o: number, s: string) =>
    [...s].forEach((c, i) => view.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  w(8, 'WAVE');
  w(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  w(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++)
    view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 0x7fff, true);
  return new Blob([buffer], { type: 'audio/wav' });
}

/** Oddiy pentatonik kuy: har xil balandlikdagi notalar, yumshoq hujum/so'nish bilan. */
export function synthDemoSong(seconds = 48, seed = 1): Blob {
  const sr = 16000;
  const out = new Float32Array(Math.floor(seconds * sr));
  const scale = [220, 247, 277, 330, 370, 440, 494, 554];
  let s = seed;
  const rnd = () => (s = (s * 9301 + 49297) % 233280) / 233280;
  const beat = 0.375;
  for (let t = 0, idx = 0; t < seconds; t += beat, idx++) {
    const f = scale[Math.floor(rnd() * scale.length)];
    const start = Math.floor(t * sr);
    const len = Math.floor(beat * sr * (idx % 4 === 0 ? 1.8 : 0.95));
    const section = Math.floor(t / 12) % 2 === 0 ? 0.55 : 0.85;
    for (let i = 0; i < len && start + i < out.length; i++) {
      const env = Math.min(1, i / 200) * Math.exp((-3 * i) / len);
      const x = i / sr;
      out[start + i] +=
        section * env * (0.5 * Math.sin(2 * Math.PI * f * x) + 0.2 * Math.sin(4 * Math.PI * f * x));
      if (idx % 2 === 0) out[start + i] += 0.25 * env * Math.sin(2 * Math.PI * 55 * x);
    }
  }
  return writeWav(out, sr);
}

export async function computePeaks(
  src: string | Blob,
  buckets = 160,
): Promise<{ peaks: number[]; duration: number }> {
  const data =
    typeof src === 'string' ? await (await fetch(src)).arrayBuffer() : await src.arrayBuffer();
  const Ctx =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new Ctx();
  try {
    const audio = await ctx.decodeAudioData(data);
    const ch = audio.getChannelData(0);
    const size = Math.max(1, Math.floor(ch.length / buckets));
    const peaks: number[] = [];
    for (let b = 0; b < buckets; b++) {
      let max = 0;
      for (let i = b * size; i < (b + 1) * size && i < ch.length; i += 8)
        max = Math.max(max, Math.abs(ch[i]));
      peaks.push(max);
    }
    const top = Math.max(...peaks, 0.001);
    return { peaks: peaks.map((p) => p / top), duration: audio.duration };
  } finally {
    void ctx.close();
  }
}
