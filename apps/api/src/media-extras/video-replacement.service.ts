import { Injectable } from '@nestjs/common';
import type { ContentStatus, ModerationItem, Prisma } from '@prisma/client';
import { Errors } from '../common/errors/app-exception';
import type { AuthUser } from '../common/security/auth-user';
import { PrismaService } from '../prisma/prisma.service';
import { StudioUploadsService } from '../studio/uploads/studio-uploads.service';
import {
  dropReplacement,
  lockVideo,
  pendingReplacement,
  publishReadyVideos,
  settleReplacement,
  switchVideoFile,
  writeReplacement,
} from './video-lifecycle';

const REPLACEABLE: Record<'studio' | 'admin', ContentStatus[]> = {
  studio: ['draft', 'rejected', 'scheduled', 'published'],
  // `in_review` — moderator ko'rayotgan fayl uning ostidan almashtirilmaydi.
  admin: ['draft', 'rejected', 'scheduled', 'published', 'taken_down'],
};

export interface ReplaceResult {
  previousAssetId: string | null;
  moderationItemId: string | null;
  /** Yangi fayl darhol o'tdimi (ijro etiladigan eski fayl yo'q edi yoki yangisi allaqachon tayyor). */
  switched: boolean;
}

/** Moderatsiya elementi klipning o'zi emas, yangi fayli haqidami? */
export function replacementAssetOf(item: { targetType: string; snapshot: unknown }): string | null {
  if (item.targetType !== 'video') return null;
  const id = (item.snapshot as { replacementAssetId?: unknown } | null)?.replacementAssetId;
  return typeof id === 'string' ? id : null;
}

/**
 * Yuklangan klip faylini almashtirish (studio va admin). Ruxsat va audit — chaqiruvchida.
 * - Eski fayl ijro etiladigan bo'lsa — yangisi tayyor bo'lguncha qoladi (`video-lifecycle.ts`).
 * - Studio tasdiqlangan klipni (`published`/`scheduled`) almashtirsa — yangi fayl alohida moderatsiyadan o'tadi;
 *   qoralama/rad etilgan klip baribir yuborilganda tekshiriladi.
 */
@Injectable()
export class VideoReplacementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly uploads: StudioUploadsService,
  ) {}

  async replace(
    user: AuthUser,
    videoId: string,
    uploadId: string,
    origin: 'studio' | 'admin',
  ): Promise<ReplaceResult> {
    return this.prisma.$transaction(async (tx) => {
      await lockVideo(tx, videoId);
      const v = await tx.video.findFirst({
        where: { id: videoId, deletedAt: null },
        include: {
          original: { select: { status: true, deletedAt: true, originalFilename: true } },
        },
      });
      if (!v) throw Errors.notFound('Video topilmadi');
      if (v.source !== 'upload')
        throw Errors.badRequest(
          'VIDEO_FILE_NOT_REPLACEABLE',
          "YouTube videosining faylini almashtirib bo'lmaydi",
        );
      if (!REPLACEABLE[origin].includes(v.status))
        throw Errors.conflict('VIDEO_NOT_EDITABLE', "Videoni hozir o'zgartirib bo'lmaydi");
      const asset = await this.uploads.requireUploaded(tx, user.id, uploadId, 'video');
      if (await tx.video.count({ where: { originalAssetId: asset.id } }))
        throw Errors.conflict('UPLOAD_IN_USE', 'Fayl boshqa joyda ishlatilgan');

      const pending = pendingReplacement(v.metadata);
      if (pending?.assetId) {
        // Moderator ko'rayotgan fayl studio tomonidan almashtirilmaydi (ko'rilmagan fayl tasdiqlanib qolmasin).
        if (origin === 'studio' && !pending.approved)
          throw Errors.conflict(
            'VIDEO_REPLACEMENT_PENDING',
            'Avvalgi yangi fayl hali moderatsiyada',
          );
        await dropReplacement(tx, v, pending, 'rejected');
      }
      await this.uploads.attach(tx, [asset.id], { type: 'video', id: v.id });

      const needsModeration =
        origin === 'studio' && (v.status === 'published' || v.status === 'scheduled');
      const playable = v.original?.status === 'ready' && !v.original.deletedAt;
      const result = { previousAssetId: v.originalAssetId, moderationItemId: null };
      if (!needsModeration && !playable) {
        await switchVideoFile(tx, v.id, asset.id);
        await publishReadyVideos(tx, asset.id);
        return { ...result, switched: true };
      }

      let moderationItemId: string | null = null;
      if (needsModeration) {
        const autoChecks = (asset.metadata as { autoChecks?: Prisma.InputJsonValue } | null)
          ?.autoChecks;
        const data = {
          submittedById: user.id,
          artistId: v.ownerArtistId,
          labelId: v.ownerLabelId,
          snapshot: {
            title: v.title,
            type: v.type,
            source: v.source,
            replacementAssetId: asset.id,
            fileName: asset.originalFilename,
            previousFileName: v.original?.originalFilename ?? null,
          },
          autoChecks: autoChecks ? { media: autoChecks } : {},
        };
        // Bitta ob'ektga bitta ochiq element (DB indeksi): eski `changes_requested` bo'lsa — o'sha qayta ochiladi.
        const open = await tx.moderationItem.findFirst({
          where: {
            targetType: 'video',
            targetId: v.id,
            status: { in: ['pending', 'in_review', 'escalated', 'changes_requested'] },
          },
        });
        const item = open
          ? await tx.moderationItem.update({
              where: { id: open.id },
              data: { ...data, status: 'pending', revision: open.revision + 1 },
            })
          : await tx.moderationItem.create({
              data: { ...data, targetType: 'video', targetId: v.id },
            });
        moderationItemId = item.id;
      }
      await tx.video.update({
        where: { id: v.id },
        data: {
          metadata: writeReplacement(v.metadata, {
            assetId: asset.id,
            fileName: asset.originalFilename,
            requestedAt: new Date().toISOString(),
            origin,
            approved: !needsModeration,
            moderationItemId,
          }),
        },
      });
      const settled = await settleReplacement(tx, v.id);
      return { ...result, moderationItemId, switched: settled === 'switched' };
    });
  }

  /**
   * Moderator qarori (yangi fayl): tasdiq — tayyor bo'lsa darhol, aks holda tayyor bo'lgach almashadi; aks holda eski
   * fayl qoladi. Klipning o'z holati o'zgarmaydi. `resolve` — elementni yopish (moderatsiya xizmati).
   */
  async decide(
    tx: Prisma.TransactionClient,
    item: ModerationItem,
    approve: boolean,
    resolve: () => Promise<void>,
  ): Promise<string> {
    await lockVideo(tx, item.targetId);
    const v = await tx.video.findFirst({ where: { id: item.targetId, deletedAt: null } });
    if (!v) throw Errors.notFound('Video topilmadi');
    const r = pendingReplacement(v.metadata);
    if (!r || r.moderationItemId !== item.id || r.assetId !== replacementAssetOf(item))
      throw Errors.conflict('MODERATION_NOT_OPEN', 'Element allaqachon hal qilingan');
    await resolve();
    if (!approve) {
      await dropReplacement(tx, v, r, 'rejected');
      return 'rejected';
    }
    await tx.video.update({
      where: { id: v.id },
      data: { metadata: writeReplacement(v.metadata, { ...r, approved: true }) },
    });
    const settled = await settleReplacement(tx, v.id);
    if (settled === 'switched') await publishReadyVideos(tx, r.assetId!);
    return v.status;
  }
}
