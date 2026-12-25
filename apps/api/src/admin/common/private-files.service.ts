import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { AppConfig } from '../../config/app-config.service';
import { PrismaService } from '../../prisma/prisma.service';
import { sanitizeFilename } from '../../media/upload-policy';

/**
 * Maxfiy bucket (S3_BUCKET_PRIVATE_LOCAL): qo'llab-quvvatlash ilovalari, ariza hujjatlari, ma'lumot eksportlari.
 * Faqat qisqa muddatli imzolangan havolalar; obyektlar hech qachon ommaviy CDN'ga chiqmaydi.
 */
@Injectable()
export class PrivateFilesService {
  private readonly client: S3Client;
  readonly bucket: string;

  constructor(
    private readonly config: AppConfig,
    private readonly prisma: PrismaService,
  ) {
    this.bucket = config.get('S3_BUCKET_PRIVATE_LOCAL');
    this.client = new S3Client({
      endpoint: config.get('S3_PRIVATE_ENDPOINT') || config.get('S3_ENDPOINT'),
      region: config.get('S3_PRIVATE_REGION') || config.get('S3_REGION'),
      forcePathStyle: config.get('S3_PRIVATE_FORCE_PATH_STYLE'),
      credentials: {
        accessKeyId: config.get('S3_PRIVATE_ACCESS_KEY_ID') || config.get('S3_ACCESS_KEY_ID'),
        secretAccessKey:
          config.get('S3_PRIVATE_SECRET_ACCESS_KEY') || config.get('S3_SECRET_ACCESS_KEY'),
      },
    });
  }

  /** Xodim yuklaydigan maxfiy fayl uchun media_asset + imzolangan PUT (Content-Type va hajm imzoda). */
  async createUpload(
    userId: string,
    input: {
      filename: string;
      contentType: string;
      sizeBytes: number;
      usage: 'other' | 'data_export' | 'claim_evidence';
    },
  ) {
    const id = randomUUID();
    const key = `staff/${userId}/${id}/${sanitizeFilename(input.filename)}`;
    const ttl = this.config.get('UPLOAD_URL_TTL_SEC');
    await this.prisma.mediaAsset.create({
      data: {
        id,
        kind: 'document',
        usage: input.usage,
        status: 'pending_upload',
        bucket: this.bucket,
        storageKey: key,
        mimeType: input.contentType,
        sizeBytes: BigInt(input.sizeBytes),
        originalFilename: input.filename.slice(0, 255),
        uploadedById: userId,
        uploadExpiresAt: new Date(Date.now() + ttl * 1000),
      },
    });
    const cmd = new PutObjectCommand({
      Bucket: this.bucket,
      Key: key,
      ContentType: input.contentType,
      ContentLength: input.sizeBytes,
    });
    const uploadUrl = await getSignedUrl(this.client, cmd, {
      expiresIn: ttl,
      signableHeaders: new Set(['content-type', 'content-length']),
    });
    return {
      assetId: id,
      uploadUrl,
      method: 'PUT' as const,
      headers: { 'Content-Type': input.contentType, 'Content-Length': String(input.sizeBytes) },
      expiresAt: new Date(Date.now() + ttl * 1000).toISOString(),
    };
  }

  /**
   * 60 soniyalik imzolangan havola. I-7: brauzer xavfsiz ko'rsata oladigan turlar (PDF, rasm) `inline` — "Ochish"
   * yangi oynada hujjatni ko'rsatadi (avval `attachment` sabab bo'sh oyna qolardi); qolganlari `attachment`.
   */
  async downloadUrl(
    storageKey: string,
    filename: string | null,
    ttlSec = 60,
    mimeType?: string | null,
  ): Promise<{ url: string; expiresAt: string; disposition: 'inline' | 'attachment' }> {
    const inline = isInlineViewable(mimeType);
    const cmd = new GetObjectCommand({
      Bucket: this.bucket,
      Key: storageKey,
      ResponseContentDisposition: `${inline ? 'inline' : 'attachment'}; filename="${sanitizeFilename(filename ?? 'file')}"`,
      ...(inline ? { ResponseContentType: mimeType! } : {}),
    });
    return {
      url: await getSignedUrl(this.client, cmd, { expiresIn: ttlSec }),
      expiresAt: new Date(Date.now() + ttlSec * 1000).toISOString(),
      disposition: inline ? 'inline' : 'attachment',
    };
  }
}

/** Brauzerda inline ko'rsatish xavfsiz turlar (skript bajarilmaydi: SVG/HTML kirmaydi). */
export const INLINE_VIEWABLE_MIME = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
] as const;
export function isInlineViewable(mime: string | null | undefined): boolean {
  return !!mime && (INLINE_VIEWABLE_MIME as readonly string[]).includes(mime.toLowerCase());
}
