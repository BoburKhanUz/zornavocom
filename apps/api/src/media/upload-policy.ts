import type { MediaAssetKind, MediaUsage } from '@prisma/client';
import type { AdminPermission, Role } from '@zornavo/shared';

export interface UploadRule {
  kind: MediaAssetKind;
  contentTypes: string[];
  maxBytes: number;
  /** Qaysi rollar yuklay oladi (bo'sh — har qanday kirgan foydalanuvchi). */
  roles: Role[];
  /** Qo'shimcha admin ruxsati (SEC2-N13): rol yetarli emas, xodimda shu ruxsat ham bo'lishi shart. */
  permission?: AdminPermission;
  /** Maxfiy hujjat: S3_BUCKET_PRIVATE_LOCAL (alohida endpoint) ga yuklanadi, CDN orqali berilmaydi. */
  private?: boolean;
}

const MB = 1024 * 1024;
const IMAGES = ['image/jpeg', 'image/png', 'image/webp'];
const CREATORS: Role[] = ['artist', 'label_member', 'staff'];

/**
 * Yuklash qoidalari: ruxsat etilgan MIME turlari va maksimal hajm imzoga kiritiladi (R2/S3 boshqasini qabul qilmaydi).
 * Faylning HAQIQIY turi (magic bytes, ffprobe) keyin worker'da tekshiriladi — Content-Type klientdan keladi va unga ishonib bo'lmaydi.
 */
export const UPLOAD_RULES: Partial<Record<MediaUsage, UploadRule>> = {
  track_audio: {
    kind: 'audio_original',
    contentTypes: [
      'audio/wav',
      'audio/x-wav',
      'audio/wave',
      'audio/flac',
      'audio/x-flac',
      'audio/mpeg',
    ],
    maxBytes: 1024 * MB,
    roles: CREATORS,
  },
  ringtone: {
    kind: 'audio_original',
    contentTypes: ['audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/flac'],
    maxBytes: 50 * MB,
    roles: CREATORS,
  },
  cover: { kind: 'image_original', contentTypes: IMAGES, maxBytes: 30 * MB, roles: CREATORS },
  banner: { kind: 'image_original', contentTypes: IMAGES, maxBytes: 20 * MB, roles: CREATORS },
  logo: { kind: 'image_original', contentTypes: IMAGES, maxBytes: 10 * MB, roles: CREATORS },
  // 2000 MB — ClamAV skanerlay oladigan eng katta hajm (StreamMaxLength 2000M); kattasi fail-closed rad etilardi.
  video: {
    kind: 'video_original',
    contentTypes: ['video/mp4', 'video/quicktime'],
    maxBytes: 2000 * MB,
    roles: CREATORS,
  },
  // Faqat matn/LRC: application/octet-stream (ixtiyoriy binar) qabul qilinmaydi.
  lyrics: {
    kind: 'document',
    contentTypes: ['text/plain', 'text/x-lrc', 'application/x-lrc'],
    maxBytes: 1 * MB,
    roles: CREATORS,
  },
  application_document: {
    kind: 'document',
    contentTypes: ['application/pdf', ...IMAGES],
    maxBytes: 20 * MB,
    roles: [],
    private: true,
  },
  claim_evidence: {
    kind: 'document',
    contentTypes: ['application/pdf', ...IMAGES],
    maxBytes: 20 * MB,
    roles: [],
    private: true,
  },
  avatar: { kind: 'image_original', contentTypes: IMAGES, maxBytes: 10 * MB, roles: [] },
  playlist_cover: { kind: 'image_original', contentTypes: IMAGES, maxBytes: 10 * MB, roles: [] },
  // Reklama kreativlari (banner/audio/video/pleyer muqovasi) — faqat xodimlar (admin panel, ads.manage).
  ad_creative: {
    kind: 'image_original',
    contentTypes: [...IMAGES, 'audio/mpeg', 'audio/aac', 'video/mp4'],
    maxBytes: 200 * MB,
    roles: ['staff'],
    permission: 'ads.manage',
  },
};

export function sanitizeFilename(name: string | undefined): string {
  const base = (name ?? 'file')
    .normalize('NFKD')
    .replace(/[^\w.-]+/g, '_')
    .replace(/^\.+/, '')
    .slice(-100);
  return base || 'file';
}
