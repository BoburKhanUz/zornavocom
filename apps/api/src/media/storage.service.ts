import { HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Injectable } from '@nestjs/common';
import { AppConfig } from '../config/app-config.service';

/** R2/S3 (lokal: MinIO) bilan ishlash: imzolangan yuklash havolalari va obyekt metama'lumoti. */
@Injectable()
export class StorageService {
  private readonly client: S3Client;

  constructor(private readonly config: AppConfig) {
    this.client = new S3Client({
      endpoint: config.get('S3_ENDPOINT'),
      region: config.get('S3_REGION'),
      forcePathStyle: config.get('S3_FORCE_PATH_STYLE'),
      credentials: { accessKeyId: config.get('S3_ACCESS_KEY_ID'), secretAccessKey: config.get('S3_SECRET_ACCESS_KEY') },
    });
  }

  /** PUT havolasi: Content-Type va Content-Length imzoga kiritiladi — boshqa tur yoki hajm rad etiladi. */
  async presignPut(bucket: string, key: string, contentType: string, contentLength: number, ttlSec: number): Promise<string> {
    const cmd = new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: contentType, ContentLength: contentLength });
    return getSignedUrl(this.client, cmd, { expiresIn: ttlSec, signableHeaders: new Set(['content-type', 'content-length']) });
  }

  async head(bucket: string, key: string): Promise<{ size: number; contentType?: string } | null> {
    try {
      const r = await this.client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
      return { size: Number(r.ContentLength ?? 0), contentType: r.ContentType };
    } catch {
      return null;
    }
  }
}
