import { join } from 'node:path';
import { run } from '../common/exec';
import { safeInput } from './ffmpeg-safety';

/** Foydalanish turi bo'yicha rasm o'lchamlari (px). Kvadrat (muqova/avatar) yoki kenglik bo'yicha (banner). */
export const IMAGE_SIZES: Record<string, { sizes: number[]; square: boolean }> = {
  cover: { sizes: [64, 300, 640, 1200, 3000], square: true },
  playlist_cover: { sizes: [64, 300, 640, 1200], square: true },
  avatar: { sizes: [64, 300, 640], square: true },
  logo: { sizes: [64, 300, 640], square: true },
  banner: { sizes: [640, 1280, 2560], square: false },
  genre_icon: { sizes: [64, 300], square: true },
  ad_creative: { sizes: [640, 1280], square: false },
  cms: { sizes: [640, 1280], square: false },
  /** Video muqova kadri (16:9). */
  video_thumbnail: { sizes: [320, 640, 1280], square: false },
};
export const DEFAULT_IMAGE_SIZES = { sizes: [300, 640, 1200], square: false };

export interface ImageVariant {
  size: number;
  format: 'webp' | 'jpeg';
  path: string;
  width: number;
  height: number;
}

/** Manbadan katta o'lchamlar yaratilmaydi; eng kichik o'lcham har doim bor. */
export function plannedSizes(
  usage: string,
  width: number,
  height: number,
): { sizes: number[]; square: boolean } {
  const spec = IMAGE_SIZES[usage] ?? DEFAULT_IMAGE_SIZES;
  const limit = spec.square ? Math.min(width, height) : width;
  const sizes = spec.sizes.filter((s) => s <= limit);
  return { sizes: sizes.length ? sizes : [Math.min(spec.sizes[0], limit)], square: spec.square };
}

/**
 * Bitta o'lcham uchun WebP va JPEG. ffmpeg qayta kodlaydi: EXIF/XMP/GPS (`-map_metadata -1`) va ICC profillar
 * yozilmaydi; EXIF orientatsiyasi ffmpeg tomonidan avtomatik qo'llanadi (autorotate).
 */
export async function renderImageVariants(
  ffmpeg: string,
  input: string,
  outDir: string,
  size: number,
  square: boolean,
  src: { width: number; height: number },
  timeoutMs: number,
): Promise<ImageVariant[]> {
  const vf = square
    ? `scale=${size}:${size}:force_original_aspect_ratio=increase:flags=lanczos,crop=${size}:${size}`
    : `scale=${size}:-2:flags=lanczos`;
  const h = square ? size : Math.max(2, Math.round((src.height * size) / src.width / 2) * 2);
  const out: ImageVariant[] = [];
  for (const format of ['webp', 'jpeg'] as const) {
    const path = join(outDir, `${size}.${format === 'jpeg' ? 'jpg' : 'webp'}`);
    const codec =
      format === 'webp'
        ? ['-c:v', 'libwebp', '-quality', '82', '-compression_level', '4']
        : ['-c:v', 'mjpeg', '-q:v', '3', '-pix_fmt', 'yuvj420p'];
    await run(
      ffmpeg,
      [
        '-hide_banner',
        '-nostdin',
        '-v',
        'error',
        '-y',
        ...safeInput(input),
        '-map',
        '0:v:0',
        '-frames:v',
        '1',
        '-map_metadata',
        '-1',
        '-vf',
        `${vf},format=${format === 'webp' ? 'yuva420p' : 'yuvj420p'}`,
        ...codec,
        '-f',
        format === 'webp' ? 'webp' : 'image2',
        path,
      ],
      { timeoutMs, maxStdoutBytes: 1024 * 1024 },
    );
    out.push({ size, format, path, width: size, height: h });
  }
  return out;
}

/** Video uchun muqova kadr (JPEG) — davomiylikning ~10% nuqtasidan. */
export async function videoThumbnail(
  ffmpeg: string,
  input: string,
  outPath: string,
  atSec: number,
  timeoutMs: number,
): Promise<void> {
  await run(
    ffmpeg,
    [
      '-hide_banner',
      '-nostdin',
      '-v',
      'error',
      '-y',
      '-ss',
      atSec.toFixed(2),
      ...safeInput(input),
      '-frames:v',
      '1',
      '-map_metadata',
      '-1',
      '-vf',
      'scale=1280:-2:flags=lanczos',
      '-c:v',
      'mjpeg',
      '-q:v',
      '3',
      '-f',
      'image2',
      outPath,
    ],
    { timeoutMs, maxStdoutBytes: 1024 * 1024 },
  );
}
