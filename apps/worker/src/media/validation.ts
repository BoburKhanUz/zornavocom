import type { MediaAssetKind } from '@prisma/client';
import {
  audioStream,
  SNIFFED_MIME,
  videoStream,
  type ProbeResult,
  type SniffedType,
} from './probe';

export interface MediaLimits {
  minAudioDurationSec: number;
  maxAudioDurationSec: number;
  maxVideoDurationSec: number;
  maxAudioBitrateKbps: number;
  maxVideoBitrateKbps: number;
  maxVideoHeight: number;
  minCoverSidePx: number;
  maxImagePixels: number;
}

export type ValidationResult =
  | { ok: true; mime: string; type: SniffedType; flags: string[] }
  | { ok: false; code: string; message: string };

const fail = (code: string, message: string): ValidationResult => ({ ok: false, code, message });

/** Magic bytes ↔ ffprobe format_name mosligi (biri ikkinchisini tasdiqlashi shart — "polyglot" fayllarga qarshi). */
const FORMAT_MATCH: Record<SniffedType, (f: string) => boolean> = {
  wav: (f) => f === 'wav',
  flac: (f) => f === 'flac',
  mp3: (f) => f === 'mp3',
  mp4: (f) => f.split(',').includes('mov') || f.split(',').includes('mp4'),
  jpeg: (f) => f === 'jpeg_pipe' || f === 'image2',
  png: (f) => f === 'png_pipe' || f === 'image2',
  webp: (f) => f === 'webp_pipe' || f === 'image2',
  pdf: () => false,
  ogg: (f) => f === 'ogg',
};

const IMAGE_CODECS: Partial<Record<SniffedType, string[]>> = {
  jpeg: ['mjpeg'],
  png: ['png'],
  webp: ['webp'],
};
const AUDIO_TYPES: SniffedType[] = ['wav', 'flac', 'mp3'];
const VIDEO_CODECS = ['h264', 'hevc', 'prores', 'mpeg4', 'vp9', 'av1', 'dnxhd'];

/**
 * Yuklangan faylni haqiqiy turi bo'yicha tekshirish: magic bytes + ffprobe (tuzilmani dekoder tahlil qiladi),
 * davomiylik/bitreyt/o'lcham chegaralari (`media_processing_limits` sozlamasi).
 */
/** Qo'shimcha cheklovlar (sozlamalar): reklama kreativi videosi maksimal davomiyligi (`video_ad_max_duration_sec`). */
export interface ValidationOptions {
  maxAdVideoDurationSec?: number;
}

