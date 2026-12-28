import { Injectable, Logger } from '@nestjs/common';
import type {
  AdminArtistCreate,
  ReleaseSubmitResult,
  StudioTrackInput,
  adminReleaseCreateSchema,
} from '@zornavo/shared';
import type { FastifyRequest } from 'fastify';
import type { z } from 'zod';
import { AuditService } from '../../audit/audit.service';
import { Errors } from '../../common/errors/app-exception';
import type { AuthUser } from '../../common/security/auth-user';
import { PrismaService } from '../../prisma/prisma.service';
import { StudioReleasesService } from '../../studio/releases/studio-releases.service';
import { StudioUploadsService } from '../../studio/uploads/studio-uploads.service';
import { slugify } from '../common/admin-view.util';
import { JobQueueService } from '../common/job-queue.service';

type ReleaseBody = z.output<typeof adminReleaseCreateSchema>;

/** Tanlangan kunning 00:00 i (Toshkent, UTC+5) hali kelmagan bo'lsa — rejalashtirish vaqti, aks holda null. */
export function scheduledAt(releaseDate: string | null, now = new Date()): string | null {
  if (!releaseDate) return null;
  const at = `${releaseDate}T00:00:00+05:00`;
  return new Date(at) > now ? at : null;
}

/** Admin reliz yuklashi: studiya relizi bilan bir xil qoidalar (`StudioReleasesService`), lekin bitta so'rovda. */
@Injectable()
export class CatalogReleasesService {
  private readonly logger = new Logger(CatalogReleasesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly releases: StudioReleasesService,
    private readonly uploads: StudioUploadsService,
    private readonly audit: AuditService,
    private readonly jobs: JobQueueService,
  ) {}

  /** Yangi artist sahifasi: tasdiqlanmagan va `isClaimable` — haqiqiy artist keyin o'z sahifasini so'rab olishi mumkin. */
  async createArtist(body: AdminArtistCreate, user: AuthUser) {
    const same = await this.prisma.artist.findFirst({
      where: { deletedAt: null, name: { equals: body.name, mode: 'insensitive' } },
      select: { id: true },
    });
    if (same) throw Errors.conflict('ARTIST_EXISTS', 'Bu nomli artist katalogda bor');
    const artist = await this.prisma.artist.create({
      data: {
        name: body.name,
        slug: `${slugify(body.name)}-${Date.now().toString(36)}`,
        city: body.city || null,
        status: 'active',
        // AI artist sahifasiga hech kim da'vo qila olmaydi.
        isClaimable: !body.ai,
        isAi: body.ai ?? false,
      },
      select: { id: true, name: true },
    });
    await this.audit.log({
      actorUserId: user.id,
      action: 'catalog.artist.create',
      entityType: 'artist',
      entityId: artist.id,
      meta: { name: artist.name, ...(body.ai ? { ai: true } : {}) },
    });
    await this.jobs.searchIndex({
      op: 'upsert',
      entityType: 'artist',
      entityIds: [artist.id],
      reason: 'admin-create',
    });
    return artist;
  }

  async createRelease(
    body: ReleaseBody,
    user: AuthUser,
    req: FastifyRequest,
  ): Promise<ReleaseSubmitResult> {
    const artist = await this.prisma.artist.findFirst({
      where: { id: body.artistId, deletedAt: null },
      select: { name: true },
    });
    if (!artist) throw Errors.notFound('Artist topilmadi');
    const assetIds = [body.coverUploadId, ...body.tracks.map((t) => t.audioUploadId)];
    if (new Set(assetIds).size !== assetIds.length)
      throw Errors.badRequest('DUPLICATE_UPLOAD', "Bitta fayl ikki marta ko'rsatilgan");
    const aiAudio = body.tracks.filter((t) => t.ai).map((t) => t.audioUploadId);
    const tracks: StudioTrackInput[] = body.tracks.map(({ ai: _ai, ...t }) => {
      const credits = t.credits ?? [];
      return {
        ...t,
        language: body.language,
        credits: credits.some((c) => c.role === 'performer')
          ? credits
          : [
              { role: 'performer' as const, name: artist.name, artistId: body.artistId },
              ...credits,
            ],
      };
    });
    const draft = await this.releases.create(
      user,
      {
        type: body.type,
        title: body.title,
        primaryArtistId: body.artistId,
        publisherLabelId: null,
      },
      req,
    );
    try {
      await this.releases.update(
        user,
        draft.id,
        {
          genreId: body.genreId,
          language: body.language,
          coverUploadId: body.coverUploadId,
          releaseDate:
            body.releaseDate ?? new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10),
          releaseAt: scheduledAt(body.releaseDate),
          copyrightLine: body.copyrightLine || null,
          upc: body.upc ?? null,
          tracks,
        },
        req,
      );
      if (aiAudio.length)
        await this.prisma.track.updateMany({
          where: { audioAssetId: { in: aiAudio }, releaseTracks: { some: { albumId: draft.id } } },
          data: { isAi: true },
        });
      const res = await this.releases.submit(user, draft.id, req);
      await this.audit.log({
        actorUserId: user.id,
        action: 'catalog.release.create',
        entityType: 'album',
        entityId: draft.id,
        meta: { artistId: body.artistId, tracks: tracks.length, rightsConfirmed: true },
      });
      return res;
    } catch (err) {
      await this.discard(draft.id, assetIds, user, req);
      throw err;
    }
  }

  /** Yaratilmagan relizning qoralamasi qolib ketmaydi; fayllar qayta urinish uchun bo'shatiladi. */
  private async discard(
    albumId: string,
    assetIds: string[],
    user: AuthUser,
    req: FastifyRequest,
  ): Promise<void> {
    try {
      const album = await this.prisma.album.findUnique({
        where: { id: albumId },
        select: { status: true },
      });
      // Yuborilgan (in_review) reliz o'chirilmaydi: xato yuborilgandan keyingi qadamda bo'lgan (masalan navbat).
      if (album?.status !== 'draft') return;
      await this.releases.remove(user, albumId, req);
      await this.uploads.detach(assetIds);
    } catch (e) {
      this.logger.error(`qoralamani tozalab bo'lmadi: ${albumId}`, (e as Error).stack);
    }
  }
}
