import { Injectable } from '@nestjs/common';
import type { MediaAsset, MediaAssetKind, MediaUsage, Prisma } from '@prisma/client';
import {
  UPLOAD_RULES,
  type StudioUploadComplete,
  type StudioUploadCreate,
  type StudioUploadKind,
  type StudioUploadTicket,
} from '@zornavo/shared';
import { randomUUID } from 'node:crypto';
import { AppConfig } from '../../config/app-config.service';
import { Errors } from '../../common/errors/app-exception';
import type { AuthUser } from '../../common/security/auth-user';
import { sanitizeFilename } from '../../media/upload-policy';
import { PrismaService } from '../../prisma/prisma.service';
import { StudioQueueService } from '../common/studio-queue.service';
import { StudioStorageService } from '../common/studio-storage.service';

const MB = 1024 * 1024;
/** Multipart qism hajmi (S3: min 5 MB, max 10 000 qism). Shundan katta audio/video multipart bilan yuklanadi. */
export const MULTIPART_PART_SIZE = 8 * MB;
const MAX_PARTS = 10_000;

type BucketKey = 'S3_BUCKET_ORIGINALS' | 'S3_BUCKET_UPLOADS' | 'S3_BUCKET_PRIVATE_LOCAL';
interface KindPolicy {
  usage: MediaUsage;
  assetKind: MediaAssetKind;
  bucket: BucketKey;
  /** Faqat artist/leybl a'zolari yuklay oladi (ariza hujjatlari — har qanday kirgan foydalanuvchi). */
  partnerOnly: boolean;
  /** Worker'da tekshiruv (magic bytes, ffprobe, rasm o'lchami). */
  validate: boolean;
}

/** Studio yuklash turi → media_assets qatori. Audio asl nusxasi — maxfiy "originals" bucket (CDN'ga chiqmaydi). */
export const KIND_POLICY: Record<StudioUploadKind, KindPolicy> = {
  audio: {
    usage: 'track_audio',
    assetKind: 'audio_original',
    bucket: 'S3_BUCKET_ORIGINALS',
    partnerOnly: true,
    validate: true,
  },
  cover: {
    usage: 'cover',
    assetKind: 'image_original',
    bucket: 'S3_BUCKET_UPLOADS',
    partnerOnly: true,
    validate: true,
  },
  avatar: {
    usage: 'avatar',
    assetKind: 'image_original',
    bucket: 'S3_BUCKET_UPLOADS',
    partnerOnly: true,
    validate: true,
  },
  banner: {
    usage: 'banner',
    assetKind: 'image_original',
    bucket: 'S3_BUCKET_UPLOADS',
    partnerOnly: true,
    validate: true,
  },
  document: {
    usage: 'application_document',
    assetKind: 'document',
    bucket: 'S3_BUCKET_PRIVATE_LOCAL',
    partnerOnly: false,
    validate: false,
  },
  lyrics: {
    usage: 'lyrics',
    assetKind: 'document',
    bucket: 'S3_BUCKET_UPLOADS',
    partnerOnly: true,
    validate: false,
  },
  // Klip asl fayli — maxfiy "originals" (worker HLS'ga aylantiradi), muqova kadri — oddiy rasm yuklamasi.
  video: {
    usage: 'video',
    assetKind: 'video_original',
    bucket: 'S3_BUCKET_ORIGINALS',
    partnerOnly: true,
    validate: true,
  },
  thumbnail: {
    usage: 'video_thumbnail',
    assetKind: 'image_original',
    bucket: 'S3_BUCKET_UPLOADS',
    partnerOnly: true,
    validate: true,
  },
  ringtone: {
    usage: 'ringtone',
    assetKind: 'audio_original',
    bucket: 'S3_BUCKET_ORIGINALS',
    partnerOnly: true,
    validate: true,
  },
};
/** Katta fayllar multipart bilan yuklanadi (audio va video). */
const MULTIPART_KINDS: ReadonlySet<StudioUploadKind> = new Set(['audio', 'video']);

