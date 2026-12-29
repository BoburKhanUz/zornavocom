import { Injectable, Logger } from '@nestjs/common';
import { Prisma, type TrackCredit } from '@prisma/client';
import type {
  AdminArtistCreate,
  AdminReleaseUpdate,
  ReleaseSubmitResult,
  StudioTrackInput,
  adminReleaseCreateSchema,
} from '@zornavo/shared';
import type { FastifyRequest } from 'fastify';
import type { z } from 'zod';
import { AuditService } from '../../audit/audit.service';
import { replaceTrackSplits } from '../../catalog/track-splits';
import { Errors } from '../../common/errors/app-exception';
import type { AuthUser } from '../../common/security/auth-user';
import { PrismaService } from '../../prisma/prisma.service';
import { PermissionService } from '../../rbac/permission.service';
import { StudioReleasesService, normIsrc } from '../../studio/releases/studio-releases.service';
import { StudioUploadsService } from '../../studio/uploads/studio-uploads.service';
import { diffOf, slugify } from '../common/admin-view.util';
import { JobQueueService } from '../common/job-queue.service';

type ReleaseBody = z.output<typeof adminReleaseCreateSchema>;

/** Tanlangan kunning 00:00 i (Toshkent, UTC+5) hali kelmagan bo'lsa — rejalashtirish vaqti, aks holda null. */
export function scheduledAt(releaseDate: string | null, now = new Date()): string | null {
  if (!releaseDate) return null;
  const at = `${releaseDate}T00:00:00+05:00`;
  return new Date(at) > now ? at : null;
}

type ArtistShare = NonNullable<ReleaseBody['tracks'][number]['artistShares']>[number];

