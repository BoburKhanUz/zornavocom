import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Injectable } from '@nestjs/common';
import { AppConfig } from '../../config/app-config.service';

/**
 * Studio yuklashlari uchun S3/R2 amallari: bitta PUT, multipart (katta audio), HEAD, qisqa muddatli GET.
 * Maxfiy bucket (S3_BUCKET_PRIVATE_LOCAL) alohida endpoint/kalitlar bilan (MediaModule StorageService bilan bir xil qoida).
 */
@Injectable()
export class StudioStorageService {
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

  presignPut(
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

  async createMultipart(bucket: string, key: string, contentType: string): Promise<string> {
    const r = await this.clientFor(bucket).send(
      new CreateMultipartUploadCommand({ Bucket: bucket, Key: key, ContentType: contentType }),
    );
    if (!r.UploadId) throw new Error('multipart: UploadId qaytmadi');
    return r.UploadId;
  }

  presignPart(
    bucket: string,
    key: string,
    uploadId: string,
    partNumber: number,
    contentLength: number,
    ttlSec: number,
  ): Promise<string> {
    const cmd = new UploadPartCommand({
      Bucket: bucket,
      Key: key,
      UploadId: uploadId,
      PartNumber: partNumber,
      ContentLength: contentLength,
    });
    return getSignedUrl(this.clientFor(bucket), cmd, {
      expiresIn: ttlSec,
      signableHeaders: new Set(['content-length']),
    });
  }

  async completeMultipart(
    bucket: string,
    key: string,
    uploadId: string,
    parts: { partNumber: number; etag: string }[],
  ): Promise<void> {
    await this.clientFor(bucket).send(
      new CompleteMultipartUploadCommand({
        Bucket: bucket,
        Key: key,
        UploadId: uploadId,
        MultipartUpload: { Parts: parts.map((p) => ({ PartNumber: p.partNumber, ETag: p.etag })) },
      }),
    );
  }

  async abortMultipart(bucket: string, key: string, uploadId: string): Promise<void> {
    await this.clientFor(bucket)
      .send(new AbortMultipartUploadCommand({ Bucket: bucket, Key: key, UploadId: uploadId }))
      .catch(() => undefined);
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

  /** Qisqa muddatli yuklab olish havolasi (faqat egasi/ruxsati borga; maxfiy hujjatlar CDN orqali berilmaydi). */
  presignGet(bucket: string, key: string, ttlSec: number, downloadName?: string): Promise<string> {
    const cmd = new GetObjectCommand({
      Bucket: bucket,
      Key: key,
      ...(downloadName
        ? {
            ResponseContentDisposition: `attachment; filename="${downloadName.replace(/[^\w.-]+/g, '_')}"`,
          }
        : {}),
    });
    return getSignedUrl(this.clientFor(bucket), cmd, { expiresIn: ttlSec });
  }
}
