import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Injectable, Logger } from '@nestjs/common';
import { AppConfig } from '../config/app-config.service';

/**
 * R2/S3 (lokal: MinIO) bilan ishlash: imzolangan yuklash havolalari va obyekt metama'lumoti.
 * Ikki mijoz: ommaviy media (R2) va maxfiy hujjatlar (S3_BUCKET_PRIVATE_LOCAL, alohida endpoint/kalitlar).
 * Qaysi mijoz — bucket nomidan aniqlanadi (media_assets.bucket saqlanadi).
 */
@Injectable()
export class StorageService {
  private readonly client: S3Client;
  private readonly privateClient: S3Client;
  private readonly privateBucket: string;

  constructor(private readonly config: AppConfig) {
    this.client = new S3Client({
      endpoint: config.get('S3_ENDPOINT'),
      region: config.get('S3_REGION'),
      forcePathStyle: config.get('S3_FORCE_PATH_STYLE'),
      credentials: {
        accessKeyId: config.get('S3_ACCESS_KEY_ID'),
        secretAccessKey: config.get('S3_SECRET_ACCESS_KEY'),
      },
    });
    this.privateBucket = config.get('S3_BUCKET_PRIVATE_LOCAL');
    if (config.isProduction && !config.get('S3_PRIVATE_ENDPOINT')) {
      new Logger(StorageService.name).warn(
        'S3_PRIVATE_ENDPOINT berilmagan — maxfiy hujjatlar asosiy storage endpointiga yoziladi',
      );
    }
    this.privateClient = new S3Client({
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

  private clientFor(bucket: string): S3Client {
    return bucket === this.privateBucket ? this.privateClient : this.client;
  }

  /** PUT havolasi: Content-Type va Content-Length imzoga kiritiladi — boshqa tur yoki hajm rad etiladi. */
  async presignPut(
    bucket: string,
    key: string,
    contentType: string,
    contentLength: number,
    ttlSec: number,
  ): Promise<string> {
    const cmd = new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      ContentType: contentType,
      ContentLength: contentLength,
    });
    return getSignedUrl(this.clientFor(bucket), cmd, {
      expiresIn: ttlSec,
      signableHeaders: new Set(['content-type', 'content-length']),
    });
  }

  async head(bucket: string, key: string): Promise<{ size: number; contentType?: string } | null> {
    try {
      const r = await this.clientFor(bucket).send(
        new HeadObjectCommand({ Bucket: bucket, Key: key }),
      );
      return { size: Number(r.ContentLength ?? 0), contentType: r.ContentType };
    } catch {
      return null;
    }
  }

  /** Obyektning birinchi `bytes` baytini o'qiydi (magic bytes tekshiruvi uchun, Range so'rovi). Topilmasa — null. */
  async readHead(bucket: string, key: string, bytes: number): Promise<Uint8Array | null> {
    try {
      const r = await this.clientFor(bucket).send(
        new GetObjectCommand({
          Bucket: bucket,
          Key: key,
          Range: `bytes=0-${Math.max(0, bytes - 1)}`,
        }),
      );
      if (!r.Body) return null;
      return (await r.Body.transformToByteArray()).slice(0, bytes);
    } catch {
      return null;
    }
  }

  /** Obyektni o'chirish (rad etilgan yuklash). Xato yutiladi — lifecycle qoidasi baribir tozalaydi. */
  async remove(bucket: string, key: string): Promise<void> {
    try {
      await this.clientFor(bucket).send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    } catch {
      /* best-effort */
    }
  }
}
