import { run } from '../common/exec';
import { safeInput } from './ffmpeg-safety';

export interface LoudnessResult {
  integratedLufs: number;
  truePeakDb: number;
  lra: number;
  thresholdLufs: number;
  targetLufs: number;
  /** Pleyer qo'llashi kerak bo'lgan kuchaytirish (dB): maqsadga yetkazadi, lekin true peak −1 dBTP dan oshmaydi. */
  gainDb: number;
}

/** ffmpeg `loudnorm` (EBU R128) birinchi o'tish chiqishidagi JSON blokini o'qish. */
export function parseLoudnorm(stderr: string, targetLufs: number): LoudnessResult {
  const start = stderr.lastIndexOf('{');
  const end = stderr.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('loudnorm: JSON topilmadi');
  const j = JSON.parse(stderr.slice(start, end + 1)) as Record<string, string>;
  const n = (k: string) => {
    const v = Number(j[k]);
    // Jim (silence) fayllarda ffmpeg "-inf" qaytaradi.
    return Number.isFinite(v) ? v : j[k]?.includes('inf') ? -99 : NaN;
  };
  const integratedLufs = n('input_i');
  const truePeakDb = n('input_tp');
  if (Number.isNaN(integratedLufs) || Number.isNaN(truePeakDb))
    throw new Error("loudnorm: qiymatlar noto'g'ri");
  return {
    integratedLufs,
    truePeakDb,
    lra: n('input_lra') || 0,
    thresholdLufs: n('input_thresh') || 0,
    targetLufs,
    gainDb: computeGain(integratedLufs, truePeakDb, targetLufs),
  };
}

export function computeGain(
  integratedLufs: number,
  truePeakDb: number,
  targetLufs: number,
  ceilingDb = -1,
): number {
  if (integratedLufs <= -70) return 0; // jimjitlik — kuchaytirilmaydi
  const wanted = targetLufs - integratedLufs;
  const headroom = ceilingDb - truePeakDb;
  return Math.round(Math.min(wanted, Math.max(headroom, wanted < 0 ? wanted : 0)) * 100) / 100;
}

export async function analyzeLoudness(
  ffmpeg: string,
  file: string,
  targetLufs: number,
  timeoutMs: number,
): Promise<LoudnessResult> {
  const { stderr } = await run(
    ffmpeg,
    [
      '-hide_banner',
      '-nostdin',
      ...safeInput(file),
      '-vn',
      '-af',
      `loudnorm=I=${targetLufs}:TP=-1:LRA=11:print_format=json`,
      '-f',
      'null',
      '-',
    ],
    { timeoutMs, maxStdoutBytes: 1024 * 1024 },
  );
  return parseLoudnorm(stderr, targetLufs);
}
