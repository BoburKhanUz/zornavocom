import { Injectable } from '@nestjs/common';
import { Prisma, type SlugEntityType } from '@prisma/client';
import {
  LOCALES,
  parseYoutubeId,
  type AdminListQuery,
  type catalogAlbumPatchSchema,
  type catalogArtistPatchSchema,
  type catalogTrackPatchSchema,
  type genrePatchSchema,
  type genreUpsertSchema,
  type ringtoneCreateSchema,
  type ringtonePatchSchema,
  type VideoCreate,
  type videoPatchSchema,
  type VideoReplaceFile,
} from '@zornavo/shared';
import type { z } from 'zod';
import { socialLinksSchema, type AdminArtistDetail } from '@zornavo/shared';
import {
  pendingReplacement,
  statusOnPublish,
  videoFileView,
} from '../../media-extras/video-lifecycle';
import { VideoReplacementService } from '../../media-extras/video-replacement.service';
import { StudioUploadsService } from '../../studio/uploads/studio-uploads.service';
import { maskPhone } from '../../common/security/mask.util';
import { AuditService } from '../../audit/audit.service';
import { Errors } from '../../common/errors/app-exception';
import type { AuthUser } from '../../common/security/auth-user';
import { MediaService } from '../../media/media.service';
import { PrismaService } from '../../prisma/prisma.service';
import { PermissionService } from '../../rbac/permission.service';
import { SettingsService } from '../../settings/settings.service';
import { AdminViewHelper, diffOf, iso, slugify } from '../common/admin-view.util';
import { JobQueueService } from '../common/job-queue.service';

type ArtistPatch = z.infer<typeof catalogArtistPatchSchema>;
type AlbumPatch = z.infer<typeof catalogAlbumPatchSchema>;
type TrackPatch = z.infer<typeof catalogTrackPatchSchema>;

const like = (q?: string) => (q ? { contains: q, mode: 'insensitive' as const } : undefined);
const num = (v: bigint | number | null | undefined) => Number(v ?? 0);

/**
 * Katalog admini: artistlar, albomlar, treklar, janrlar, videolar, ringtonlar. Har bir tahrir `entity_changes` ga
 * yoziladi (tarix + qaytarish), slug o'zgarsa eski slug `slug_redirects` ga qo'shiladi.
 * Olib tashlash/qaytarish (status) qo'shimcha `moderation.takedown` ruxsatini talab qiladi; mualliflik huquqi
 * sababli olib tashlangan kontent faqat takedown jarayoni (to'rt ko'z) orqali qaytariladi.
 */