export function validateMedia(
  kind: MediaAssetKind,
  usage: string,
  sniffed: SniffedType | null,
  probe: ProbeResult | null,
  limits: MediaLimits,
  opts: ValidationOptions = {},
): ValidationResult {
  if (!sniffed) return fail('UNKNOWN_FILE_TYPE', 'fayl turi aniqlanmadi (magic bytes)');
  if (!probe) return fail('MALFORMED_MEDIA', 'fayl tahlil qilinmadi (ffprobe)');
  if (!FORMAT_MATCH[sniffed](probe.formatName))
    return fail('TYPE_MISMATCH', `magic=${sniffed}, ffprobe=${probe.formatName}`);
  const flags: string[] = [];

  if (kind === 'audio_original') {
    if (!AUDIO_TYPES.includes(sniffed))
      return fail('UNSUPPORTED_AUDIO_TYPE', `ruxsat etilmagan audio turi: ${sniffed}`);
    const a = audioStream(probe);
    if (!a) return fail('NO_AUDIO_STREAM', "audio oqimi yo'q");
    if (videoStream(probe)) return fail('UNEXPECTED_VIDEO_STREAM', 'audio faylda video oqimi bor');
    if (!a.sampleRate || a.sampleRate < 8000)
      return fail('BAD_SAMPLE_RATE', `namuna chastotasi: ${a.sampleRate ?? 0}`);
    if (!a.channels || a.channels < 1 || a.channels > 8)
      return fail('BAD_CHANNELS', `kanallar: ${a.channels ?? 0}`);
    const dur = probe.durationSec;
    if (!Number.isFinite(dur) || dur <= 0) return fail('BAD_DURATION', 'davomiylik aniqlanmadi');
    if (dur < limits.minAudioDurationSec)
      return fail('TOO_SHORT', `davomiylik ${dur.toFixed(1)} s < ${limits.minAudioDurationSec} s`);
    if (dur > limits.maxAudioDurationSec)
      return fail('TOO_LONG', `davomiylik ${dur.toFixed(0)} s > ${limits.maxAudioDurationSec} s`);
    const kbps = Math.round((probe.bitRate ?? a.bitRate ?? 0) / 1000);
    if (kbps > limits.maxAudioBitrateKbps)
      return fail('BITRATE_TOO_HIGH', `${kbps} kbps > ${limits.maxAudioBitrateKbps}`);
    if (sniffed === 'mp3' && kbps > 0 && kbps < 192) flags.push('low_bitrate_lossy');
    if (sniffed === 'mp3') flags.push('lossy_source');
    if (a.sampleRate < 44100) flags.push('low_sample_rate');
    if (usage === 'track_audio' && dur < 30) flags.push('short_track');
    return { ok: true, mime: SNIFFED_MIME[sniffed], type: sniffed, flags };
  }

  if (kind === 'video_original') {
    if (sniffed !== 'mp4')
      return fail('UNSUPPORTED_VIDEO_TYPE', `ruxsat etilmagan video turi: ${sniffed}`);
    const v = videoStream(probe);
    if (!v || !v.width || !v.height) return fail('NO_VIDEO_STREAM', "video oqimi yo'q");
    if (!v.codecName || !VIDEO_CODECS.includes(v.codecName))
      return fail('UNSUPPORTED_VIDEO_CODEC', `kodek: ${v.codecName ?? '?'}`);
    if (probe.durationSec <= 0 || probe.durationSec > limits.maxVideoDurationSec)
      return fail('BAD_DURATION', `davomiylik: ${probe.durationSec.toFixed(0)} s`);
    // Video reklama (W34): pre-roll qisqa bo'lishi shart.
    if (
      usage === 'ad_creative' &&
      opts.maxAdVideoDurationSec !== undefined &&
      probe.durationSec > opts.maxAdVideoDurationSec
    ) {
      return fail(
        'AD_VIDEO_TOO_LONG',
        `reklama davomiyligi ${probe.durationSec.toFixed(0)} s > ${opts.maxAdVideoDurationSec} s`,
      );
    }
    if (Math.min(v.width, v.height) > limits.maxVideoHeight)
      return fail('RESOLUTION_TOO_HIGH', `${v.width}x${v.height}`);
    const kbps = Math.round((probe.bitRate ?? 0) / 1000);
    if (kbps > limits.maxVideoBitrateKbps) return fail('BITRATE_TOO_HIGH', `${kbps} kbps`);
    if (!audioStream(probe)) flags.push('no_audio');
    if (Math.min(v.width, v.height) < 480) flags.push('low_resolution');
    return { ok: true, mime: SNIFFED_MIME.mp4, type: 'mp4', flags };
  }

  if (kind === 'image_original') {
    const codecs = IMAGE_CODECS[sniffed];
    if (!codecs) return fail('UNSUPPORTED_IMAGE_TYPE', `ruxsat etilmagan rasm turi: ${sniffed}`);
    const v = probe.streams.find((s) => s.codecType === 'video');
    if (!v || !v.width || !v.height || !v.codecName || !codecs.includes(v.codecName))
      return fail('MALFORMED_IMAGE', "rasm tuzilmasi noto'g'ri");
    if (v.width * v.height > limits.maxImagePixels)
      return fail('IMAGE_TOO_LARGE', `${v.width}x${v.height}`);
    const minSide = usage === 'cover' ? limits.minCoverSidePx : 64;
    if (Math.min(v.width, v.height) < minSide)
      return fail('IMAGE_TOO_SMALL', `${v.width}x${v.height} < ${minSide}px`);
    if (usage === 'cover' && Math.abs(v.width - v.height) / Math.max(v.width, v.height) > 0.02)
      flags.push('cover_not_square');
    return { ok: true, mime: SNIFFED_MIME[sniffed], type: sniffed, flags };
  }

  return fail('UNSUPPORTED_KIND', `bu turdagi fayl worker'da qayta ishlanmaydi: ${kind}`);
}
