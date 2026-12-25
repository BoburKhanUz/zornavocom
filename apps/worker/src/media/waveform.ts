import { run } from '../common/exec';
import { safeInput } from './ffmpeg-safety';

/** Pleyer to'lqin shakli uchun namunalar soni (media_assets.waveform: 0..255 qiymatlar massivi). */
export const WAVEFORM_POINTS = 200;
const PCM_RATE = 4000;

/** s16le mono PCM → `points` ta cho'qqi (0..255), eng baland cho'qqi 255 ga normallashtiriladi. */
export function computePeaks(pcm: Buffer, points = WAVEFORM_POINTS): number[] {
  const samples = Math.floor(pcm.length / 2);
  if (samples === 0) return new Array(points).fill(0);
  const per = samples / points;
  const raw: number[] = [];
  let globalMax = 0;
  for (let i = 0; i < points; i++) {
    const from = Math.floor(i * per);
    const to = Math.max(from + 1, Math.floor((i + 1) * per));
    let max = 0;
    for (let s = from; s < to && s < samples; s++) {
      const v = Math.abs(pcm.readInt16LE(s * 2));
      if (v > max) max = v;
    }
    raw.push(max);
    if (max > globalMax) globalMax = max;
  }
  if (globalMax === 0) return raw.map(() => 0);
  return raw.map((v) => Math.round((v / globalMax) * 255));
}

export async function computeWaveform(
  ffmpeg: string,
  file: string,
  timeoutMs: number,
): Promise<number[]> {
  const { stdout } = await run(
    ffmpeg,
    [
      '-hide_banner',
      '-nostdin',
      '-v',
      'error',
      ...safeInput(file),
      '-vn',
      '-ac',
      '1',
      '-ar',
      String(PCM_RATE),
      '-f',
      's16le',
      '-acodec',
      'pcm_s16le',
      '-',
    ],
    // 4 soatlik audio: 4000 * 14400 * 2 ≈ 115 MB
    { timeoutMs, maxStdoutBytes: 128 * 1024 * 1024 },
  );
  return computePeaks(stdout);
}
