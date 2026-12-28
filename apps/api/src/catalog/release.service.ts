import { Injectable } from '@nestjs/common';
import { Prisma, type ContentStatus } from '@prisma/client';
import { Errors } from '../common/errors/app-exception';
import type { AuthUser } from '../common/security/auth-user';
import { PolicyService } from '../policy/policy.service';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Reliz (albom/EP/singl) — moderatsiya va mavjudlik birligi. Trek — yozuv (recording): bir trek bir nechta
 * relizda bo'lishi mumkin (release_tracks). Qoidalar:
 *  - Trek statusi relizdan kelib chiqadi: reliz yuborilsa/tasdiqlansa/rad etilsa, unga kiruvchi va hali boshqa
 *    jonli relizda bo'lmagan treklar ham shu statusga o'tadi. Allaqachon e'lon qilingan trek (boshqa relizda)
 *    statusini saqlaydi — yangi reliz uni "qayta" moderatsiya qilmaydi.
 *  - Istisno: hech qaysi relizga kirmagan mustaqil singl-trek — o'zi moderatsiya birligi (submitStandaloneTrack).
 *  - ISRC jonli treklar orasida unikal (DB partial unique). Yuborishda to'qnashuv topilsa moderatsiya elementiga
 *    autoChecks.isrcConflict yoziladi (moderator hal qiladi); tasdiqlashda DB indeksi oxirgi himoya.
 *  - E'lon qilingan kontent tahriri to'g'ridan-to'g'ri emas, track_revisions/album_revisions orqali (tasdiqdan keyin).
 */
const LIVE: ContentStatus[] = ['scheduled', 'published'];
const OPEN_ITEM = ['pending', 'in_review', 'escalated', 'changes_requested'] as const;

export interface IsrcConflict {
  trackId: string;
  isrc: string;
  conflictingTrackIds: string[];
}