const USAGE_TO_KIND = Object.fromEntries(
  Object.entries(KIND_POLICY).map(([k, v]) => [v.usage, k]),
) as Record<MediaUsage, StudioUploadKind | undefined>;

@Injectable()
export class StudioUploadsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StudioStorageService,
    private readonly queue: StudioQueueService,
    private readonly config: AppConfig,
  ) {}

  private async isPartner(userId: string): Promise<boolean> {
    const [a, l] = await Promise.all([
      this.prisma.artistMember.count({ where: { userId } }),
      this.prisma.labelMember.count({ where: { userId } }),
    ]);
    return a + l > 0;
  }

  /** `asStaff` — admin katalog endpointi (ruxsat guard'da tekshirilgan): artist/leybl a'zoligi talab qilinmaydi. */
  async create(
    user: AuthUser,
    body: StudioUploadCreate,
    opts: { asStaff?: boolean } = {},
  ): Promise<StudioUploadTicket> {
    const policy = KIND_POLICY[body.kind];
    const rule = UPLOAD_RULES[body.kind];
    if (policy.partnerOnly && !opts.asStaff && !(await this.isPartner(user.id)))
      throw Errors.forbidden("Faqat artist yoki leybl a'zolari yuklay oladi", 'PARTNER_REQUIRED');
    const contentType = body.contentType.toLowerCase().split(';')[0].trim();
    const ext = body.fileName.includes('.') ? body.fileName.split('.').pop()!.toLowerCase() : '';
    if (!rule.ext.includes(ext) || (contentType !== '' && !rule.mime.includes(contentType))) {
      throw Errors.badRequest('UNSUPPORTED_CONTENT_TYPE', "Fayl turi qo'llab-quvvatlanmaydi", {
        allowed: rule.ext,
      });
    }
    if (body.size > rule.maxBytes)
      throw Errors.badRequest('FILE_TOO_LARGE', 'Fayl hajmi juda katta', {
        maxBytes: rule.maxBytes,
      });
    const effectiveType = contentType || rule.mime.find(Boolean) || 'application/octet-stream';

    const id = randomUUID();
    const bucket = this.config.get(policy.bucket);
    const key = `studio/${body.kind}/${user.id}/${id}/${sanitizeFilename(body.fileName)}`;
    const ttl = this.config.get('UPLOAD_URL_TTL_SEC');
    const multipart = MULTIPART_KINDS.has(body.kind) && body.size > MULTIPART_PART_SIZE;
    const expiresAt = new Date(Date.now() + (multipart ? Math.max(ttl, 3600) : ttl) * 1000);

    let metadata: Prisma.InputJsonValue | undefined;
    let parts: { partNumber: number; url: string }[] | undefined;
    let partSize: number | undefined;
    if (multipart) {
      partSize = Math.max(MULTIPART_PART_SIZE, Math.ceil(body.size / MAX_PARTS));
      const partCount = Math.ceil(body.size / partSize);
      const multipartUploadId = await this.storage.createMultipart(bucket, key, effectiveType);
      const partTtl = Math.round((expiresAt.getTime() - Date.now()) / 1000);
      parts = await Promise.all(
        Array.from({ length: partCount }, async (_, i) => {
          const len = i === partCount - 1 ? body.size - partSize! * (partCount - 1) : partSize!;
          return {
            partNumber: i + 1,
            url: await this.storage.presignPart(
              bucket,
              key,
              multipartUploadId,
              i + 1,
              len,
              partTtl,
            ),
          };
        }),
      );
      metadata = { multipartUploadId, partSize, partCount };
    }

    await this.prisma.mediaAsset.create({
      data: {
        id,
        kind: policy.assetKind,
        usage: policy.usage,
        status: 'pending_upload',
        bucket,
        storageKey: key,
        mimeType: effectiveType,
        sizeBytes: BigInt(body.size),
        originalFilename: body.fileName.slice(0, 255),
        uploadedById: user.id,
        uploadExpiresAt: expiresAt,
        metadata,
      },
    });

    if (multipart)
      return {
        uploadId: id,
        mode: 'multipart',
        method: 'PUT',
        headers: {},
        partSize,
        parts,
        expiresAt: expiresAt.toISOString(),
      };
    const url = await this.storage.presignPut(bucket, key, effectiveType, body.size, ttl);
    return {
      uploadId: id,
      mode: 'single',
      url,
      method: 'PUT',
      headers: { 'Content-Type': effectiveType },
      expiresAt: expiresAt.toISOString(),
    };
  }

  private async own(user: AuthUser, id: string): Promise<MediaAsset> {
    const asset = await this.prisma.mediaAsset.findFirst({
      where: { id, uploadedById: user.id, deletedAt: null },
    });
    if (!asset || !USAGE_TO_KIND[asset.usage]) throw Errors.notFound('Fayl topilmadi');
    return asset;
  }

  async complete(user: AuthUser, id: string, body: StudioUploadComplete) {
    const asset = await this.own(user, id);
    if (asset.status !== 'pending_upload') return { uploadId: id, status: asset.status };
    if (asset.uploadExpiresAt && asset.uploadExpiresAt < new Date())
      throw Errors.badRequest('UPLOAD_EXPIRED', 'Yuklash muddati tugagan. Qaytadan yuklang');
    const meta = (asset.metadata ?? {}) as { multipartUploadId?: string; partCount?: number };
    if (meta.multipartUploadId) {
      const parts = [...(body.parts ?? [])].sort((a, b) => a.partNumber - b.partNumber);
      if (parts.length !== meta.partCount || parts.some((p, i) => p.partNumber !== i + 1)) {
        throw Errors.badRequest('UPLOAD_PARTS_INVALID', 'Barcha qismlar yuklanmagan', {
          expected: meta.partCount,
        });
      }
      try {
        await this.storage.completeMultipart(
          asset.bucket,
          asset.storageKey,
          meta.multipartUploadId,
          parts,
        );
      } catch {
        throw Errors.badRequest('UPLOAD_PARTS_INVALID', "Qismlarni birlashtirib bo'lmadi");
      }
    }
    const head = await this.storage.head(asset.bucket, asset.storageKey);
    if (!head) throw Errors.badRequest('UPLOAD_NOT_FOUND', 'Fayl hali yuklanmagan');
    if (asset.sizeBytes !== null && BigInt(head.size) !== asset.sizeBytes) {
      await this.prisma.mediaAsset.update({
        where: { id },
        data: { status: 'failed', errorMessage: 'size mismatch' },
      });
      throw Errors.badRequest('UPLOAD_SIZE_MISMATCH', 'Fayl hajmi mos emas');
    }
    await this.prisma.mediaAsset.update({
      where: { id },
      data: { status: 'uploaded', uploadExpiresAt: null },
    });
    const kind = USAGE_TO_KIND[asset.usage]!;
    if (KIND_POLICY[kind].validate) {
      await this.queue.media(
        { type: 'validate-upload', assetId: id, kind, requestedByUserId: user.id },
        `validate-${id}`,
      );
    }
    return { uploadId: id, status: 'uploaded' as const };
  }

  async get(user: AuthUser, id: string) {
    const asset = await this.own(user, id);
    return { uploadId: asset.id, status: asset.status };
  }

  async abort(user: AuthUser, id: string): Promise<void> {
    const asset = await this.own(user, id);
    if (asset.ownerEntityId) throw Errors.conflict('UPLOAD_IN_USE', 'Fayl ishlatilmoqda');
    const meta = (asset.metadata ?? {}) as { multipartUploadId?: string };
    if (asset.status === 'pending_upload' && meta.multipartUploadId) {
      await this.storage.abortMultipart(asset.bucket, asset.storageKey, meta.multipartUploadId);
    }
    await this.prisma.mediaAsset.update({
      where: { id },
      data: { status: 'deleted', deletedAt: new Date() },
    });
  }

  /**
   * Boshqa servislar uchun: foydalanuvchi yuklagan, yakunlangan va kerakli turdagi faylni tekshiradi.
   * `allowOwnedBy` — fayl allaqachon shu ob'ektga biriktirilgan bo'lsa ham qabul qilinadi (qayta saqlash).
   */
  async requireUploaded(
    tx: Prisma.TransactionClient,
    userId: string,
    id: string,
    kind: StudioUploadKind,
    allowOwnedBy?: { type: string; id: string },
  ): Promise<MediaAsset> {
    const asset = await tx.mediaAsset.findFirst({
      where: { id, deletedAt: null, usage: KIND_POLICY[kind].usage },
    });
    const ownedHere =
      asset &&
      allowOwnedBy &&
      asset.ownerEntityType === allowOwnedBy.type &&
      asset.ownerEntityId === allowOwnedBy.id;
    if (!asset || (asset.uploadedById !== userId && !ownedHere))
      throw Errors.badRequest('UPLOAD_NOT_FOUND', 'Yuklangan fayl topilmadi', {
        uploadId: id,
        kind,
      });
    if (!['uploaded', 'processing', 'ready'].includes(asset.status)) {
      throw Errors.badRequest('UPLOAD_NOT_COMPLETE', 'Fayl yuklanishi yakunlanmagan', {
        uploadId: id,
      });
    }
    if (asset.ownerEntityId && !ownedHere)
      throw Errors.conflict('UPLOAD_IN_USE', 'Fayl boshqa joyda ishlatilgan');
    return asset;
  }

  /** Jonli sahifadagi rasm faqat tayyor faylga almashadi — aks holda tinglovchi ochilmaydigan havolani ko'rardi. */
  async attachReadyImage(
    tx: Prisma.TransactionClient,
    userId: string,
    assetId: string,
    kind: 'cover' | 'avatar' | 'banner',
    own: { type: string; id: string },
  ) {
    const asset = await tx.mediaAsset.findFirst({ where: { id: assetId, uploadedById: userId } });
    if (asset?.status === 'failed') throw Errors.badRequest('INVALID_COVER_ASSET', 'Rasm yaroqsiz');
    const ready = await this.requireUploaded(tx, userId, assetId, kind, own);
    if (ready.status !== 'ready')
      throw Errors.conflict('COVER_NOT_READY', 'Rasm hali qayta ishlanmoqda');
    await this.attach(tx, [assetId], own);
  }

  /** Reliz yaratib bo'lmaganda: fayllar qayta ishlatilishi uchun o'chirilgan qoralamadan uziladi. */
  async detach(assetIds: string[]): Promise<void> {
    if (!assetIds.length) return;
    await this.prisma.mediaAsset.updateMany({
      where: { id: { in: assetIds } },
      data: { ownerEntityType: null, ownerEntityId: null },
    });
  }

  async attach(
    tx: Prisma.TransactionClient,
    assetIds: string[],
    owner: { type: string; id: string },
  ): Promise<void> {
    if (!assetIds.length) return;
    await tx.mediaAsset.updateMany({
      where: { id: { in: assetIds } },
      data: { ownerEntityType: owner.type, ownerEntityId: owner.id },
    });
  }

  /** Egasi/ruxsati bor foydalanuvchi uchun rasm havolasi: tayyor bo'lsa CDN, aks holda qisqa muddatli imzolangan GET. */
  async previewUrl(
    asset: { bucket: string; storageKey: string; status: string } | null | undefined,
  ): Promise<string | null> {
    if (!asset) return null;
    if (asset.bucket === this.config.get('S3_BUCKET_MEDIA'))
      return `${this.config.get('CDN_PUBLIC_URL').replace(/\/$/, '')}/${asset.storageKey}`;
    if (asset.bucket === this.config.get('S3_BUCKET_PRIVATE_LOCAL')) return null;
    return this.storage.presignGet(
      asset.bucket,
      asset.storageKey,
      this.config.get('MEDIA_URL_TTL_SEC'),
    );
  }
}