/** Ulush faqat shu qo'shiqni aytganlarga beriladi. */
function assertSharesOfPerformers(shares: ArtistShare[] | undefined, performers: string[]): void {
  if (shares?.some((s) => !performers.includes(s.artistId)))
    throw Errors.badRequest('SPLIT_HOLDER_NOT_FOUND', "Ulush faqat qo'shiqni aytganlarga beriladi");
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
    private readonly permissions: PermissionService,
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
    if (body.tracks.some((t) => t.featuredArtistIds?.includes(body.artistId)))
      throw Errors.badRequest('FEATURED_IS_PRIMARY', "Asosiy artist ishtirokchi bo'la olmaydi");
    for (const t of body.tracks)
      assertSharesOfPerformers(t.artistShares, [body.artistId, ...(t.featuredArtistIds ?? [])]);
    if (body.tracks.some((t) => t.artistShares?.length)) await this.assertMaySplit(user);
    const assetIds = [body.coverUploadId, ...body.tracks.map((t) => t.audioUploadId)];
    if (new Set(assetIds).size !== assetIds.length)
      throw Errors.badRequest('DUPLICATE_UPLOAD', "Bitta fayl ikki marta ko'rsatilgan");
    const aiAudio = body.tracks.filter((t) => t.ai).map((t) => t.audioUploadId);
    const tracks: StudioTrackInput[] = body.tracks.map(
      ({ ai: _ai, artistShares: _shares, ...t }) => {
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
      },
    );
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
      // Yuborilgandan keyin: ulushi bor trekning qoralamasini o'chirib bo'lmaydi (FK).
      for (const t of body.tracks)
        if (t.artistShares?.length)
          await this.createShares(draft.id, t.audioUploadId, t.artistShares);
      await this.audit.log({
        actorUserId: user.id,
        action: 'catalog.release.create',
        entityType: 'album',
        entityId: draft.id,
        meta: {
          artistId: body.artistId,
          tracks: tracks.length,
          rightsConfirmed: true,
          ...(body.tracks.some((t) => t.artistShares?.length)
            ? { shares: body.tracks.map((t) => t.artistShares ?? []) }
            : {}),
        },
      });
      return res;
    } catch (err) {
      await this.discard(draft.id, assetIds, user, req);
      throw err;
    }
  }

  /** Tahrirlash sahifasi: hamma o'zgarish bitta tranzaksiyada, har biri tarixga (`entity_changes`) yoziladi. */
  async updateRelease(id: string, body: AdminReleaseUpdate, user: AuthUser) {
    let featured: string[] = [];
    if (body.tracks?.some((t) => t.artistShares)) await this.assertMaySplit(user);
    try {
      featured = await this.prisma.$transaction((tx) => this.writeRelease(tx, id, body, user), {
        timeout: 30_000,
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')
        throw Errors.conflict('ISRC_CONFLICT', 'ISRC boshqa jonli trekda band');
      throw err;
    }
    const trackIds = (
      await this.prisma.releaseTrack.findMany({ where: { albumId: id }, select: { trackId: true } })
    ).map((x) => x.trackId);
    for (const [entityType, entityIds] of [
      ['album', [id]],
      ['track', trackIds],
      // Ishtirokchi qo'shilgan/olingan artistlarning sahifasi ("Qo'shiqlar", "Ishtirok") ham yangilanadi
      ['artist', featured],
    ] as const)
      await this.jobs.searchIndex({
        op: 'upsert',
        entityType,
        entityIds: [...entityIds],
        reason: 'admin_edit',
      });
    return this.releases.detail(user, id);
  }

  private async writeRelease(
    tx: Prisma.TransactionClient,
    id: string,
    body: AdminReleaseUpdate,
    user: AuthUser,
  ): Promise<string[]> {
    const featured = new Set<string>();
    const before = await tx.album.findFirst({
      where: { id, deletedAt: null },
      include: {
        releaseTracks: {
          orderBy: [{ discNumber: 'asc' }, { position: 'asc' }],
          include: { track: { include: { credits: { orderBy: { position: 'asc' } } } } },
        },
      },
    });
    if (!before) throw Errors.notFound('Reliz topilmadi');
    const { releaseTracks, ...album } = before;
    const record = async (
      entityType: 'album' | 'track',
      entityId: string,
      diff: ReturnType<typeof diffOf>,
    ) => {
      if (Object.keys(diff).length)
        await tx.entityChange.create({
          data: {
            entityType,
            entityId,
            diff: diff as Prisma.InputJsonValue,
            actorUserId: user.id,
            source: 'admin',
          },
        });
    };

    const data: Prisma.AlbumUncheckedUpdateInput = {};
    for (const k of ['title', 'type', 'genreId', 'language'] as const)
      if (body[k] !== undefined) (data as Record<string, unknown>)[k] = body[k];
    if (body.copyrightLine !== undefined) data.copyrightLine = body.copyrightLine || null;
    if (body.genreId && body.genreId !== album.genreId) {
      if (!(await tx.genre.count({ where: { id: body.genreId, isActive: true } })))
        throw Errors.badRequest('GENRE_NOT_FOUND', 'Janr topilmadi');
    }
    if (
      body.releaseDate !== undefined &&
      body.releaseDate !== album.releaseDate?.toISOString().slice(0, 10)
    )
      Object.assign(data, await this.dateChange(tx, album, body.releaseDate));
    if (body.coverUploadId) {
      await this.uploads.attachReadyImage(tx, user.id, body.coverUploadId, 'cover', {
        type: 'album',
        id,
      });
      data.coverAssetId = body.coverUploadId;
    }

    const items = new Map((body.tracks ?? []).map((t) => [t.id, t]));
    if (
      body.tracks &&
      (items.size !== body.tracks.length ||
        items.size !== releaseTracks.length ||
        releaseTracks.some((rt) => !items.has(rt.trackId)))
    )
      throw Errors.badRequest('TRACK_ORDER_MISMATCH', 'Treklar relizdagi treklar bilan mos emas');

    let explicit = false;
    for (const { track } of releaseTracks) {
      const item = items.get(track.id);
      const patch: Prisma.TrackUncheckedUpdateInput = {};
      if (item?.title !== undefined) patch.title = item.title;
      if (item?.explicit !== undefined) patch.explicit = item.explicit;
      if (item?.ai !== undefined) patch.isAi = item.ai;
      if (item?.isrc !== undefined) patch.isrc = normIsrc(item.isrc);
      // Janr va til relizdan meros: trekka alohida qiymat berilgan bo'lsa, u saqlanadi.
      if (body.genreId && track.genreId === album.genreId) patch.genreId = body.genreId;
      if (body.language && track.language === album.language) patch.language = body.language;
      explicit ||= item?.explicit ?? track.explicit;
      const diff = diffOf(track as Record<string, unknown>, patch as Record<string, unknown>);
      if (Object.keys(diff).length) await tx.track.update({ where: { id: track.id }, data: patch });
      await record('track', track.id, diff);
      await record('track', track.id, await this.writeCredits(tx, track, item));
      if (item?.featuredArtistIds)
        await record(
          'track',
          track.id,
          await this.writeFeatured(tx, track.id, item.featuredArtistIds, featured),
        );
      if (item?.artistShares)
        await record('track', track.id, await this.writeShares(tx, track, item.artistShares));
    }
    if (body.tracks) data.explicit = explicit;

    const diff = diffOf(
      album as Record<string, unknown>,
      Object.fromEntries(
        Object.entries(data).map(([k, v]) => [k, v instanceof Date ? v.toISOString() : v]),
      ),
    );
    if (Object.keys(diff).length) await tx.album.update({ where: { id }, data });
    await record('album', id, diff);

    const from = releaseTracks.map((rt) => rt.trackId);
    const to = body.tracks?.map((t) => t.id) ?? from;
    if (to.join() !== from.join()) {
      const disc = new Map(releaseTracks.map((rt) => [rt.trackId, rt.discNumber]));
      const pos = new Map<number, number>();
      await tx.releaseTrack.deleteMany({ where: { albumId: id } });
      await tx.releaseTrack.createMany({
        data: to.map((trackId) => {
          const discNumber = disc.get(trackId)!;
          pos.set(discNumber, (pos.get(discNumber) ?? 0) + 1);
          return { albumId: id, trackId, discNumber, position: pos.get(discNumber)! };
        }),
      });
      const names = new Map(releaseTracks.map((rt) => [rt.trackId, rt.track.title]));
      const show = (ids: string[]) => ids.map((x) => names.get(x)).join(' → ');
      await record('album', id, { trackOrder: { from: show(from), to: show(to) } });
    }
    return [...featured];
  }

  /** Chiqqan reliz kelajakka surilmaydi (tinglovchidan yashirinib qolardi); rejalashtirilgan — faqat kelajakka. */
  private async dateChange(
    tx: Prisma.TransactionClient,
    album: { id: string; status: string; releaseAt: Date | null },
    date: string,
  ): Promise<Prisma.AlbumUncheckedUpdateInput> {
    if (await tx.presale.count({ where: { albumId: album.id } }))
      throw Errors.conflict('RELEASE_DATE_PRESALE', "Oldindan sotuvi bor reliz sanasi o'zgarmaydi");
    const at = scheduledAt(date);
    const out = ['published', 'taken_down'].includes(album.status);
    if (out && at) throw Errors.badRequest('RELEASE_DATE_IN_FUTURE', 'Reliz allaqachon chiqqan');
    if (album.status === 'scheduled' && !at)
      throw Errors.badRequest('RELEASE_DATE_IN_PAST', "Reliz vaqti kelajakda bo'lishi kerak");
    return {
      releaseDate: new Date(`${date}T00:00:00Z`),
      releaseAt: at
        ? new Date(at)
        : album.releaseAt && out
          ? new Date(`${date}T00:00:00+05:00`)
          : null,
    };
  }

  /** Ishtirokchi (feat.) artistlar ro'yxati almashadi. `touched` — sahifasi yangilanadigan artistlar. */
  private async writeFeatured(
    tx: Prisma.TransactionClient,
    trackId: string,
    artistIds: string[],
    touched: Set<string>,
  ): Promise<ReturnType<typeof diffOf>> {
    const ids = [...new Set(artistIds)];
    const now = await tx.trackArtist.findMany({
      where: { trackId },
      orderBy: { position: 'asc' },
      include: { artist: { select: { name: true } } },
    });
    if (now.some((a) => a.role !== 'featured' && ids.includes(a.artistId)))
      throw Errors.badRequest('FEATURED_IS_PRIMARY', "Asosiy artist ishtirokchi bo'la olmaydi");
    const old = now.filter((a) => a.role === 'featured');
    if (old.map((a) => a.artistId).join() === ids.join()) return {};
    const found = await tx.artist.findMany({
      where: { id: { in: ids }, deletedAt: null },
      select: { id: true, name: true },
    });
    if (found.length !== ids.length)
      throw Errors.badRequest('ARTIST_NOT_FOUND', 'Artist topilmadi');
    await tx.trackArtist.deleteMany({ where: { trackId, role: 'featured' } });
    if (ids.length)
      await tx.trackArtist.createMany({
        data: ids.map((artistId, i) => ({
          trackId,
          artistId,
          role: 'featured' as const,
          position: i + 1,
        })),
      });
    for (const x of [...ids, ...old.map((a) => a.artistId)]) touched.add(x);
    const names = new Map(found.map((a) => [a.id, a.name]));
    return {
      featuredArtists: {
        from: old.map((a) => a.artist.name).join(', ') || null,
        to: ids.map((x) => names.get(x)).join(', ') || null,
      },
    };
  }

  /** Daromad ulushi pul qarori: platforma ulushini belgilaydigan ruxsat bilan bir xil. */
  private async assertMaySplit(user: AuthUser): Promise<void> {
    if (!(await this.permissions.has(user, 'royalty.approve'))) throw Errors.forbidden();
  }

  private async createShares(albumId: string, audioAssetId: string, shares: ArtistShare[]) {
    await this.prisma.$transaction(async (tx) => {
      const track = await tx.track.findFirstOrThrow({
        where: { audioAssetId, releaseTracks: { some: { albumId } } },
        select: { id: true, rightsHolderType: true },
      });
      await this.writeShares(tx, track, shares);
    });
  }

  /** Birga aytganlar orasida daromad ulushi. Leyblga tegishli yozuv puli leyblniki — bu yerdan bo'linmaydi. */
  private async writeShares(
    tx: Prisma.TransactionClient,
    track: { id: string; rightsHolderType: string },
    shares: ArtistShare[],
  ): Promise<ReturnType<typeof diffOf>> {
    const [performers, open] = await Promise.all([
      tx.trackArtist.findMany({
        where: { trackId: track.id },
        select: { artistId: true, artist: { select: { name: true } } },
      }),
      tx.trackRightsSplit.findMany({
        where: { trackId: track.id, validTo: null },
        orderBy: { id: 'asc' },
        include: { artist: { select: { name: true } } },
      }),
    ]);
    if (track.rightsHolderType === 'label' || open.some((s) => s.holderType === 'label'))
      throw Errors.forbidden(
        "Daromad bo'linishini faqat huquq egasi (leybl) o'zgartira oladi",
        'SPLIT_OWNER_REQUIRED',
      );
    assertSharesOfPerformers(
      shares,
      performers.map((p) => p.artistId),
    );
    const key = (l: { artistId: string | null; shareBps: number }[]) =>
      l
        .map((s) => `${s.artistId}:${s.shareBps}`)
        .sort()
        .join();
    if (key(open) === key(shares)) return {};
    await replaceTrackSplits(
      tx,
      track.id,
      shares.map((s) => ({ holderType: 'artist' as const, ...s })),
    );
    const names = new Map(performers.map((p) => [p.artistId, p.artist.name]));
    const show = (l: { name?: string; bps: number }[]) =>
      l.map((s) => `${s.name ?? '?'} ${s.bps / 100}%`).join(', ') || null;
    return {
      artistShares: {
        from: show(open.map((s) => ({ name: s.artist?.name, bps: s.shareBps }))),
        to: show(shares.map((s) => ({ name: names.get(s.artistId), bps: s.shareBps }))),
      },
    };
  }

  /** Bastakor/matn muallifi almashadi; boshqa rollar (ijrochi, prodyuser…) tegilmaydi. */
  private async writeCredits(
    tx: Prisma.TransactionClient,
    track: { id: string; credits: TrackCredit[] },
    item?: { composer?: string; lyricist?: string },
  ) {
    const diff: Record<string, { from: unknown; to: unknown }> = {};
    let next = Math.max(-1, ...track.credits.map((c) => c.position)) + 1;
    for (const role of ['composer', 'lyricist'] as const) {
      const value = item?.[role];
      if (value === undefined) continue;
      const old = track.credits.filter((c) => c.role === role);
      const names = value
        .split(',')
        .map((x) => x.trim().slice(0, 200))
        .filter(Boolean);
      const from = old.map((c) => c.name).join(', ');
      if (names.join(', ') === from) continue;
      await tx.trackCredit.deleteMany({ where: { trackId: track.id, role } });
      if (names.length)
        await tx.trackCredit.createMany({
          data: names.map((name) => ({
            trackId: track.id,
            role,
            name,
            artistId: old.find((c) => c.name === name)?.artistId ?? null,
            position: next++,
          })),
        });
      diff[role] = { from: from || null, to: names.join(', ') || null };
    }
    return diff;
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
