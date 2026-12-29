import { Injectable } from '@nestjs/common';
import { Prisma, type ContentStatus, type RightsHolderType } from '@prisma/client';
import type {
  AvailabilityUpdate,
  LyricsUpdate,
  ReleaseCreate,
  ReleaseDetail,
  ReleaseSubmitResult,
  ReleaseSummary,
  ReleaseUpdate,
  RightsSplitsUpdate,
  StudioTrackInput,
  OqimActivity,
} from '@zornavo/shared';
import type { FastifyRequest } from 'fastify';
import { randomBytes } from 'node:crypto';
import { AuditService } from '../../audit/audit.service';
import { ReleaseService } from '../../catalog/release.service';
import { Errors } from '../../common/errors/app-exception';
import { requestMeta } from '../../common/http/request-meta';
import { CatalogInvalidationService } from '../../discovery/common/catalog-invalidation.service';
import { isStaff, type AuthUser } from '../../common/security/auth-user';
import { PolicyService } from '../../policy/policy.service';
import { PrismaService } from '../../prisma/prisma.service';
import { StudioQueueService } from '../common/studio-queue.service';
import { StudioUploadsService } from '../uploads/studio-uploads.service';
import { parseLrc } from './lrc';

export const LIVE: ContentStatus[] = ['scheduled', 'published'];
const EDITABLE: ContentStatus[] = ['draft', 'rejected'];
const OPEN_ITEM = ['pending', 'in_review', 'escalated', 'changes_requested'] as const;

const TRACK_INCLUDE = {
  audio: { select: { id: true, status: true, originalFilename: true } },
  credits: { orderBy: { position: 'asc' } },
  artists: {
    orderBy: { position: 'asc' },
    include: { artist: { select: { name: true } } },
  },
  moods: { select: { moodId: true } },
  activities: { select: { activity: true } },
  lyrics: { where: { deletedAt: null } },
  rightsSplits: {
    where: { validTo: null },
    include: { artist: { select: { name: true } }, label: { select: { name: true } } },
  },
} satisfies Prisma.TrackInclude;

const ALBUM_INCLUDE = {
  cover: { select: { id: true, bucket: true, storageKey: true, status: true } },
  ownerLabel: { select: { id: true, name: true } },
  artists: {
    where: { role: 'primary' },
    orderBy: { position: 'asc' },
    include: { artist: { select: { id: true, name: true } } },
  },
  releaseTracks: {
    orderBy: [{ discNumber: 'asc' }, { position: 'asc' }],
    include: { track: { include: TRACK_INCLUDE } },
  },
  availability: { orderBy: { createdAt: 'desc' }, take: 1 },
  revisions: {
    where: { status: { in: ['draft', 'pending_review'] } },
    orderBy: { revision: 'desc' },
    take: 1,
  },
} satisfies Prisma.AlbumInclude;
type AlbumFull = Prisma.AlbumGetPayload<{ include: typeof ALBUM_INCLUDE }>;

/** ISRC saqlanadigan ko'rinish: chiziqchalarsiz, katta harflar (VarChar(12)). */
export const normIsrc = (v: string | null | undefined) =>
  v ? v.replace(/-/g, '').toUpperCase() : null;
const lyricsLang = (lang: string | null | undefined) => (lang === 'uz' || !lang ? 'uz-Latn' : lang);
const dateOnly = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

