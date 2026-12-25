import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { WorkerConfig } from '../config/worker-config.service';

export interface PutOptions {
  contentType: string;
  cacheControl?: string;
  contentDisposition?: string;
  metadata?: Record<string, string>;
}

/** Ommaviy CDN orqali beriladigan o'zgarmas fayllar (HLS segmentlar, rasm variantlari — kalitda versiya bor). */
export const CACHE_IMMUTABLE = 'public, max-age=31536000, immutable';
/** Playlist'lar: qisqa kesh (qayta transkodlashda yangilanadi). */
export const CACHE_PLAYLIST = 'public, max-age=60, stale-while-revalidate=300';
/** Maxfiy fayllar (eksport, PDF) — hech qayerda keshlanmaydi. */
export const CACHE_PRIVATE = 'private, no-store';

/**
 * S3/R2 (lokal: MinIO) bilan ishlash. API'dagi StorageService kabi ikki mijoz: ommaviy media va maxfiy hujjatlar
 * (`S3_BUCKET_PRIVATE_LOCAL`, alohida endpoint/kalitlar); qaysi mijoz — bucket nomidan.
 */
@Injectable()
export class StorageService {
  private readonly client: S3Client;
  private readonly privateClient: S3Client;
  readonly buckets: { originals: string; media: string; uploads: string; private: string };

  constructor(config: WorkerConfig) {
    this.client = new S3Client({
      endpoint: config.get('S3_ENDPOINT'),
      region: config.get('S3_REGION'),
      forcePathStyle: config.get('S3_FORCE_PATH_STYLE'),
      credentials: {
        accessKeyId: config.get('S3_ACCESS_KEY_ID'),
        secretAccessKey: config.get('S3_SECRET_ACCESS_KEY'),
      },
    });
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
    this.buckets = {
      originals: config.get('S3_BUCKET_ORIGINALS'),
      media: config.get('S3_BUCKET_MEDIA'),
      uploads: config.get('S3_BUCKET_UPLOADS'),
      private: config.get('S3_BUCKET_PRIVATE_LOCAL'),
    };
  }

  private clientFor(bucket: string): S3Client {
    return bucket === this.buckets.private ? this.privateClient : this.client;
  }

  async head(bucket: string, key: string): Promise<{ size: number; contentType?: string } | null> {
    try {
      const r = await this.clientFor(bucket).send(
        new HeadObjectCommand({ Bucket: bucket, Key: key }),
      );
      return { size: Number(r.ContentLength ?? 0), contentType: r.ContentType };
    } catch (err) {
      const status = (err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
      if (
        status === 404 ||
        (err as Error).name === 'NotFound' ||
        (err as Error).name === 'NoSuchKey'
      )
        return null;
      throw err;
    }
  }

  /** Obyektni faylga yuklab olish (oqim, xotiraga to'liq o'qilmaydi). `maxBytes` dan katta bo'lsa xato. */
  async download(bucket: string, key: string, path: string, maxBytes?: number): Promise<number> {
    return (await this.downloadHashed(bucket, key, path, maxBytes, null)).size;
  }

  /**
   * Yuklab olish + SHA-256 oqim davomida (faylni qayta o'qimasdan): skan natijasi keshi va arxiv checksum'i uchun.
   * `algorithm: null` — xeshsiz.
   */
  async downloadHashed(
    bucket: string,
    key: string,
    path: string,
    maxBytes?: number,
    algorithm: 'sha256' | null = 'sha256',
  ): Promise<{ size: number; sha256: string }> {
    const r = await this.clientFor(bucket).send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    const size = Number(r.ContentLength ?? 0);
    if (maxBytes && size > maxBytes) throw new Error(`obyekt juda katta: ${size} > ${maxBytes}`);
    const hash = algorithm ? createHash(algorithm) : null;
    const tap = new Transform({
      transform(chunk: Buffer, _enc, cb) {
        hash?.update(chunk);
        cb(null, chunk);
      },
    });
    await pipeline(r.Body as Readable, tap, createWriteStream(path));
    return { size: (await stat(path)).size, sha256: hash ? hash.digest('hex') : '' };
  }

  async getBuffer(bucket: string, key: string): Promise<Buffer> {
    const r = await this.clientFor(bucket).send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    return Buffer.from(
      await (r.Body as { transformToByteArray(): Promise<Uint8Array> }).transformToByteArray(),
    );
  }

  async uploadFile(bucket: string, key: string, path: string, opts: PutOptions): Promise<void> {
    const { size } = await stat(path);
    await this.clientFor(bucket).send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: createReadStream(path),
        ContentLength: size,
        ContentType: opts.contentType,
        CacheControl: opts.cacheControl,
        ContentDisposition: opts.contentDisposition,
        Metadata: opts.metadata,
      }),
    );
  }

  async putBuffer(
    bucket: string,
    key: string,
    body: Buffer | string,
    opts: PutOptions,
  ): Promise<void> {
    await this.clientFor(bucket).send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: body,
        ContentType: opts.contentType,
        CacheControl: opts.cacheControl,
        ContentDisposition: opts.contentDisposition,
        Metadata: opts.metadata,
      }),
    );
  }

  async delete(bucket: string, key: string): Promise<void> {
    await this.clientFor(bucket).send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
  }

  /** Prefiks ostidagi barcha obyektlar (sahifalab). */
  async *list(
    bucket: string,
    prefix: string,
  ): AsyncGenerator<{ key: string; size: number; lastModified?: Date }> {
    let token: string | undefined;
    do {
      const r = await this.clientFor(bucket).send(
        new ListObjectsV2Command({
          Bucket: bucket,
          Prefix: prefix,
          ContinuationToken: token,
          MaxKeys: 1000,
        }),
      );
      for (const o of r.Contents ?? [])
        if (o.Key) yield { key: o.Key, size: Number(o.Size ?? 0), lastModified: o.LastModified };
      token = r.IsTruncated ? r.NextContinuationToken : undefined;
    } while (token);
  }

  async deletePrefix(bucket: string, prefix: string): Promise<number> {
    if (!prefix || prefix === '/') throw new Error("bo'sh prefiksni o'chirish taqiqlangan");
    let batch: string[] = [];
    let total = 0;
    const flush = async () => {
      if (!batch.length) return;
      await this.clientFor(bucket).send(
        new DeleteObjectsCommand({
          Bucket: bucket,
          Delete: { Objects: batch.map((Key) => ({ Key })), Quiet: true },
        }),
      );
      total += batch.length;
      batch = [];
    };
    for await (const o of this.list(bucket, prefix)) {
      batch.push(o.key);
      if (batch.length >= 1000) await flush();
    }
    await flush();
    return total;
  }

  /** Qisqa muddatli imzolangan GET havola (maxfiy bucket'dagi eksport arxivi). */
  async presignGet(
    bucket: string,
    key: string,
    ttlSec: number,
    downloadName?: string,
  ): Promise<string> {
    const cmd = new GetObjectCommand({
      Bucket: bucket,
      Key: key,
      ...(downloadName
        ? {
            ResponseContentDisposition: `attachment; filename="${downloadName.replace(/[^\w.-]/g, '_')}"`,
          }
        : {}),
    });
    return getSignedUrl(this.clientFor(bucket), cmd, {
      expiresIn: Math.min(ttlSec, 7 * 24 * 3600),
    });
  }
}
