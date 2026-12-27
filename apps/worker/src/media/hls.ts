import { randomBytes } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { AUDIO_QUALITY_KBPS } from '@zornavo/shared';
import { run } from '../common/exec';
import { safeInput } from './ffmpeg-safety';

/** Audio HLS sifatlari: AudioQuality → AAC bitreyti (kbps). `lossless` hozircha HLS'da berilmaydi. */
export const AUDIO_RENDITIONS = [
  { quality: 'low', kbps: AUDIO_QUALITY_KBPS.low! },
  { quality: 'normal', kbps: AUDIO_QUALITY_KBPS.normal! },
  { quality: 'high', kbps: AUDIO_QUALITY_KBPS.high! },
] as const;
export type AudioRendition = (typeof AUDIO_RENDITIONS)[number];

/** Video HLS (H.264 + AAC) renditionlari; manbadan baland renditionlar yaratilmaydi. */
export const VIDEO_RENDITIONS = [
  { quality: 'p360', height: 360, videoKbps: 800, audioKbps: 96 },
  { quality: 'p480', height: 480, videoKbps: 1400, audioKbps: 128 },
  { quality: 'p720', height: 720, videoKbps: 2800, audioKbps: 128 },
  { quality: 'p1080', height: 1080, videoKbps: 5000, audioKbps: 160 },
] as const;
export type VideoRendition = (typeof VIDEO_RENDITIONS)[number];

export const HLS_SEGMENT_SEC = 6;

export interface HlsOutput {
  dir: string;
  playlist: string;
  segments: string[];
}

/** AES-128 kaliti (16 bayt) — har bir audio variant uchun alohida (API `/media/keys/:id` sifat huquqini kalit bo'yicha tekshiradi). */
export function newContentKey(): Buffer {
  return randomBytes(16);
}

/**
 * ffmpeg `-hls_key_info_file`: 1-qator — playlist'ga yoziladigan kalit URI, 2-qator — lokal kalit fayli.
 * IV berilmaydi: HLS standarti bo'yicha har segment IV'si = media sequence raqami (har segment boshqa IV).
 */
async function writeKeyInfo(dir: string, key: Buffer, keyUri: string): Promise<string> {
  const keyFile = join(dir, '.key');
  const infoFile = join(dir, '.keyinfo');
  await writeFile(keyFile, key, { mode: 0o600 });
  await writeFile(infoFile, `${keyUri}\n${keyFile}\n`, { mode: 0o600 });
  return infoFile;
}

async function collect(dir: string, playlist: string): Promise<HlsOutput> {
  const files = (await readdir(dir)).filter((f) => f.endsWith('.ts')).sort();
  const text = await readFile(join(dir, playlist), 'utf8');
  if (!text.startsWith('#EXTM3U') || !files.length)
    throw new Error('HLS: playlist yoki segmentlar yaratilmadi');
  return { dir, playlist, segments: files };
}

/** Audio → shifrlangan HLS (AAC-LC, 44.1 kHz stereo, MPEG-TS segmentlar). */
export async function transcodeAudioHls(
  ffmpeg: string,
  input: string,
  outDir: string,
  r: AudioRendition,
  enc: { key: Buffer; keyUri: string },
  timeoutMs: number,
): Promise<HlsOutput> {
  const keyInfo = await writeKeyInfo(outDir, enc.key, enc.keyUri);
  await run(
    ffmpeg,
    [
      '-hide_banner',
      '-nostdin',
      '-y',
      ...safeInput(input),
      '-map',
      '0:a:0',
      '-vn',
      '-sn',
      '-dn',
      '-map_metadata',
      '-1',
      '-c:a',
      'aac',
      '-b:a',
      `${r.kbps}k`,
      '-ar',
      '44100',
      '-ac',
      '2',
      '-f',
      'hls',
      '-hls_time',
      String(HLS_SEGMENT_SEC),
      '-hls_playlist_type',
      'vod',
      '-hls_segment_type',
      'mpegts',
      '-hls_flags',
      'independent_segments',
      '-hls_key_info_file',
      keyInfo,
      '-hls_segment_filename',
      join(outDir, 'seg_%05d.ts'),
      join(outDir, 'index.m3u8'),
    ],
    { timeoutMs, maxStdoutBytes: 1024 * 1024 },
  );
  return collect(outDir, 'index.m3u8');
}

/** Video → HLS (H.264 main + AAC), qat'iy GOP (segment chegaralari bir xil). Shifrlanmaydi. */
export async function transcodeVideoHls(
  ffmpeg: string,
  input: string,
  outDir: string,
  r: VideoRendition,
  hasAudio: boolean,
  timeoutMs: number,
): Promise<HlsOutput> {
  const gop = String(HLS_SEGMENT_SEC * 24);
  await run(
    ffmpeg,
    [
      '-hide_banner',
      '-nostdin',
      '-y',
      ...safeInput(input),
      '-map',
      '0:v:0',
      ...(hasAudio ? ['-map', '0:a:0'] : []),
      '-sn',
      '-dn',
      '-map_metadata',
      '-1',
      '-vf',
      `scale=-2:${r.height}:flags=lanczos,format=yuv420p`,
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-profile:v',
      'main',
      '-level',
      '4.0',
      '-b:v',
      `${r.videoKbps}k`,
      '-maxrate',
      `${Math.round(r.videoKbps * 1.07)}k`,
      '-bufsize',
      `${r.videoKbps * 2}k`,
      '-g',
      gop,
      '-keyint_min',
      gop,
      '-sc_threshold',
      '0',
      '-r',
      '24',
      ...(hasAudio ? ['-c:a', 'aac', '-b:a', `${r.audioKbps}k`, '-ar', '44100', '-ac', '2'] : []),
      '-f',
      'hls',
      '-hls_time',
      String(HLS_SEGMENT_SEC),
      '-hls_playlist_type',
      'vod',
      '-hls_segment_type',
      'mpegts',
      '-hls_flags',
      'independent_segments',
      '-hls_segment_filename',
      join(outDir, 'seg_%05d.ts'),
      join(outDir, 'index.m3u8'),
    ],
    { timeoutMs, maxStdoutBytes: 1024 * 1024 },
  );
  return collect(outDir, 'index.m3u8');
}

/** Video master playlist (renditionlar nisbiy yo'l bilan). */
export function videoMasterPlaylist(
  items: { quality: string; height: number; width: number; bandwidth: number }[],
): string {
  const lines = ['#EXTM3U', '#EXT-X-VERSION:3', '#EXT-X-INDEPENDENT-SEGMENTS'];
  for (const it of items) {
    lines.push(
      `#EXT-X-STREAM-INF:BANDWIDTH=${it.bandwidth},RESOLUTION=${it.width}x${it.height},CODECS="avc1.4d4028,mp4a.40.2"`,
    );
    lines.push(`${it.quality}/index.m3u8`);
  }
  return `${lines.join('\n')}\n`;
}