export function slugify(title: string): string {
  const base = title
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[ʻʼ'`’]/g, '')
    .replace(/[^a-z0-9а-яёўқғҳ]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100);
  return `${base || 'release'}-${randomBytes(4).toString('hex')}`;
}

/**
 * Studio relizlari: qoralama → treklar, mualliflar, matn, bo'linishlar, hududlar → moderatsiyaga yuborish
 * (ReleaseService + `media-processing` navbati) → e'lon qilingandan keyin tahrir faqat revision orqali.
 * Har amal PolicyService orqali (album/track egaligi), ruxsat bo'lmasa 404.
 */
/** Studio'ga ko'rsatiladigan rad etish matni: sabab nomi (`moderation_reasons.label_i18n`) + moderator izohi. */
export function rejectionText(
  d: { note: string | null; reason: { labelI18n: unknown } | null } | undefined,
): string {
  const labels = d?.reason?.labelI18n as Record<string, string> | undefined;
  return [labels?.['uz-Latn'] ?? null, d?.note].filter(Boolean).join(': ') || 'Rad etildi';
}

@Injectable()
export class StudioReleasesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: PolicyService,
    private readonly releases: ReleaseService,
    private readonly uploads: StudioUploadsService,
    private readonly queue: StudioQueueService,
    private readonly audit: AuditService,
    private readonly catalog: CatalogInvalidationService,
  ) {}

  private async log(
    user: AuthUser,
    req: FastifyRequest,
    action: string,
    entityId: string,
    meta?: unknown,
  ) {
    const m = requestMeta(req);
    await this.audit.log({
      actorUserId: user.id,
      action,
      entityType: action.includes('.track') ? 'track' : 'album',
      entityId,
      meta,
      ip: m.ip,
      userAgent: m.userAgent,
      requestId: m.requestId,
    });
  }

  // ---------- Ro'yxat ----------

  async list(where: Prisma.AlbumWhereInput): Promise<ReleaseSummary[]> {
    const rows = await this.prisma.album.findMany({
      where: { deletedAt: null, ...where },
      // Barqaror tartib: bir xil updatedAt bo'lsa ham har so'rovda bir xil ketma-ketlik (UI qatorlari siljimaydi).
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: 200,
      include: {
        cover: { select: { bucket: true, storageKey: true, status: true } },
        ownerLabel: { select: { id: true, name: true } },
        artists: {
          where: { role: 'primary' },
          orderBy: { position: 'asc' },
          take: 1,
          include: { artist: { select: { id: true, name: true } } },
        },
        releaseTracks: { select: { track: { select: { playCount: true } } } },
      },
    });
    const reasons = await this.rejectionReasons(
      rows.filter((r) => r.status === 'rejected').map((r) => r.id),
    );
    return Promise.all(
      rows.map(async (a) => ({
        id: a.id,
        title: a.title,
        type: a.type,
        status: a.status,
        coverUrl: await this.uploads.previewUrl(a.cover),
        artistName: a.artists[0]?.artist.name ?? '',
        artistId: a.artists[0]?.artist.id ?? a.ownerArtistId ?? '',
        trackCount: a.releaseTracks.length,
        releaseDate: dateOnly(a.releaseDate),
        updatedAt: a.updatedAt.toISOString(),
        rejectionReason: reasons.get(a.id) ?? null,
        streams: Number(a.releaseTracks.reduce((s, rt) => s + rt.track.playCount, 0n)),
        labelId: a.ownerLabelId,
        labelName: a.ownerLabel?.name ?? null,
      })),
    );
  }

  /** Artist kabineti: artist asosiy ijrochi bo'lgan relizlar (mustaqil va barcha leybllar). */
  listForArtist(artistId: string) {
    return this.list({ artists: { some: { artistId, role: 'primary' } } });
  }

  /** Leybl kabineti: faqat shu leybl egalik qiladigan relizlar. */
  listForLabel(labelId: string) {
    return this.list({ ownerLabelId: labelId, rightsHolderType: 'label' });
  }

  private async rejectionReasons(albumIds: string[]): Promise<Map<string, string>> {
    if (!albumIds.length) return new Map();
    const items = await this.prisma.moderationItem.findMany({
      where: { targetType: 'album', targetId: { in: albumIds }, status: 'rejected' },
      orderBy: { resolvedAt: 'desc' },
      include: {
        decisions: {
          where: { toStatus: 'rejected' },
          orderBy: { createdAt: 'desc' },
          take: 1,
          include: { reason: true },
        },
      },
    });
    const out = new Map<string, string>();
    for (const it of items) {
      if (out.has(it.targetId)) continue;
      out.set(it.targetId, rejectionText(it.decisions[0]));
    }
    return out;
  }

  // ---------- Nashriyotchi (publisher) ----------

  private async resolvePublisher(
    user: AuthUser,
    artistId: string,
    labelId: string | null,
  ): Promise<{
    rightsHolderType: RightsHolderType;
    ownerArtistId: string | null;
    ownerLabelId: string | null;
  }> {
    const artist = await this.prisma.artist.findFirst({
      where: { id: artistId, deletedAt: null },
      select: { id: true },
    });
    if (!artist) throw Errors.notFound('Artist topilmadi');
    if (labelId === null) {
      // Mustaqil reliz — faqat artist a'zosi (yoki katalog xodimi) yaratadi; leybl a'zosi artist nomidan mustaqil reliz qila olmaydi.
      const member = await this.prisma.artistMember.count({ where: { artistId, userId: user.id } });
      if (
        !member &&
        !(isStaff(user.roles) && (await this.policy.canArtist(user, artistId, 'upload')))
      ) {
        throw Errors.forbidden(
          "Bu artist nomidan mustaqil reliz yaratib bo'lmaydi",
          'PUBLISHER_NOT_ALLOWED',
        );
      }
      return { rightsHolderType: 'artist', ownerArtistId: artistId, ownerLabelId: null };
    }
    if (!(await this.policy.canActForLabel(user, artistId, labelId))) {
      throw Errors.forbidden(
        "Bu leybl nomidan reliz yaratish ruxsati yo'q",
        'PUBLISHER_NOT_ALLOWED',
      );
    }
    return { rightsHolderType: 'label', ownerArtistId: null, ownerLabelId: labelId };
  }

  // ---------- Yaratish va o'qish ----------

  async create(user: AuthUser, body: ReleaseCreate, req: FastifyRequest): Promise<ReleaseDetail> {
    const owner = await this.resolvePublisher(
      user,
      body.primaryArtistId,
      body.publisherLabelId ?? null,
    );
    const album = await this.prisma.album.create({
      data: {
        slug: slugify(body.title),
        title: body.title,
        type: body.type,
        status: 'draft',
        ...owner,
        createdByUserId: user.id,
        artists: { create: { artistId: body.primaryArtistId, role: 'primary', position: 0 } },
      },
    });
    await this.log(user, req, 'studio.release.create', album.id, {
      publisher: owner.ownerLabelId ?? 'independent',
    });
    return this.detail(user, album.id);
  }

  private async loadAlbum(
    id: string,
    tx: Prisma.TransactionClient = this.prisma,
  ): Promise<AlbumFull> {
    const album = await tx.album.findFirst({
      where: { id, deletedAt: null },
      include: ALBUM_INCLUDE,
    });
    if (!album) throw Errors.notFound('Reliz topilmadi');
    return album;
  }

  async detail(user: AuthUser, id: string): Promise<ReleaseDetail> {
    await this.policy.assertContent(user, 'album', id, 'view');
    const a = await this.loadAlbum(id);
    const [reasons, takedown, canEdit] = await Promise.all([
      a.status === 'rejected'
        ? this.rejectionReasons([id])
        : Promise.resolve(new Map<string, string>()),
      this.prisma.moderationItem.count({
        where: {
          targetType: 'album',
          targetId: id,
          status: { in: [...OPEN_ITEM] },
          snapshot: { path: ['request'], equals: 'takedown' },
        },
      }),
      this.policy.canContent(user, 'album', id, 'edit'),
    ]);
    const primary = a.artists[0]?.artist;
    const av = a.availability[0];
    const rev = a.revisions[0];
    return {
      id: a.id,
      type: a.type,
      title: a.title,
      status: a.status,
      primaryArtist: { id: primary?.id ?? a.ownerArtistId ?? '', name: primary?.name ?? '' },
      publisherLabel:
        a.rightsHolderType === 'label' && a.ownerLabel
          ? { id: a.ownerLabel.id, name: a.ownerLabel.name }
          : null,
      genreId: a.genreId,
      language: a.language,
      cover: a.cover ? { uploadId: a.cover.id, url: await this.uploads.previewUrl(a.cover) } : null,
      releaseDate: dateOnly(a.releaseDate),
      releaseAt: a.releaseAt?.toISOString() ?? null,
      earlyAccessAt: a.earlyAccessAt?.toISOString() ?? null,
      copyrightLine: a.copyrightLine,
      phonographicLine: a.phonographicLine,
      upc: a.upc,
      description: a.description,
      explicit: a.explicit,
      tracks: a.releaseTracks.map((rt) => {
        const t = rt.track;
        return {
          id: t.id,
          position: rt.position,
          discNumber: rt.discNumber,
          title: t.title,
          version: t.version,
          status: t.status,
          durationMs: t.durationMs,
          explicit: t.explicit,
          ai: t.isAi,
          isrc: t.isrc,
          language: t.language,
          audio: t.audio
            ? { uploadId: t.audio.id, status: t.audio.status, fileName: t.audio.originalFilename }
            : null,
          credits: t.credits.map((c) => ({ role: c.role, name: c.name, artistId: c.artistId })),
          featuredArtistIds: t.artists.filter((x) => x.role === 'featured').map((x) => x.artistId),
          featuredArtists: t.artists
            .filter((x) => x.role === 'featured')
            .map((x) => ({ id: x.artistId, name: x.artist.name })),
          moodIds: t.moods.map((m) => m.moodId),
          activities: t.activities.map((x) => x.activity as OqimActivity),
          lyrics: t.lyrics.map((l) => ({
            language: l.language,
            plainText: l.plainText,
            syncedLrc: l.syncedLrc,
            lineCount: Array.isArray(l.syncedLines) ? l.syncedLines.length : 0,
            updatedAt: l.updatedAt.toISOString(),
          })),
          splits: t.rightsSplits.map((s) => ({
            id: s.id,
            holderType: s.holderType,
            artistId: s.artistId,
            labelId: s.labelId,
            holderName: s.artist?.name ?? s.label?.name ?? '',
            shareBps: s.shareBps,
            validFrom: s.validFrom.toISOString(),
          })),
        };
      }),
      availability: av
        ? {
            mode: av.mode,
            territories: av.territories,
            startsAt: av.startsAt?.toISOString() ?? null,
            endsAt: av.endsAt?.toISOString() ?? null,
          }
        : null,
      rejectionReason: reasons.get(id) ?? null,
      pendingRevision: rev
        ? { id: rev.id, status: rev.status, createdAt: rev.createdAt.toISOString() }
        : null,
      takedownRequested: takedown > 0,
      editable: canEdit && EDITABLE.includes(a.status),
      submittedAt: a.submittedAt?.toISOString() ?? null,
      publishedAt: a.publishedAt?.toISOString() ?? null,
      updatedAt: a.updatedAt.toISOString(),
    };
  }

  // ---------- Qoralamani tahrirlash ----------

  private async editableAlbum(
    user: AuthUser,
    id: string,
    tx: Prisma.TransactionClient = this.prisma,
  ): Promise<AlbumFull> {
    await this.policy.assertContent(user, 'album', id, 'edit');
    const album = await this.loadAlbum(id, tx);
    if (!EDITABLE.includes(album.status)) {
      throw Errors.conflict(
        'RELEASE_NOT_EDITABLE',
        "E'lon qilingan yoki ko'rib chiqilayotgan relizni to'g'ridan-to'g'ri o'zgartirib bo'lmaydi",
      );
    }
    return album;
  }

  private validateSchedule(
    releaseAt: Date | null | undefined,
    earlyAccessAt: Date | null | undefined,
  ) {
    if (releaseAt && releaseAt.getTime() < Date.now() - 60_000)
      throw Errors.badRequest('RELEASE_DATE_IN_PAST', "Reliz vaqti kelajakda bo'lishi kerak");
    if (earlyAccessAt) {
      if (!releaseAt)
        throw Errors.badRequest(
          'EARLY_ACCESS_REQUIRES_RELEASE_AT',
          'Erta kirish uchun reliz vaqti kerak',
        );
      if (earlyAccessAt >= releaseAt)
        throw Errors.badRequest(
          'EARLY_ACCESS_AFTER_RELEASE',
          "Erta kirish reliz vaqtidan oldin bo'lishi kerak",
        );
    }
  }

  async update(
    user: AuthUser,
    id: string,
    body: ReleaseUpdate,
    req: FastifyRequest,
  ): Promise<ReleaseDetail> {
    try {
      await this.prisma.$transaction(
        async (tx) => {
          const album = await this.editableAlbum(user, id, tx);
          const data: Prisma.AlbumUpdateInput = {};
          if (body.type !== undefined) data.type = body.type;
          if (body.title !== undefined) data.title = body.title;
          if (body.language !== undefined) data.language = body.language;
          if (body.copyrightLine !== undefined) data.copyrightLine = body.copyrightLine;
          if (body.phonographicLine !== undefined) data.phonographicLine = body.phonographicLine;
          if (body.description !== undefined) data.description = body.description;
          if (body.upc !== undefined) data.upc = body.upc || null;
          if (body.releaseDate !== undefined)
            data.releaseDate = body.releaseDate ? new Date(`${body.releaseDate}T00:00:00Z`) : null;
          if (body.genreId !== undefined) {
            if (
              body.genreId &&
              !(await tx.genre.count({ where: { id: body.genreId, isActive: true } }))
            )
              throw Errors.badRequest('GENRE_NOT_FOUND', 'Janr topilmadi');
            data.genre = body.genreId ? { connect: { id: body.genreId } } : { disconnect: true };
          }
          const releaseAt =
            body.releaseAt !== undefined
              ? body.releaseAt
                ? new Date(body.releaseAt)
                : null
              : album.releaseAt;
          const earlyAccessAt =
            body.earlyAccessAt !== undefined
              ? body.earlyAccessAt
                ? new Date(body.earlyAccessAt)
                : null
              : album.earlyAccessAt;
          if (body.releaseAt !== undefined || body.earlyAccessAt !== undefined) {
            this.validateSchedule(releaseAt, earlyAccessAt);
            data.releaseAt = releaseAt;
            data.earlyAccessAt = earlyAccessAt;
            if (releaseAt && body.releaseDate === undefined)
              data.releaseDate = new Date(`${releaseAt.toISOString().slice(0, 10)}T00:00:00Z`);
          }
          if (body.coverUploadId !== undefined) {
            if (body.coverUploadId) {
              await this.uploads.requireUploaded(tx, user.id, body.coverUploadId, 'cover', {
                type: 'album',
                id,
              });
              await this.uploads.attach(tx, [body.coverUploadId], { type: 'album', id });
              data.cover = { connect: { id: body.coverUploadId } };
            } else data.cover = { disconnect: true };
          }
          let owner: {
            rightsHolderType: RightsHolderType;
            ownerArtistId: string | null;
            ownerLabelId: string | null;
          } | null = null;
          if (body.publisherLabelId !== undefined) {
            const primaryId = album.artists[0]?.artistId ?? album.ownerArtistId!;
            owner = await this.resolvePublisher(user, primaryId, body.publisherLabelId);
            data.rightsHolderType = owner.rightsHolderType;
            data.ownerArtist = owner.ownerArtistId
              ? { connect: { id: owner.ownerArtistId } }
              : { disconnect: true };
            data.ownerLabel = owner.ownerLabelId
              ? { connect: { id: owner.ownerLabelId } }
              : { disconnect: true };
          }
          if (Object.keys(data).length) await tx.album.update({ where: { id }, data });
          if (owner) {
            await tx.track.updateMany({
              where: {
                releaseTracks: { some: { albumId: id } },
                status: { in: EDITABLE },
                deletedAt: null,
              },
              data: {
                rightsHolderType: owner.rightsHolderType,
                ownerArtistId: owner.ownerArtistId,
                ownerLabelId: owner.ownerLabelId,
              },
            });
          }
          if (body.tracks !== undefined) await this.replaceTracks(tx, user, id, body.tracks);
          await this.recompute(tx, id);
        },
        { timeout: 30_000 },
      );
    } catch (err) {
      throw this.mapUnique(err);
    }
    await this.log(user, req, 'studio.release.update', id, { fields: Object.keys(body) });
    return this.detail(user, id);
  }

  private mapUnique(err: unknown): unknown {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      const target = String((err.meta as { target?: unknown })?.target ?? '');
      if (target.includes('upc'))
        return Errors.conflict('UPC_CONFLICT', 'Bu UPC boshqa relizda ishlatilgan');
      return Errors.conflict('CONFLICT', "Ma'lumot boshqa yozuv bilan to'qnashdi");
    }
    // albums_upc_live_uniq — ifodali indeks: Prisma uni P2002 sifatida emas, raw xato sifatida qaytarishi mumkin.
    if (
      err instanceof Prisma.PrismaClientUnknownRequestError &&
      /albums_upc_live_uniq/.test(err.message)
    )
      return Errors.conflict('UPC_CONFLICT', 'Bu UPC boshqa relizda ishlatilgan');
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      /albums_upc_live_uniq/.test(err.message)
    )
      return Errors.conflict('UPC_CONFLICT', 'Bu UPC boshqa relizda ishlatilgan');
    return err;
  }

  /** Relizning treklar ro'yxatini to'liq almashtirish (tartib — massiv tartibi, disk 1). */
  private async replaceTracks(
    tx: Prisma.TransactionClient,
    user: AuthUser,
    albumId: string,
    items: (StudioTrackInput & { id?: string })[],
  ) {
    const album = await tx.album.findUniqueOrThrow({
      where: { id: albumId },
      include: { releaseTracks: true, artists: { where: { role: 'primary' } } },
    });
    const current = new Set(album.releaseTracks.map((rt) => rt.trackId));
    const keep: string[] = [];
    for (const item of items) {
      if (item.id) {
        if (!current.has(item.id))
          throw Errors.badRequest('TRACK_NOT_IN_RELEASE', 'Trek bu relizda emas', {
            trackId: item.id,
          });
        await this.writeTrack(tx, user, album, item, item.id);
        keep.push(item.id);
      } else {
        keep.push(await this.writeTrack(tx, user, album, item));
      }
    }
    if (new Set(keep).size !== keep.length)
      throw Errors.badRequest('DUPLICATE_TRACK', "Trek ro'yxatda takrorlangan");
    const removed = [...current].filter((t) => !keep.includes(t));
    await tx.releaseTrack.deleteMany({ where: { albumId } });
    if (keep.length)
      await tx.releaseTrack.createMany({
        data: keep.map((trackId, i) => ({ albumId, trackId, discNumber: 1, position: i + 1 })),
      });
    await this.dropOrphans(tx, removed);
  }

  /** Relizdan chiqarilgan, boshqa relizga kirmagan qoralama treklar yumshoq o'chiriladi. */
  private async dropOrphans(tx: Prisma.TransactionClient, trackIds: string[]) {
    if (!trackIds.length) return;
    await tx.track.updateMany({
      where: {
        id: { in: trackIds },
        status: { in: [...EDITABLE, 'processing'] },
        releaseTracks: { none: {} },
      },
      data: { deletedAt: new Date() },
    });
  }

  private async writeTrack(
    tx: Prisma.TransactionClient,
    user: AuthUser,
    album: {
      id: string;
      genreId: string | null;
      rightsHolderType: RightsHolderType;
      ownerArtistId: string | null;
      ownerLabelId: string | null;
      artists: { artistId: string }[];
    },
    item: Partial<StudioTrackInput>,
    existingId?: string,
  ): Promise<string> {
    let trackId = existingId;
    if (existingId) {
      const t = await tx.track.findFirstOrThrow({ where: { id: existingId, deletedAt: null } });
      if (LIVE.includes(t.status) || t.status === 'in_review') {
        // Boshqa relizda allaqachon e'lon qilingan yozuv: metama'lumot revision orqali o'zgaradi.
        if (Object.keys(item).some((k) => k !== 'id'))
          throw Errors.conflict(
            'TRACK_NOT_EDITABLE',
            "E'lon qilingan trek revision orqali tahrirlanadi",
          );
        return existingId;
      }
    }
    const data: Prisma.TrackUncheckedUpdateInput = {};
    if (item.title !== undefined) data.title = item.title;
    if (item.version !== undefined) data.version = item.version || null;
    if (item.explicit !== undefined) data.explicit = item.explicit;
    if (item.isrc !== undefined) data.isrc = normIsrc(item.isrc);
    if (item.language !== undefined) data.language = item.language;
    if (item.durationSec !== undefined) data.durationMs = item.durationSec * 1000; // taxminiy; worker ffprobe natijasi bilan almashtiradi
    if (!trackId) {
      if (!item.title) throw Errors.badRequest('VALIDATION_ERROR', 'Trek nomi kerak');
      const created = await tx.track.create({
        data: {
          slug: slugify(item.title),
          title: item.title,
          version: item.version || null,
          explicit: item.explicit ?? false,
          isrc: normIsrc(item.isrc),
          language: item.language ?? null,
          durationMs: item.durationSec ? item.durationSec * 1000 : 0,
          genreId: album.genreId,
          status: 'draft',
          rightsHolderType: album.rightsHolderType,
          ownerArtistId: album.ownerArtistId,
          ownerLabelId: album.ownerLabelId,
          uploadedByUserId: user.id,
          artists: {
            create: album.artists.map((a, i) => ({
              artistId: a.artistId,
              role: 'primary' as const,
              position: i,
            })),
          },
        },
      });
      trackId = created.id;
    } else if (Object.keys(data).length) {
      await tx.track.update({ where: { id: trackId }, data });
    }
    if (item.audioUploadId) {
      const asset = await this.uploads.requireUploaded(tx, user.id, item.audioUploadId, 'audio', {
        type: 'track',
        id: trackId,
      });
      await this.uploads.attach(tx, [asset.id], { type: 'track', id: trackId });
      await tx.track.update({
        where: { id: trackId },
        data: {
          audioAssetId: asset.id,
          ...(asset.durationMs ? { durationMs: asset.durationMs } : {}),
        },
      });
    }
    if (item.credits !== undefined) {
      await tx.trackCredit.deleteMany({ where: { trackId } });
      if (item.credits.length)
        await tx.trackCredit.createMany({
          data: item.credits.map((c, i) => ({
            trackId: trackId!,
            role: c.role,
            name: c.name,
            artistId: c.artistId ?? null,
            position: i,
          })),
        });
    }
    if (item.featuredArtistIds !== undefined) {
      const ids = [...new Set(item.featuredArtistIds)];
      if (
        ids.length &&
        (await tx.artist.count({ where: { id: { in: ids }, deletedAt: null } })) !== ids.length
      )
        throw Errors.badRequest('ARTIST_NOT_FOUND', 'Featured artist topilmadi');
      await tx.trackArtist.deleteMany({ where: { trackId, role: 'featured' } });
      if (ids.length)
        await tx.trackArtist.createMany({
          data: ids.map((artistId, i) => ({
            trackId: trackId!,
            artistId,
            role: 'featured' as const,
            position: i + 1,
          })),
        });
    }
    if (item.moodIds !== undefined) {
      const ids = [...new Set(item.moodIds)];
      if (
        ids.length &&
        (await tx.mood.count({ where: { id: { in: ids }, isActive: true } })) !== ids.length
      )
        throw Errors.badRequest('MOOD_NOT_FOUND', 'Kayfiyat topilmadi');
      await tx.trackMood.deleteMany({ where: { trackId } });
      if (ids.length)
        await tx.trackMood.createMany({
          data: ids.map((moodId) => ({ trackId: trackId!, moodId })),
        });
    }
    if (item.activities !== undefined) {
      // Muharrir teglari saqlanadi; artist faqat o'z (source=artist) teglarini almashtiradi.
      await tx.trackActivity.deleteMany({ where: { trackId, source: 'artist' } });
      const acts = [...new Set(item.activities)];
      if (acts.length)
        await tx.trackActivity.createMany({
          data: acts.map((activity) => ({ trackId: trackId!, activity, source: 'artist' })),
          skipDuplicates: true,
        });
    }
    if (item.lyricsPlain !== undefined || item.lyricsLrc !== undefined) {
      const lang = lyricsLang(
        item.language ??
          (await tx.track.findUniqueOrThrow({ where: { id: trackId }, select: { language: true } }))
            .language,
      );
      await this.writeLyrics(
        tx,
        user,
        trackId,
        {
          language: lang as LyricsUpdate['language'],
          plainText: item.lyricsPlain,
          syncedLrc: item.lyricsLrc,
        },
        'draft',
      );
    }
    return trackId;
  }

  private async recompute(tx: Prisma.TransactionClient, albumId: string) {
    const rts = await tx.releaseTrack.findMany({
      where: { albumId },
      include: { track: { select: { durationMs: true, explicit: true } } },
    });
    await tx.album.update({
      where: { id: albumId },
      data: {
        trackCount: rts.length,
        durationSec: Math.round(rts.reduce((s, r) => s + r.track.durationMs, 0) / 1000),
        explicit: rts.some((r) => r.track.explicit),
      },
    });
  }

  async addTrack(
    user: AuthUser,
    albumId: string,
    item: StudioTrackInput,
    req: FastifyRequest,
  ): Promise<ReleaseDetail> {
    await this.prisma.$transaction(async (tx) => {
      await this.editableAlbum(user, albumId, tx);
      const album = await tx.album.findUniqueOrThrow({
        where: { id: albumId },
        include: { artists: { where: { role: 'primary' } } },
      });
      const trackId = await this.writeTrack(tx, user, album, item);
      const last = await tx.releaseTrack.aggregate({
        where: { albumId, discNumber: 1 },
        _max: { position: true },
      });
      await tx.releaseTrack.create({
        data: { albumId, trackId, discNumber: 1, position: (last._max.position ?? 0) + 1 },
      });
      await this.recompute(tx, albumId);
    });
    await this.log(user, req, 'studio.release.track.add', albumId);
    return this.detail(user, albumId);
  }

  private async assertTrackInAlbum(tx: Prisma.TransactionClient, albumId: string, trackId: string) {
    const rt = await tx.releaseTrack.findUnique({
      where: { albumId_trackId: { albumId, trackId } },
    });
    if (!rt) throw Errors.notFound('Trek topilmadi');
  }

  async updateTrack(
    user: AuthUser,
    albumId: string,
    trackId: string,
    item: Partial<StudioTrackInput>,
    req: FastifyRequest,
  ): Promise<ReleaseDetail> {
    await this.prisma.$transaction(async (tx) => {
      const album = await this.editableAlbum(user, albumId, tx);
      await this.assertTrackInAlbum(tx, albumId, trackId);
      await this.writeTrack(
        tx,
        user,
        { ...album, artists: album.artists.map((a) => ({ artistId: a.artistId })) },
        item,
        trackId,
      );
      await this.recompute(tx, albumId);
    });
    await this.log(user, req, 'studio.release.track.update', trackId, { albumId });
    return this.detail(user, albumId);
  }

  async removeTrack(
    user: AuthUser,
    albumId: string,
    trackId: string,
    req: FastifyRequest,
  ): Promise<ReleaseDetail> {
    await this.prisma.$transaction(async (tx) => {
      await this.editableAlbum(user, albumId, tx);
      await this.assertTrackInAlbum(tx, albumId, trackId);
      await tx.releaseTrack.delete({ where: { albumId_trackId: { albumId, trackId } } });
      // Pozitsiyalarni qayta tartiblash
      const rest = await tx.releaseTrack.findMany({
        where: { albumId },
        orderBy: [{ discNumber: 'asc' }, { position: 'asc' }],
      });
      await tx.releaseTrack.deleteMany({ where: { albumId } });
      if (rest.length)
        await tx.releaseTrack.createMany({
          data: rest.map((r, i) => ({
            albumId,
            trackId: r.trackId,
            discNumber: r.discNumber,
            position: i + 1,
          })),
        });
      await this.dropOrphans(tx, [trackId]);
      await this.recompute(tx, albumId);
    });
    await this.log(user, req, 'studio.release.track.remove', trackId, { albumId });
    return this.detail(user, albumId);
  }

  /** Treklar tartibi (release_tracks): ro'yxat relizdagi treklar bilan aynan mos bo'lishi kerak. */
  async reorder(
    user: AuthUser,
    albumId: string,
    items: { trackId: string; discNumber: number }[],
    req: FastifyRequest,
  ): Promise<ReleaseDetail> {
    await this.prisma.$transaction(async (tx) => {
      await this.editableAlbum(user, albumId, tx);
      const current = await tx.releaseTrack.findMany({
        where: { albumId },
        select: { trackId: true },
      });
      const ids = items.map((i) => i.trackId);
      if (
        new Set(ids).size !== ids.length ||
        ids.length !== current.length ||
        current.some((c) => !ids.includes(c.trackId))
      ) {
        throw Errors.badRequest('TRACK_ORDER_MISMATCH', 'Tartib relizdagi treklar bilan mos emas');
      }
      await tx.releaseTrack.deleteMany({ where: { albumId } });
      const pos = new Map<number, number>();
      await tx.releaseTrack.createMany({
        data: items.map((i) => {
          const p = (pos.get(i.discNumber) ?? 0) + 1;
          pos.set(i.discNumber, p);
          return { albumId, trackId: i.trackId, discNumber: i.discNumber, position: p };
        }),
      });
    });
    await this.log(user, req, 'studio.release.reorder', albumId);
    return this.detail(user, albumId);
  }

  // ---------- Qo'shiq matni ----------

  private async writeLyrics(
    tx: Prisma.TransactionClient,
    user: AuthUser,
    trackId: string,
    body: LyricsUpdate,
    status: ContentStatus,
  ) {
    let syncedLines: Prisma.InputJsonValue | typeof Prisma.DbNull | undefined;
    if (body.syncedLrc !== undefined) {
      if (body.syncedLrc) {
        const parsed = parseLrc(body.syncedLrc);
        if (!parsed)
          throw Errors.badRequest(
            'LRC_INVALID',
            "LRC formati noto'g'ri: har qator [mm:ss.xx] bilan boshlanishi kerak",
          );
        syncedLines = parsed as unknown as Prisma.InputJsonValue;
      } else syncedLines = Prisma.DbNull;
    }
    const existing = await tx.lyrics.findFirst({
      where: { trackId, deletedAt: null, language: { equals: body.language, mode: 'insensitive' } },
    });
    const data = {
      ...(body.plainText !== undefined ? { plainText: body.plainText || null } : {}),
      ...(body.syncedLrc !== undefined ? { syncedLrc: body.syncedLrc || null, syncedLines } : {}),
      status,
      source: 'studio',
    };
    if (existing) return tx.lyrics.update({ where: { id: existing.id }, data });
    return tx.lyrics.create({
      data: { trackId, language: body.language, createdByUserId: user.id, ...data },
    });
  }

  /**
   * Matn (oddiy + sinxron LRC) saqlash. Qoralama trekda — reliz bilan birga moderatsiyadan o'tadi;
   * e'lon qilingan trekda — matn alohida moderatsiyaga tushadi (target=lyrics).
   */
  async saveLyrics(
    user: AuthUser,
    albumId: string,
    trackId: string,
    body: LyricsUpdate,
    req: FastifyRequest,
  ): Promise<ReleaseDetail> {
    await this.policy.assertContent(user, 'album', albumId, 'edit');
    await this.prisma.$transaction(async (tx) => {
      await this.assertTrackInAlbum(tx, albumId, trackId);
      const track = await tx.track.findUniqueOrThrow({
        where: { id: trackId },
        select: { status: true, ownerArtistId: true, ownerLabelId: true },
      });
      if (track.status === 'in_review')
        throw Errors.conflict('TRACK_NOT_EDITABLE', "Trek ko'rib chiqilmoqda");
      const live = LIVE.includes(track.status);
      const row = await this.writeLyrics(tx, user, trackId, body, live ? 'in_review' : 'draft');
      if (live) {
        const open = await tx.moderationItem.findFirst({
          where: { targetType: 'lyrics', targetId: row.id, status: { in: [...OPEN_ITEM] } },
        });
        if (open)
          await tx.moderationItem.update({
            where: { id: open.id },
            data: { status: 'pending', revision: open.revision + 1, submittedById: user.id },
          });
        else
          await tx.moderationItem.create({
            data: {
              targetType: 'lyrics',
              targetId: row.id,
              submittedById: user.id,
              artistId: track.ownerArtistId,
              labelId: track.ownerLabelId,
              snapshot: { trackId, language: body.language },
            },
          });
      }
    });
    await this.log(user, req, 'studio.release.track.lyrics', trackId, {
      albumId,
      language: body.language,
    });
    return this.detail(user, albumId);
  }

  // ---------- Daromad bo'linishi (append-only) ----------

  /**
   * Yangi bo'linish to'plami: ochiq oynalar `valid_to = now` bilan yopiladi va yangi qatorlar `valid_from = now`
   * bilan qo'shiladi (DB triggeri o'chirish/o'zgartirishni taqiqlaydi). Yig'indi = 10000 (sxemada tekshirilgan).
   */
  async saveSplits(
    user: AuthUser,
    albumId: string,
    trackId: string,
    body: RightsSplitsUpdate,
    req: FastifyRequest,
  ): Promise<ReleaseDetail> {
    await this.policy.assertContent(user, 'album', albumId, 'edit');
    const keys = body.splits.map((s) => s.artistId ?? s.labelId);
    if (new Set(keys).size !== keys.length)
      throw Errors.badRequest('SPLIT_DUPLICATE_HOLDER', "Bir huquq egasi ikki marta ko'rsatilgan");
    await this.prisma.$transaction(async (tx) => {
      await this.assertTrackInAlbum(tx, albumId, trackId);
      if (!(await this.policy.canControlRevenue(user, 'track', trackId))) {
        throw Errors.forbidden(
          "Daromad bo'linishini faqat huquq egasi (leybl yoki san'atkor profili egasi) o'zgartira oladi",
          'SPLIT_OWNER_REQUIRED',
        );
      }
      const artistIds = body.splits.filter((s) => s.artistId).map((s) => s.artistId!);
      const labelIds = body.splits.filter((s) => s.labelId).map((s) => s.labelId!);
      const [ac, lc] = await Promise.all([
        tx.artist.count({ where: { id: { in: artistIds }, deletedAt: null } }),
        tx.label.count({ where: { id: { in: labelIds }, deletedAt: null } }),
      ]);
      if (ac !== artistIds.length || lc !== labelIds.length)
        throw Errors.badRequest('SPLIT_HOLDER_NOT_FOUND', 'Huquq egasi topilmadi');
      const now = new Date();
      const open = await tx.trackRightsSplit.findMany({ where: { trackId, validTo: null } });
      for (const s of open) {
        // Bir xil millisekundda yaratilgan oynani yopib bo'lmaydi (valid_to > valid_from); bunday holatda 1 ms keyin.
        const closeAt = s.validFrom >= now ? new Date(s.validFrom.getTime() + 1) : now;
        await tx.trackRightsSplit.update({ where: { id: s.id }, data: { validTo: closeAt } });
      }
      const from = open.reduce(
        (max, s) => (s.validFrom >= max ? new Date(s.validFrom.getTime() + 1) : max),
        now,
      );
      await tx.trackRightsSplit.createMany({
        data: body.splits.map((s) => ({
          trackId,
          holderType: s.holderType,
          artistId: s.artistId ?? null,
          labelId: s.labelId ?? null,
          shareBps: s.shareBps,
          validFrom: from,
        })),
      });
    });
    await this.log(user, req, 'studio.release.track.splits', trackId, {
      albumId,
      splits: body.splits.map((s) => ({ holder: s.artistId ?? s.labelId, bps: s.shareBps })),
    });
    return this.detail(user, albumId);
  }

  // ---------- Hududlar ----------

  async setAvailability(
    user: AuthUser,
    albumId: string,
    body: AvailabilityUpdate | null,
    req: FastifyRequest,
  ): Promise<ReleaseDetail> {
    await this.policy.assertContent(user, 'album', albumId, 'edit');
    const album = await this.loadAlbum(albumId);
    if (album.status === 'in_review')
      throw Errors.conflict('RELEASE_NOT_EDITABLE', "Reliz ko'rib chiqilmoqda");
    if (body?.startsAt && body.endsAt && new Date(body.endsAt) <= new Date(body.startsAt))
      throw Errors.badRequest(
        'AVAILABILITY_WINDOW_INVALID',
        "Tugash vaqti boshlanishdan keyin bo'lishi kerak",
      );
    await this.prisma.$transaction(async (tx) => {
      await tx.releaseAvailability.deleteMany({ where: { albumId } });
      if (body) {
        await tx.releaseAvailability.create({
          data: {
            albumId,
            mode: body.mode,
            territories: [...new Set(body.territories)],
            startsAt: body.startsAt ? new Date(body.startsAt) : null,
            endsAt: body.endsAt ? new Date(body.endsAt) : null,
          },
        });
      }
    });
    // Hududlar e'lon qilingan relizda darhol amal qiladi: albom/trek sahifalari, ro'yxatlar va qidiruv yangilanadi.
    if (LIVE.includes(album.status))
      await this.catalog.changed({ albums: [albumId] }, { visibility: true });
    await this.log(
      user,
      req,
      'studio.release.availability',
      albumId,
      body ? { mode: body.mode, count: body.territories.length } : { worldwide: true },
    );
    return this.detail(user, albumId);
  }

  // ---------- Yuborish ----------

  private missingFields(a: AlbumFull): string[] {
    const missing: string[] = [];
    if (!a.title.trim()) missing.push('title');
    if (!a.genreId) missing.push('genreId');
    if (!a.language) missing.push('language');
    if (!a.coverAssetId) missing.push('cover');
    if (!a.releaseTracks.length) missing.push('tracks');
    a.releaseTracks.forEach((rt, i) => {
      const t = rt.track;
      if (!t.audioAssetId) missing.push(`tracks[${i}].audio`);
      if (!t.credits.length) missing.push(`tracks[${i}].credits`);
    });
    if (a.type === 'single' && a.releaseTracks.length > 3) missing.push('type:single_max_3_tracks');
    return missing;
  }

  async submit(user: AuthUser, albumId: string, req: FastifyRequest): Promise<ReleaseSubmitResult> {
    const album = await this.editableAlbum(user, albumId);
    const missing = this.missingFields(album);
    if (missing.length)
      throw Errors.badRequest('RELEASE_INCOMPLETE', "Reliz to'liq emas", { missing });
    if (
      album.releaseAt &&
      album.releaseAt.getTime() < Date.now() - 60_000 &&
      album.status === 'draft'
    ) {
      // Rejalashtirilgan vaqt o'tib ketgan — darhol chiqariladi (releaseAt bekor).
      await this.prisma.album.update({
        where: { id: albumId },
        data: { releaseAt: null, earlyAccessAt: null },
      });
    }
    const res = await this.releases.submitRelease(user, albumId);
    const trackIds = album.releaseTracks.map((rt) => rt.trackId);
    let jobId: string | null = null;
    jobId = await this.queue.media(
      {
        type: 'transcode-release',
        albumId,
        trackIds,
        moderationItemId: res.moderationItemId,
        requestedByUserId: user.id,
      },
      `transcode-release-${albumId}-${Date.now()}`,
    );
    await this.log(user, req, 'studio.release.submit', albumId, {
      moderationItemId: res.moderationItemId,
      isrcConflicts: res.isrcConflicts.length,
    });
    return {
      release: await this.detail(user, albumId),
      moderationItemId: res.moderationItemId,
      isrcConflicts: res.isrcConflicts,
      jobId,
    };
  }

  async remove(user: AuthUser, albumId: string, req: FastifyRequest): Promise<void> {
    await this.policy.assertContent(user, 'album', albumId, 'delete');
    await this.prisma.$transaction(async (tx) => {
      const album = await tx.album.findFirst({
        where: { id: albumId, deletedAt: null },
        include: { releaseTracks: true },
      });
      if (!album) throw Errors.notFound('Reliz topilmadi');
      if (album.status !== 'draft')
        throw Errors.conflict(
          'RELEASE_NOT_EDITABLE',
          "Faqat qoralamani o'chirish mumkin. E'lon qilinganini olib tashlash uchun so'rov yuboring",
        );
      const trackIds = album.releaseTracks.map((r) => r.trackId);
      await tx.releaseTrack.deleteMany({ where: { albumId } });
      await tx.album.update({ where: { id: albumId }, data: { deletedAt: new Date() } });
      await this.dropOrphans(tx, trackIds);
    });
    await this.log(user, req, 'studio.release.delete', albumId);
  }
}
