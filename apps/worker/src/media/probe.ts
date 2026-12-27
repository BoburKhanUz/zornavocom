import { open } from 'node:fs/promises';
import { run } from '../common/exec';
import { SAFE_INPUT_ARGS } from './ffmpeg-safety';

/** Fayl boshidagi "magic bytes" bo'yicha haqiqiy tur (klient yuborgan Content-Type'ga ishonilmaydi). */
export type SniffedType = 'wav' | 'flac' | 'mp3' | 'mp4' | 'jpeg' | 'png' | 'webp' | 'pdf' | 'ogg';

export const SNIFFED_MIME: Record<SniffedType, string> = {
  wav: 'audio/wav',
  flac: 'audio/flac',
  mp3: 'audio/mpeg',
  mp4: 'video/mp4',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  pdf: 'application/pdf',
  ogg: 'audio/ogg',
};

export function sniffBuffer(b: Buffer): SniffedType | null {
  const ascii = (start: number, end: number) => b.subarray(start, end).toString('latin1');
  if (b.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WAVE') return 'wav';
  if (b.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'webp';
  if (b.length >= 4 && ascii(0, 4) === 'fLaC') return 'flac';
  if (b.length >= 4 && ascii(0, 4) === 'OggS') return 'ogg';
  if (b.length >= 4 && ascii(0, 4) === '%PDF') return 'pdf';
  if (b.length >= 8 && b[0] === 0x89 && ascii(1, 4) === 'PNG' && b[4] === 0x0d && b[5] === 0x0a)
    return 'png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b.length >= 12 && ascii(4, 8) === 'ftyp') return 'mp4';
  if (b.length >= 3 && ascii(0, 3) === 'ID3') return 'mp3';
  // MPEG audio frame sync: 11 bit 1, layer III (mp3) yoki II.
  if (b.length >= 2 && b[0] === 0xff && (b[1] & 0xe0) === 0xe0 && (b[1] & 0x06) !== 0) return 'mp3';
  return null;
}

export async function sniffFile(path: string): Promise<SniffedType | null> {
  const fh = await open(path, 'r');
  try {
    const buf = Buffer.alloc(64);
    const { bytesRead } = await fh.read(buf, 0, 64, 0);
    return sniffBuffer(buf.subarray(0, bytesRead));
  } finally {
    await fh.close();
  }
}

export interface ProbeStream {
  index: number;
  codecType: 'audio' | 'video' | 'subtitle' | 'data' | 'attachment' | string;
  codecName?: string;
  sampleRate?: number;
  channels?: number;
  bitsPerSample?: number;
  bitRate?: number;
  width?: number;
  height?: number;
  frameRate?: number;
  attachedPic: boolean;
  durationSec?: number;
}

export interface ProbeResult {
  formatName: string;
  durationSec: number;
  bitRate?: number;
  sizeBytes?: number;
  streams: ProbeStream[];
}

const num = (v: unknown): number | undefined => {
  const n = typeof v === 'string' ? Number(v) : typeof v === 'number' ? v : NaN;
  return Number.isFinite(n) ? n : undefined;
};

function parseRate(r: unknown): number | undefined {
  if (typeof r !== 'string' || !r.includes('/')) return num(r);
  const [a, b] = r.split('/').map(Number);
  return b ? a / b : undefined;
}

/** ffprobe JSON chiqishini tahlil qilish (ffprobe -show_format -show_streams). */
export function parseProbe(json: unknown): ProbeResult {
  const j = json as { format?: Record<string, unknown>; streams?: Record<string, unknown>[] };
  if (!j?.format || !Array.isArray(j.streams)) throw new Error("ffprobe: format/streams yo'q");
  const streams: ProbeStream[] = j.streams.map((s) => ({
    index: Number(s.index ?? 0),
    codecType: String(s.codec_type ?? ''),
    codecName: typeof s.codec_name === 'string' ? s.codec_name : undefined,
    sampleRate: num(s.sample_rate),
    channels: num(s.channels),
    bitsPerSample: num(s.bits_per_raw_sample) ?? (num(s.bits_per_sample) || undefined),
    bitRate: num(s.bit_rate),
    width: num(s.width),
    height: num(s.height),
    frameRate: parseRate(s.avg_frame_rate) || parseRate(s.r_frame_rate),
    attachedPic: Boolean((s.disposition as Record<string, number> | undefined)?.attached_pic),
    durationSec: num(s.duration),
  }));
  const durationSec =
    num(j.format.duration) ?? Math.max(0, ...streams.map((s) => s.durationSec ?? 0));
  return {
    formatName: String(j.format.format_name ?? ''),
    durationSec,
    bitRate: num(j.format.bit_rate),
    sizeBytes: num(j.format.size),
    streams,
  };
}

export async function ffprobe(
  ffprobePath: string,
  file: string,
  timeoutMs: number,
): Promise<ProbeResult> {
  const { stdout } = await run(
    ffprobePath,
    [
      '-v',
      'error',
      ...SAFE_INPUT_ARGS,
      '-print_format',
      'json',
      '-show_format',
      '-show_streams',
      '--',
      file,
    ],
    {
      timeoutMs,
      maxStdoutBytes: 4 * 1024 * 1024,
    },
  );
  return parseProbe(JSON.parse(stdout.toString('utf8')));
}

export const audioStream = (p: ProbeResult) => p.streams.find((s) => s.codecType === 'audio');
export const videoStream = (p: ProbeResult) =>
  p.streams.find((s) => s.codecType === 'video' && !s.attachedPic);