@Injectable()
export class ReleaseService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: PolicyService,
  ) {}

  /** Reliz treklari orasidagi ISRC to'qnashuvlari (boshqa jonli treklar bilan). */
  async findIsrcConflicts(
    trackIds: string[],
    tx: Prisma.TransactionClient = this.prisma,
  ): Promise<IsrcConflict[]> {
    const tracks = await tx.track.findMany({
      where: { id: { in: trackIds }, isrc: { not: null } },
      select: { id: true, isrc: true },
    });
    const out: IsrcConflict[] = [];
    for (const t of tracks) {
      const others = await tx.track.findMany({
        where: { isrc: t.isrc, id: { not: t.id }, deletedAt: null, status: { in: LIVE } },
        select: { id: true },
      });
      if (others.length)
        out.push({ trackId: t.id, isrc: t.isrc!, conflictingTrackIds: others.map((o) => o.id) });
    }
    return out;
  }

  /** Relizni moderatsiyaga yuborish (draft/rejected → in_review). */
  async submitRelease(
    user: AuthUser,
    albumId: string,
  ): Promise<{ moderationItemId: string; isrcConflicts: IsrcConflict[] }> {
    await this.policy.assertContent(user, 'album', albumId, 'edit');
    return this.prisma.$transaction(async (tx) => {
      const album = await tx.album.findFirst({
        where: { id: albumId, deletedAt: null },
        include: {
          releaseTracks: {
            include: {
              track: {
                select: {
                  id: true,
                  status: true,
                  durationMs: true,
                  deletedAt: true,
                  audio: { select: { status: true, deletedAt: true } },
                },
              },
            },
          },
        },
      });
      if (!album) throw Errors.notFound('Reliz topilmadi');
      if (album.status !== 'draft' && album.status !== 'rejected') {
        throw Errors.conflict(
          'RELEASE_NOT_EDITABLE',
          'Reliz faqat qoralama yoki rad etilgan holatda yuboriladi',
        );
      }
      const tracks = album.releaseTracks.map((rt) => rt.track).filter((t) => !t.deletedAt);
      if (!tracks.length) throw Errors.badRequest('RELEASE_EMPTY', "Relizda trek yo'q");
      // Trek tayyor: e'lon qilingan, yoki audio qayta ishlangan (durationMs > 0), yoki asl audio yuklangan —
      // transkodlash (media-processing navbati) moderatsiya bilan parallel ketadi.
      const audioUploaded = (t: (typeof tracks)[number]) =>
        Boolean(
          t.audio &&
          !t.audio.deletedAt &&
          ['uploaded', 'processing', 'ready'].includes(t.audio.status),
        );
      const notReady = tracks
        .filter((t) => !LIVE.includes(t.status) && t.durationMs <= 0 && !audioUploaded(t))
        .map((t) => t.id);
      if (notReady.length)
        throw Errors.badRequest('TRACKS_NOT_READY', 'Audio hali qayta ishlanmagan', {
          trackIds: notReady,
        });

      const conflicts = await this.findIsrcConflicts(
        tracks.map((t) => t.id),
        tx,
      );
      const pendingTrackIds = tracks.filter((t) => !LIVE.includes(t.status)).map((t) => t.id);
      await tx.album.update({
        where: { id: albumId },
        data: { status: 'in_review', submittedAt: new Date() },
      });
      await tx.track.updateMany({
        where: { id: { in: pendingTrackIds } },
        data: { status: 'in_review', submittedAt: new Date() },
      });

      const autoChecks = {
        isrcConflict: conflicts.length ? conflicts : null,
      } as Prisma.InputJsonValue;
      const existing = await tx.moderationItem.findFirst({
        where: { targetType: 'album', targetId: albumId, status: { in: [...OPEN_ITEM] } },
        select: { id: true, revision: true },
      });
      const item = existing
        ? await tx.moderationItem.update({
            where: { id: existing.id },
            data: {
              status: 'pending',
              revision: existing.revision + 1,
              autoChecks,
              submittedById: user.id,
              priority: conflicts.length ? 10 : 0,
            },
          })
        : await tx.moderationItem.create({
            data: {
              targetType: 'album',
              targetId: albumId,
              autoChecks,
              priority: conflicts.length ? 10 : 0,
              submittedById: user.id,
              artistId: album.ownerArtistId,
              labelId: album.ownerLabelId,
              snapshot: { title: album.title, type: album.type, trackIds: tracks.map((t) => t.id) },
            },
          });
      return { moderationItemId: item.id, isrcConflicts: conflicts };
    });
  }

  /**
   * Moderator tasdiqlaydi: reliz va uning in_review treklari → scheduled (releaseAt kelajakda) yoki published.
   * ISRC jonli unikalligi DB'da tekshiriladi: to'qnashuv bo'lsa 409 ISRC_CONFLICT, hech narsa o'zgarmaydi.
   */
  async approveRelease(
    moderatorId: string,
    albumId: string,
    note?: string,
  ): Promise<ContentStatus> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const album = await tx.album.findFirst({
          where: { id: albumId, deletedAt: null, status: 'in_review' },
        });
        if (!album) throw Errors.notFound("Ko'rib chiqilayotgan reliz topilmadi");
        // Audio hali qayta ishlanmagan (yoki xato bergan) trek e'lon qilinmaydi — tinglab bo'lmaydigan reliz chiqmasin.
        const notReady = await tx.track.count({
          where: {
            releaseTracks: { some: { albumId } },
            status: 'in_review',
            deletedAt: null,
            OR: [{ durationMs: { lte: 0 } }, { audio: { is: { status: { not: 'ready' } } } }],
          },
        });
        if (notReady) throw Errors.conflict('AUDIO_NOT_READY', 'Audio hali tayyor emas');
        const now = new Date();
        const status: ContentStatus =
          album.releaseAt && album.releaseAt > now ? 'scheduled' : 'published';
        await tx.album.update({
          where: { id: albumId },
          data: { status, publishedAt: album.publishedAt ?? now },
        });
        await tx.track.updateMany({
          where: { releaseTracks: { some: { albumId } }, status: 'in_review', deletedAt: null },
          data: { status, publishedAt: now },
        });
        // Qoralama trekka studiyada yozilgan matn reliz bilan birga moderatsiyadan o'tadi (studio `saveLyrics`):
        // reliz tasdiqlansa — matn ham e'lon qilinadi. Avval matn `draft`da qolib, tinglovchiga 404 qaytardi.
        await tx.lyrics.updateMany({
          where: {
            track: { releaseTracks: { some: { albumId } } },
            status: { in: ['draft', 'in_review'] },
            deletedAt: null,
          },
          data: { status: 'published' },
        });
        await this.resolveItem(tx, albumId, moderatorId, 'approve', 'approved', note);
        return status;
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw Errors.conflict(
          'ISRC_CONFLICT',
          "ISRC boshqa jonli trekda band — avval to'qnashuvni hal qiling",
        );
      }
      throw err;
    }
  }

  /** Rad etish: reliz → rejected; faqat shu reliz tufayli in_review bo'lgan treklar ham rejected. */
  async rejectRelease(
    moderatorId: string,
    albumId: string,
    reasonId?: string,
    note?: string,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const album = await tx.album.findFirst({
        where: { id: albumId, deletedAt: null, status: 'in_review' },
      });
      if (!album) throw Errors.notFound("Ko'rib chiqilayotgan reliz topilmadi");
      await tx.album.update({ where: { id: albumId }, data: { status: 'rejected' } });
      await tx.track.updateMany({
        where: {
          releaseTracks: { some: { albumId } },
          status: 'in_review',
          // Boshqa relizda ham ko'rib chiqilayotgan trek o'sha reliz qarorini kutadi.
          NOT: {
            releaseTracks: { some: { albumId: { not: albumId }, album: { status: 'in_review' } } },
          },
        },
        data: { status: 'rejected' },
      });
      await this.resolveItem(tx, albumId, moderatorId, 'reject', 'rejected', note, reasonId);
    });
  }

  /** Hech qaysi relizga kirmagan mustaqil trekni moderatsiyaga yuborish (istisno holat). */
  async submitStandaloneTrack(
    user: AuthUser,
    trackId: string,
  ): Promise<{ moderationItemId: string; isrcConflicts: IsrcConflict[] }> {
    await this.policy.assertContent(user, 'track', trackId, 'edit');
    return this.prisma.$transaction(async (tx) => {
      const track = await tx.track.findFirst({
        where: { id: trackId, deletedAt: null },
        include: { _count: { select: { releaseTracks: true } } },
      });
      if (!track) throw Errors.notFound('Trek topilmadi');
      if (track._count.releaseTracks > 0) {
        throw Errors.conflict('TRACK_IN_RELEASE', 'Trek relizga kiritilgan — relizni yuboring');
      }
      if (track.status !== 'draft' && track.status !== 'rejected')
        throw Errors.conflict('TRACK_NOT_EDITABLE', 'Trek holati yuborishga mos emas');
      if (track.durationMs <= 0)
        throw Errors.badRequest('TRACKS_NOT_READY', 'Audio hali qayta ishlanmagan', {
          trackIds: [trackId],
        });
      const conflicts = await this.findIsrcConflicts([trackId], tx);
      await tx.track.update({ where: { id: trackId }, data: { status: 'in_review' } });
      const item = await tx.moderationItem.create({
        data: {
          targetType: 'track',
          targetId: trackId,
          autoChecks: {
            isrcConflict: conflicts.length ? conflicts : null,
          } as Prisma.InputJsonValue,
          priority: conflicts.length ? 10 : 0,
          submittedById: user.id,
          artistId: track.ownerArtistId,
          labelId: track.ownerLabelId,
        },
      });
      return { moderationItemId: item.id, isrcConflicts: conflicts };
    });
  }

  private async resolveItem(
    tx: Prisma.TransactionClient,
    albumId: string,
    moderatorId: string,
    action: 'approve' | 'reject',
    toStatus: 'approved' | 'rejected',
    note?: string,
    reasonId?: string,
  ) {
    const item = await tx.moderationItem.findFirst({
      where: { targetType: 'album', targetId: albumId, status: { in: [...OPEN_ITEM] } },
    });
    if (!item) return;
    await tx.moderationItem.update({
      where: { id: item.id },
      data: { status: toStatus, resolvedAt: new Date() },
    });
    await tx.moderationDecision.create({
      data: {
        itemId: item.id,
        moderatorId,
        action,
        fromStatus: item.status,
        toStatus,
        note,
        reasonId,
      },
    });
  }
}