@Injectable()
export class CatalogAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly permissions: PermissionService,
    private readonly jobs: JobQueueService,
    private readonly view: AdminViewHelper,
    private readonly uploads: StudioUploadsService,
    private readonly replacements: VideoReplacementService,
    private readonly media: MediaService,
    private readonly settings: SettingsService,
  ) {}

  // ------------------------------------------------------------------ artistlar

  async listArtists(q: AdminListQuery) {
    const rows = await this.prisma.artist.findMany({
      where: {
        deletedAt: null,
        ...(q.q ? { OR: [{ name: like(q.q) }, { slug: like(q.q) }] } : {}),
      },
      orderBy: { monthlyListeners: 'desc' },
      take: q.limit,
      skip: q.offset,
      select: {
        id: true,
        name: true,
        slug: true,
        verifiedAt: true,
        isAi: true,
        autoApprove: true,
        isClaimable: true,
        status: true,
        monthlyListeners: true,
        followerCount: true,
        labelLinks: { where: { status: 'active' }, select: { label: { select: { name: true } } } },
        members: {
          where: { role: 'owner' },
          take: 1,
          select: { user: { select: { displayName: true } } },
        },
        _count: { select: { trackArtists: true } },
      },
    });
    return rows.map((a) => ({
      id: a.id,
      name: a.name,
      slug: a.slug,
      verified: Boolean(a.verifiedAt),
      ai: a.isAi,
      labels: a.labelLinks.map((l) => l.label.name),
      tracks: a._count.trackArtists,
      listeners: a.monthlyListeners,
      followers: a.followerCount,
      status: a.status === 'suspended' ? ('taken_down' as const) : ('published' as const),
      autoApprove: a.autoApprove,
      isClaimable: a.isClaimable,
      account: a.members[0]?.user.displayName ?? null,
    }));
  }

  /** Tahrirlash sahifasi: profil va sahifa egasi (telefon maskalangan). */
  async artistDetail(id: string): Promise<AdminArtistDetail> {
    const file = { select: { bucket: true, storageKey: true, status: true } } as const;
    const a = await this.prisma.artist.findFirst({
      where: { id, deletedAt: null },
      include: {
        avatar: file,
        banner: file,
        members: {
          where: { role: 'owner' },
          orderBy: { createdAt: 'asc' },
          take: 1,
          include: { user: { select: { displayName: true, phone: true } } },
        },
        _count: { select: { trackArtists: true } },
      },
    });
    if (!a) throw Errors.notFound('Artist topilmadi');
    const socials = socialLinksSchema.safeParse(a.socialLinks ?? {});
    const owner = a.members[0];
    return {
      id: a.id,
      name: a.name,
      slug: a.slug,
      bio: a.bio ?? '',
      city: a.city,
      socials: socials.success ? socials.data : {},
      avatarUrl: await this.uploads.previewUrl(a.avatar),
      bannerUrl: await this.uploads.previewUrl(a.banner),
      verified: Boolean(a.verifiedAt),
      ai: a.isAi,
      status: a.status === 'suspended' ? 'taken_down' : 'published',
      tracks: a._count.trackArtists,
      account: owner
        ? {
            userId: owner.userId,
            name: owner.user.displayName,
            phone: maskPhone(owner.user.phone) ?? '',
            since: owner.createdAt.toISOString(),
          }
        : null,
    };
  }

  async patchArtist(id: string, patch: ArtistPatch, user: AuthUser) {
    const before = await this.prisma.artist.findFirst({ where: { id, deletedAt: null } });
    if (!before) throw Errors.notFound('Artist topilmadi');
    if (patch.status !== undefined) await this.requireTakedown(user);
    const data: Prisma.ArtistUncheckedUpdateInput = {};
    if (patch.name !== undefined) data.name = patch.name;
    if (patch.slug !== undefined) data.slug = patch.slug;
    if (patch.bio !== undefined) data.bio = patch.bio;
    if (patch.city !== undefined) data.city = patch.city || null;
    if (patch.socials !== undefined) data.socialLinks = patch.socials as Prisma.InputJsonValue;
    if (patch.avatarUploadId) data.avatarAssetId = patch.avatarUploadId;
    if (patch.bannerUploadId) data.bannerAssetId = patch.bannerUploadId;
    if (patch.ai !== undefined) data.isAi = patch.ai;
    if (patch.autoApprove !== undefined) data.autoApprove = patch.autoApprove;
    if (patch.isClaimable !== undefined) data.isClaimable = patch.isClaimable;
    if (patch.verified !== undefined)
      data.verifiedAt = patch.verified ? (before.verifiedAt ?? new Date()) : null;
    if (patch.status !== undefined)
      data.status = patch.status === 'taken_down' ? 'suspended' : 'active';
    await this.applyUpdate(
      'artist',
      id,
      before as unknown as Record<string, unknown>,
      data as Record<string, unknown>,
      user,
      async (tx) => {
        if (patch.slug && patch.slug !== before.slug)
          await this.redirect(tx, 'artist', before.slug, id);
        const own = { type: 'artist', id };
        if (patch.avatarUploadId)
          await this.uploads.attachReadyImage(tx, user.id, patch.avatarUploadId, 'avatar', own);
        if (patch.bannerUploadId)
          await this.uploads.attachReadyImage(tx, user.id, patch.bannerUploadId, 'banner', own);
        await tx.artist.update({ where: { id }, data });
      },
    );
    await this.jobs.searchIndex({
      op: patch.status === 'taken_down' ? 'delete' : 'upsert',
      entityType: 'artist',
      entityIds: [id],
      reason: patch.status !== undefined ? 'admin_status' : 'admin_edit',
    });
    return (
      (await this.listArtists({ q: before.slug, limit: 200, offset: 0 })).find(
        (a) => a.id === id,
      ) ?? { id }
    );
  }

  // ------------------------------------------------------------------ albomlar

  async listAlbums(q: AdminListQuery) {
    const rows = await this.prisma.album.findMany({
      where: { deletedAt: null, ...(q.q ? { OR: [{ title: like(q.q) }, { upc: q.q }] } : {}) },
      orderBy: { createdAt: 'desc' },
      take: q.limit,
      skip: q.offset,
      select: {
        id: true,
        title: true,
        slug: true,
        type: true,
        status: true,
        upc: true,
        explicit: true,
        releaseAt: true,
        releaseDate: true,
        publishedAt: true,
        createdAt: true,
        coverAssetId: true,
        artists: { select: { artist: { select: { name: true } } }, orderBy: { position: 'asc' } },
        releaseTracks: { select: { track: { select: { playCount: true } } } },
      },
    });
    const covers = await this.view.assetUrls(rows.map((a) => a.coverAssetId));
    return rows.map((a) => ({
      id: a.id,
      title: a.title,
      slug: a.slug,
      artist: a.artists.map((x) => x.artist.name).join(', '),
      type: a.type,
      tracks: a.releaseTracks.length,
      releasedAt: (a.releaseAt ?? a.publishedAt ?? a.releaseDate ?? a.createdAt).toISOString(),
      streams: a.releaseTracks.reduce((s, rt) => s + num(rt.track.playCount), 0),
      status: a.status,
      upc: a.upc,
      explicit: a.explicit,
      coverUrl: (a.coverAssetId && covers.get(a.coverAssetId)) || null,
    }));
  }

  async patchAlbum(id: string, patch: AlbumPatch, user: AuthUser) {
    const before = await this.prisma.album.findFirst({ where: { id, deletedAt: null } });
    if (!before) throw Errors.notFound('Albom topilmadi');
    const data: Prisma.AlbumUncheckedUpdateInput = {};
    for (const k of ['title', 'slug', 'type', 'explicit', 'upc', 'genreId'] as const)
      if (patch[k] !== undefined) (data as Record<string, unknown>)[k] = patch[k];
    if (patch.releaseAt !== undefined)
      data.releaseAt = patch.releaseAt ? new Date(patch.releaseAt) : null;
    if (patch.status !== undefined)
      Object.assign(
        data,
        await this.statusChange(user, before, patch.status, patch.takedownReason),
      );
    await this.applyUpdate(
      'album',
      id,
      before as unknown as Record<string, unknown>,
      data as Record<string, unknown>,
      user,
      async (tx) => {
        if (patch.slug && patch.slug !== before.slug)
          await this.redirect(tx, 'album', before.slug, id);
        await tx.album.update({ where: { id }, data });
        if (patch.status === 'taken_down') {
          await tx.track.updateMany({
            where: {
              releaseTracks: { some: { albumId: id } },
              status: { in: ['published', 'scheduled'] },
              NOT: {
                releaseTracks: {
                  some: {
                    albumId: { not: id },
                    album: { status: { in: ['published', 'scheduled'] } },
                  },
                },
              },
            },
            data: {
              status: 'taken_down',
              takenDownAt: new Date(),
              takedownReason: patch.takedownReason ?? 'policy_violation',
            },
          });
        }
      },
    );
    await this.jobs.searchIndex({
      op: patch.status === 'taken_down' ? 'delete' : 'upsert',
      entityType: 'album',
      entityIds: [id],
      reason: patch.status !== undefined ? 'admin_status' : 'admin_edit',
    });
    return (
      (await this.listAlbums({ q: patch.title ?? before.title, limit: 200, offset: 0 })).find(
        (a) => a.id === id,
      ) ?? { id }
    );
  }

  // ------------------------------------------------------------------ treklar

  async listTracks(q: AdminListQuery) {
    const rows = await this.prisma.track.findMany({
      where: {
        deletedAt: null,
        ...(q.q ? { OR: [{ title: like(q.q) }, { isrc: q.q.toUpperCase() }] } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: q.limit,
      skip: q.offset,
      select: {
        id: true,
        title: true,
        slug: true,
        version: true,
        durationMs: true,
        playCount: true,
        explicit: true,
        isAi: true,
        isrc: true,
        status: true,
        genre: { select: { slug: true, nameI18n: true } },
        artists: {
          select: { artist: { select: { name: true, isAi: true } } },
          orderBy: { position: 'asc' },
        },
        releaseTracks: {
          where: { album: { deletedAt: null } },
          select: { album: { select: { id: true, title: true } } },
          take: 1,
        },
      },
    });
    return rows.map((t) => this.trackRow(t));
  }

  private trackRow(t: {
    id: string;
    title: string;
    slug: string;
    durationMs: number;
    playCount: bigint;
    explicit: boolean;
    isAi: boolean;
    isrc: string | null;
    status: string;
    genre: { slug: string; nameI18n: Prisma.JsonValue } | null;
    artists: { artist: { name: string; isAi: boolean } }[];
    releaseTracks: { album: { id: string; title: string } }[];
  }) {
    const gn = (t.genre?.nameI18n ?? {}) as Record<string, string>;
    return {
      id: t.id,
      title: t.title,
      slug: t.slug,
      artist: t.artists.map((x) => x.artist.name).join(', '),
      album: t.releaseTracks[0]?.album.title ?? '',
      albumId: t.releaseTracks[0]?.album.id ?? null,
      genre: gn['uz-Latn'] ?? t.genre?.slug ?? '',
      durationSec: Math.round(t.durationMs / 1000),
      streams: num(t.playCount),
      explicit: t.explicit,
      ai: t.isAi,
      artistAi: t.artists.some((x) => x.artist.isAi),
      isrc: t.isrc ?? '',
      status: t.status,
    };
  }

  async patchTrack(id: string, patch: TrackPatch, user: AuthUser) {
    const before = await this.prisma.track.findFirst({ where: { id, deletedAt: null } });
    if (!before) throw Errors.notFound('Trek topilmadi');
    const data: Prisma.TrackUncheckedUpdateInput = {};
    for (const k of [
      'title',
      'slug',
      'version',
      'isrc',
      'explicit',
      'genreId',
      'commentsEnabled',
    ] as const)
      if (patch[k] !== undefined) (data as Record<string, unknown>)[k] = patch[k];
    if (patch.ai !== undefined) data.isAi = patch.ai;
    if (patch.status !== undefined)
      Object.assign(
        data,
        await this.statusChange(user, before, patch.status, patch.takedownReason),
      );
    try {
      await this.applyUpdate(
        'track',
        id,
        before as unknown as Record<string, unknown>,
        data as Record<string, unknown>,
        user,
        async (tx) => {
          if (patch.slug && patch.slug !== before.slug)
            await this.redirect(tx, 'track', before.slug, id);
          await tx.track.update({ where: { id }, data });
        },
      );
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')
        throw Errors.conflict('ISRC_CONFLICT', 'ISRC boshqa jonli trekda band');
      throw err;
    }
    await this.jobs.searchIndex({
      op: patch.status === 'taken_down' ? 'delete' : 'upsert',
      entityType: 'track',
      entityIds: [id],
      reason: patch.status !== undefined ? 'admin_status' : 'admin_edit',
    });
    const row = await this.prisma.track.findUniqueOrThrow({
      where: { id },
      select: {
        id: true,
        title: true,
        slug: true,
        durationMs: true,
        playCount: true,
        explicit: true,
        isAi: true,
        isrc: true,
        status: true,
        genre: { select: { slug: true, nameI18n: true } },
        artists: { select: { artist: { select: { name: true, isAi: true } } } },
        releaseTracks: {
          where: { album: { deletedAt: null } },
          select: { album: { select: { id: true, title: true } } },
          take: 1,
        },
      },
    });
    return this.trackRow(row);
  }

  private async requireTakedown(user: AuthUser) {
    if (!(await this.permissions.has(user, 'moderation.takedown')))
      throw Errors.forbidden('Olib tashlash uchun moderation.takedown ruxsati kerak');
  }

  private async statusChange(
    user: AuthUser,
    before: { status: string; takedownReason: string | null; publishedAt: Date | null },
    to: 'published' | 'taken_down',
    reason?: string,
  ) {
    await this.requireTakedown(user);
    if (to === 'taken_down') {
      if (before.status !== 'published' && before.status !== 'scheduled')
        throw Errors.conflict('INVALID_STATUS', "Faqat e'lon qilingan kontent olib tashlanadi");
      return {
        status: 'taken_down' as const,
        takenDownAt: new Date(),
        takedownReason: (reason ?? 'policy_violation') as never,
      };
    }
    if (before.status !== 'taken_down')
      throw Errors.conflict('INVALID_STATUS', 'Kontent olib tashlanmagan');
    if (before.takedownReason === 'copyright')
      throw Errors.conflict(
        'TAKEDOWN_RESTORE_REQUIRES_APPROVAL',
        "Mualliflik huquqi bo'yicha olib tashlangan — takedown jarayoni orqali qaytaring",
      );
    return {
      status: 'published' as const,
      takenDownAt: null,
      takedownReason: null,
      publishedAt: before.publishedAt ?? new Date(),
    };
  }

  // ------------------------------------------------------------------ janrlar

  async listGenres() {
    const rows = await this.prisma.genre.findMany({
      orderBy: { sortOrder: 'asc' },
      take: 500,
      include: { _count: { select: { tracks: true } } },
    });
    return rows.map((g) => this.genreRow(g, g._count.tracks));
  }

  private genreRow(
    g: { id: string; slug: string; nameI18n: Prisma.JsonValue; isActive: boolean },
    trackCount: number,
  ) {
    const n = (g.nameI18n ?? {}) as Record<string, string>;
    return {
      id: g.id,
      slug: g.slug,
      names: Object.fromEntries(LOCALES.map((l) => [l, n[l] ?? n['uz-Latn'] ?? g.slug])),
      trackCount,
      active: g.isActive,
    };
  }

  async createGenre(body: z.infer<typeof genreUpsertSchema>, user: AuthUser) {
    try {
      const g = await this.prisma.genre.create({
        data: { slug: body.slug, nameI18n: body.names, isActive: body.active },
      });
      await this.audit.recordChange({
        entityType: 'genre',
        entityId: g.id,
        diff: { created: { from: null, to: body.slug } },
        actorUserId: user.id,
        source: 'admin',
      });
      return this.genreRow(g, 0);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')
        throw Errors.conflict('SLUG_TAKEN', 'Bu slug band');
      throw err;
    }
  }

  async patchGenre(id: string, body: z.infer<typeof genrePatchSchema>, user: AuthUser) {
    const before = await this.prisma.genre.findUnique({ where: { id } });
    if (!before) throw Errors.notFound('Janr topilmadi');
    const data: Prisma.GenreUpdateInput = {};
    if (body.slug !== undefined) data.slug = body.slug;
    if (body.names !== undefined)
      data.nameI18n = { ...((before.nameI18n ?? {}) as object), ...body.names };
    if (body.active !== undefined) data.isActive = body.active;
    await this.applyUpdate(
      'genre',
      id,
      before as unknown as Record<string, unknown>,
      data as Record<string, unknown>,
      user,
      (tx) => tx.genre.update({ where: { id }, data }),
    );
    const g = await this.prisma.genre.findUniqueOrThrow({
      where: { id },
      include: { _count: { select: { tracks: true } } },
    });
    return this.genreRow(g, g._count.tracks);
  }

  // ------------------------------------------------------------------ videolar

  async listVideos(q: AdminListQuery) {
    const rows = await this.prisma.video.findMany({
      where: { deletedAt: null, ...(q.q ? { title: like(q.q) } : {}) },
      orderBy: { createdAt: 'desc' },
      take: q.limit,
      skip: q.offset,
      select: {
        id: true,
        title: true,
        type: true,
        source: true,
        youtubeVideoId: true,
        status: true,
        explicit: true,
        viewCount: true,
        createdAt: true,
        trackId: true,
        track: { select: { title: true } },
        ownerArtistId: true,
        ownerArtist: { select: { name: true } },
        ownerLabel: { select: { name: true } },
        thumbnail: { select: { bucket: true, storageKey: true, status: true } },
        original: { select: { status: true, errorMessage: true } },
        metadata: true,
      },
    });
    return Promise.all(
      rows.map(async ({ track, ownerArtist, ownerArtistId, ownerLabel, thumbnail, ...row }) => {
        const { original, metadata, ...v } = row;
        return {
          ...v,
          ...videoFileView({ ...v, original, metadata }),
          artist: ownerArtist?.name ?? ownerLabel?.name ?? '',
          artistId: ownerArtistId,
          trackTitle: track?.title ?? null,
          thumbnailUrl:
            (await this.uploads.previewUrl(thumbnail)) ??
            (v.youtubeVideoId ? `https://i.ytimg.com/vi/${v.youtubeVideoId}/hqdefault.jpg` : null),
          viewCount: num(v.viewCount),
          createdAt: v.createdAt.toISOString(),
        };
      }),
    );
  }

  /** Klipning hozirgi fayli (holatidan qat'i nazar — e'lon qilishdan oldin ko'rish uchun). YouTube — 404. */
  async videoPreview(id: string): Promise<{ url: string; expiresAt: string }> {
    const v = await this.prisma.video.findFirst({
      where: { id, deletedAt: null, source: 'upload' },
      select: { originalAssetId: true },
    });
    if (!v) throw Errors.notFound('Video topilmadi');
    const ttl = await this.settings.get('moderation_preview_ttl_sec');
    const url = await this.media.signVideoMaster(v.originalAssetId, ttl);
    if (!url) throw Errors.notFound('Video hali tayyor emas', 'VIDEO_NOT_READY');
    return { url, expiresAt: new Date(Date.now() + ttl * 1000).toISOString() };
  }

  /** Admin videosi: YouTube havolasi yoki yuklangan fayl (media_asset). Admin yaratgani darhol e'lon qilinishi
   * mumkin; fayl hali tayyorlanayotgan bo'lsa — `scheduled`, tayyor bo'lgach o'zi ochiladi. */
  async createVideo(body: VideoCreate, user: AuthUser) {
    const artist = await this.prisma.artist.findFirst({
      where: { id: body.artistId, deletedAt: null },
      select: { id: true },
    });
    if (!artist) throw Errors.notFound('Artist topilmadi');
    if (
      body.trackId &&
      !(await this.prisma.track.findFirst({
        where: { id: body.trackId, deletedAt: null },
        select: { id: true },
      }))
    )
      throw Errors.notFound('Trek topilmadi');
    await this.requireAsset(body.originalAssetId);
    await this.requireAsset(body.thumbnailAssetId);
    const youtubeVideoId = body.youtubeUrl ? parseYoutubeId(body.youtubeUrl) : null;
    const status = body.publish
      ? await statusOnPublish(this.prisma, {
          source: youtubeVideoId ? 'youtube' : 'upload',
          originalAssetId: body.originalAssetId ?? null,
        })
      : 'draft';
    const v = await this.prisma.video.create({
      data: {
        title: body.title,
        slug: `${slugify(body.title)}-${Date.now().toString(36)}`,
        type: body.type,
        source: youtubeVideoId ? 'youtube' : 'upload',
        youtubeVideoId,
        originalAssetId: body.originalAssetId ?? null,
        thumbnailAssetId: body.thumbnailAssetId ?? null,
        trackId: body.trackId ?? null,
        explicit: body.explicit,
        status,
        publishedAt: status === 'published' ? new Date() : null,
        rightsHolderType: 'artist',
        ownerArtistId: body.artistId,
        uploadedByUserId: user.id,
      },
    });
    await this.prisma.videoArtist.create({
      data: { videoId: v.id, artistId: body.artistId, role: 'primary' },
    });
    await this.audit.recordChange({
      entityType: 'video',
      entityId: v.id,
      diff: { created: { from: null, to: v.title } },
      actorUserId: user.id,
      source: 'admin',
    });
    if (body.publish)
      await this.jobs.searchIndex({
        op: 'upsert',
        entityType: 'video',
        entityIds: [v.id],
        reason: 'admin_create',
      });
    return {
      id: v.id,
      title: v.title,
      source: v.source,
      youtubeVideoId: v.youtubeVideoId,
      status: v.status,
    };
  }

  private async requireAsset(assetId: string | null | undefined) {
    if (!assetId) return;
    const a = await this.prisma.mediaAsset.findFirst({
      where: { id: assetId, deletedAt: null, status: { in: ['uploaded', 'processing', 'ready'] } },
      select: { id: true },
    });
    if (!a) throw Errors.badRequest('ASSET_NOT_READY', 'Fayl yuklanmagan', { assetId });
  }

  async patchVideo(id: string, body: z.infer<typeof videoPatchSchema>, user: AuthUser) {
    const before = await this.prisma.video.findFirst({ where: { id, deletedAt: null } });
    if (!before) throw Errors.notFound('Video topilmadi');
    const data: Prisma.VideoUncheckedUpdateInput = {};
    if (body.title !== undefined) data.title = body.title;
    if (body.explicit !== undefined) data.explicit = body.explicit;
    if (body.type !== undefined) data.type = body.type;
    if (body.trackId !== undefined) {
      if (
        body.trackId &&
        !(await this.prisma.track.findFirst({
          where: { id: body.trackId, deletedAt: null },
          select: { id: true },
        }))
      )
        throw Errors.notFound('Trek topilmadi');
      data.trackId = body.trackId;
    }
    if (body.youtubeUrl !== undefined) {
      if (before.source !== 'youtube')
        throw Errors.badRequest('VALIDATION_ERROR', 'Bu video fayl sifatida yuklangan');
      data.youtubeVideoId = parseYoutubeId(body.youtubeUrl);
    }
    if (body.thumbnailAssetId !== undefined) {
      await this.requireAsset(body.thumbnailAssetId);
      data.thumbnailAssetId = body.thumbnailAssetId;
    }
    const newArtist =
      body.artistId !== undefined && body.artistId !== before.ownerArtistId ? body.artistId : null;
    if (newArtist) {
      if (before.rightsHolderType !== 'artist')
        throw Errors.badRequest('VALIDATION_ERROR', "Leybl videosida sanʼatkor o'zgartirilmaydi");
      const artist = await this.prisma.artist.findFirst({
        where: { id: newArtist, deletedAt: null },
        select: { id: true },
      });
      if (!artist) throw Errors.notFound('Artist topilmadi');
      data.ownerArtistId = newArtist;
    }
    if (body.status !== undefined) {
      if (body.status === 'published') {
        // Studio almashtirayotgan (hali moderatsiyadan o'tmagan) fayl admin nashri orqali chiqib ketmasin.
        if (before.status === 'draft' && pendingReplacement(before.metadata)?.origin === 'studio')
          throw Errors.conflict('VIDEO_REPLACEMENT_PENDING', 'Yangi fayl hali tayyorlanmoqda');
        const next = await statusOnPublish(this.prisma, before);
        // Allaqachon navbatda (fayl tayyor bo'lishini kutmoqda) — takroriy bosish xato emas.
        const waiting = before.status === 'scheduled' && next === 'scheduled';
        if (!waiting) {
          if (before.status !== 'draft')
            Object.assign(data, await this.statusChange(user, before, 'published'));
          data.status = next;
          data.publishedAt =
            next === 'published' ? (before.publishedAt ?? new Date()) : before.publishedAt;
        }
      } else Object.assign(data, await this.statusChange(user, before, body.status));
    }
    await this.applyUpdate(
      'video',
      id,
      before as unknown as Record<string, unknown>,
      data as Record<string, unknown>,
      user,
      async (tx) => {
        if (newArtist) {
          await tx.videoArtist.deleteMany({
            where: { videoId: id, OR: [{ role: 'primary' }, { artistId: newArtist }] },
          });
          await tx.videoArtist.create({
            data: { videoId: id, artistId: newArtist, role: 'primary' },
          });
        }
        await tx.video.update({ where: { id }, data });
      },
    );
    // Qidiruv indeksi (W34): takedown — o'chirish, boshqasi — qayta o'qish (ko'rinmas bo'lsa indeksdan chiqadi).
    await this.jobs.searchIndex({
      op: data.status === 'taken_down' ? 'delete' : 'upsert',
      entityType: 'video',
      entityIds: [id],
      reason: body.status !== undefined ? 'admin_status' : 'admin_edit',
    });
    return { id, ...body, status: (data.status as string | undefined) ?? before.status };
  }

  /** Yuklangan klip faylini almashtirish: eskisi yangisi tayyor bo'lguncha ijro etiladi (`video-lifecycle.ts`). */
  async replaceVideoFile(id: string, body: VideoReplaceFile, user: AuthUser) {
    const r = await this.replacements.replace(user, id, body.originalAssetId, 'admin');
    await this.audit.recordChange({
      entityType: 'video',
      entityId: id,
      diff: { originalAssetId: { from: r.previousAssetId, to: body.originalAssetId } },
      actorUserId: user.id,
      source: 'admin',
    });
    if (r.switched)
      await this.jobs.searchIndex({
        op: 'upsert',
        entityType: 'video',
        entityIds: [id],
        reason: 'admin_status',
      });
    return { id, switched: r.switched };
  }

  // ------------------------------------------------------------------ ringtonlar

  async listRingtones(q: AdminListQuery) {
    const rows = await this.prisma.ringtone.findMany({
      where: { deletedAt: null, ...(q.q ? { title: like(q.q) } : {}) },
      orderBy: { createdAt: 'desc' },
      take: q.limit,
      skip: q.offset,
      select: {
        id: true,
        title: true,
        status: true,
        startMs: true,
        durationMs: true,
        downloadCount: true,
        trackId: true,
        track: { select: { title: true, durationMs: true } },
        artist: { select: { name: true } },
      },
    });
    return rows.map(({ track, ...r }) => ({
      ...r,
      startMs: r.startMs ?? 0,
      artist: r.artist?.name ?? '',
      trackTitle: track?.title ?? null,
      trackDurationMs: track?.durationMs ?? null,
    }));
  }

  /** Ringtone trek bo'lagidan: worker `audio_ringtone` faylini kesib tayyorlaydi (status draft → published). */
  async createRingtone(body: z.infer<typeof ringtoneCreateSchema>, user: AuthUser) {
    const t = await this.prisma.track.findFirst({
      where: { id: body.trackId, deletedAt: null },
      select: { id: true, durationMs: true, ownerArtistId: true },
    });
    if (!t) throw Errors.notFound('Trek topilmadi');
    if (body.startMs + body.durationMs > t.durationMs)
      throw Errors.badRequest('RINGTONE_OUT_OF_RANGE', "Bo'lak trek davomiyligidan oshadi");
    const r = await this.prisma.ringtone.create({
      data: {
        title: body.title,
        trackId: t.id,
        artistId: t.ownerArtistId,
        startMs: body.startMs,
        durationMs: body.durationMs,
        status: body.publish ? 'published' : 'draft',
        createdByUserId: user.id,
      },
    });
    await this.audit.recordChange({
      entityType: 'ringtone',
      entityId: r.id,
      diff: { created: { from: null, to: r.title } },
      actorUserId: user.id,
      source: 'admin',
    });
    return r;
  }

  async patchRingtone(id: string, body: z.infer<typeof ringtonePatchSchema>, user: AuthUser) {
    const row = await this.prisma.ringtone.findFirst({
      where: { id, deletedAt: null },
      include: { track: { select: { durationMs: true } } },
    });
    if (!row) throw Errors.notFound('Ringtone topilmadi');
    const { track, ...before } = row;
    if (body.status === 'taken_down') await this.requireTakedown(user);
    const startMs = body.startMs ?? before.startMs ?? 0;
    const durationMs = body.durationMs ?? before.durationMs;
    const recut = startMs !== (before.startMs ?? 0) || durationMs !== before.durationMs;
    if (recut && track && startMs + durationMs > track.durationMs)
      throw Errors.badRequest('RINGTONE_OUT_OF_RANGE', "Bo'lak trek davomiyligidan oshadi");
    const data = {
      ...(recut ? { startMs, durationMs } : {}),
      ...(body.title !== undefined ? { title: body.title } : {}),
      ...(body.status !== undefined ? { status: body.status } : {}),
    };
    await this.applyUpdate(
      'ringtone',
      id,
      before as unknown as Record<string, unknown>,
      data,
      user,
      async (tx) => {
        // Eski kesmalar bekor: worker (dispatcher) yangi bo'lakni o'zi kesadi.
        if (recut)
          await tx.mediaAsset.updateMany({
            where: {
              kind: 'audio_ringtone',
              deletedAt: null,
              metadata: { path: ['ringtoneId'], equals: id },
            },
            data: { status: 'deleted', deletedAt: new Date() },
          });
        await tx.ringtone.update({ where: { id }, data });
      },
    );
    return { id, ...data };
  }

  // ------------------------------------------------------------------ umumiy

  /** O'zgarish + entity_changes bitta tranzaksiyada. O'zgarish bo'lmasa hech narsa yozilmaydi. */
  async applyUpdate(
    entityType: string,
    id: string,
    before: Record<string, unknown>,
    data: Record<string, unknown>,
    user: AuthUser,
    write: (tx: Prisma.TransactionClient) => Promise<unknown>,
    source = 'admin',
  ) {
    const plain = Object.fromEntries(
      Object.entries(data).map(([k, v]) => [k, v instanceof Date ? v.toISOString() : v]),
    );
    const diff = diffOf(before, plain);
    if (!Object.keys(diff).length) return;
    try {
      await this.prisma.$transaction(async (tx) => {
        await write(tx);
        await tx.entityChange.create({
          data: {
            entityType,
            entityId: id,
            diff: diff as Prisma.InputJsonValue,
            actorUserId: user.id,
            source,
          },
        });
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002' &&
        'slug' in data
      )
        throw Errors.conflict('SLUG_TAKEN', 'Bu slug band');
      throw err;
    }
  }

  async redirect(
    tx: Prisma.TransactionClient,
    entityType: SlugEntityType,
    oldSlug: string,
    entityId: string,
  ) {
    await tx.slugRedirect.upsert({
      where: { entityType_oldSlug: { entityType, oldSlug } },
      create: { entityType, oldSlug, entityId },
      update: { entityId },
    });
  }

  static isoOrNull = iso;
}
