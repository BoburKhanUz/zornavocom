import { Inject, Injectable } from '@nestjs/common';
import {
  Prisma,
  type ContentStatus,
  type ModerationItem,
  type ModerationStatus,
  type ModerationTargetType,
} from '@prisma/client';
import type {
  AdminModerationItem,
  ModerationDecide,
  ModerationDecideResult,
  ModerationQueueQuery,
} from '@zornavo/shared';
import type Redis from 'ioredis';
import { AuditService } from '../../audit/audit.service';
import { replaceFeaturedArtists } from '../../catalog/featured-artists';
import { ReleaseService } from '../../catalog/release.service';
import { AppException, Errors } from '../../common/errors/app-exception';
import type { AuthUser } from '../../common/security/auth-user';
import { MediaService } from '../../media/media.service';
import { lockVideo, statusOnPublish } from '../../media-extras/video-lifecycle';
import {
  replacementAssetOf,
  VideoReplacementService,
} from '../../media-extras/video-replacement.service';
import { PrismaService } from '../../prisma/prisma.service';
import { REDIS } from '../../redis/redis.module';
import { SettingsService } from '../../settings/settings.service';
import { AdminViewHelper, iso } from '../common/admin-view.util';
import { JobQueueService } from '../common/job-queue.service';
import { buildChecks, type AutoChecks, type TrackCheckInput } from './moderation-checks';

const OPEN: ModerationStatus[] = ['pending', 'in_review', 'escalated', 'changes_requested'];
const LIVE: ContentStatus[] = ['scheduled', 'published'];
const lockKey = (id: string) => `admin:mod:lock:${id}`;

/** Trek reviziyasida moderator tasdiqlagach qo'llanadigan maydonlar (boshqa maydonlar e'tiborsiz). */
const TRACK_REVISION_FIELDS = [
  'title',
  'version',
  'explicit',
  'language',
  'genreId',
  'isrc',
  'previewStartMs',
  'bpm',
  'musicalKey',
] as const;
const ALBUM_REVISION_FIELDS = [
  'title',
  'description',
  'explicit',
  'genreId',
  'language',
  'copyrightLine',
  'phonographicLine',
  'upc',
] as const;

/**
 * Artist/leybl profil o'zgarishi taklifi. Studio (studio-profile.service) `{ proposed: { stageName, avatarUploadId,
 * bannerUploadId }, current: { stageName } }` yozadi; eski elementlar tekis `{ name, bio }` ko'rinishida bo'lishi mumkin.
 */
export interface ProfileProposal {
  name?: string;
  bio?: string | null;
  avatarAssetId?: string;
  bannerAssetId?: string;
}
export function profileProposal(snapshot: unknown): ProfileProposal {
  const snap = (snapshot && typeof snapshot === 'object' ? snapshot : {}) as Record<
    string,
    unknown
  >;
  const proposed = (
    snap.proposed && typeof snap.proposed === 'object' ? snap.proposed : {}
  ) as Record<string, unknown>;
  const out: ProfileProposal = {};
  const name =
    typeof proposed.stageName === 'string'
      ? proposed.stageName
      : typeof snap.name === 'string'
        ? snap.name
        : undefined;
  if (name !== undefined) out.name = name;
  const bio = 'bio' in proposed ? proposed.bio : 'bio' in snap ? snap.bio : undefined;
  if (typeof bio === 'string' || bio === null) out.bio = bio;
  if (typeof proposed.avatarUploadId === 'string') out.avatarAssetId = proposed.avatarUploadId;
  if (typeof proposed.bannerUploadId === 'string') out.bannerAssetId = proposed.bannerUploadId;
  return out;
}

/** Trek reviziyasida taklif qilingan ishtirokchi artistlar (o'zgarmagan bo'lsa `null`). */
const proposedFeatured = (payload: unknown): string[] | null => {
  const ids = (payload as { featuredArtistIds?: unknown } | null)?.featuredArtistIds;
  return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : null;
};

type UiType = AdminModerationItem['type'];
/** auth.service yangi foydalanuvchiga beradigan standart ism. */
const DEFAULT_DISPLAY_NAME = 'Tinglovchi';

const UI_TYPE: Partial<Record<ModerationTargetType, UiType>> = {
  track: 'track',
  track_revision: 'track',
  lyrics: 'track',
  ringtone: 'track',
  album: 'album',
  album_revision: 'album',
  video: 'video',
  comment: 'comment',
  artist: 'profile',
  label: 'profile',
  user: 'profile',
  artist_claim: 'profile',
  playlist: 'profile',
};

const trackSelect = {
  id: true,
  title: true,
  isrc: true,
  durationMs: true,
  explicit: true,
  status: true,
  audioAssetId: true,
  coverAssetId: true,
  releaseAt: true,
  genreId: true,
  version: true,
  language: true,
  ownerArtistId: true,
  ownerLabelId: true,
  audio: {
    select: { loudnessLufs: true, fingerprintMatches: { select: { score: true, verdict: true } } },
  },
  cover: { select: { width: true, height: true, storageKey: true } },
  artists: {
    select: { artistId: true, role: true, artist: { select: { name: true, verifiedAt: true } } },
    orderBy: { position: 'asc' },
  },
} satisfies Prisma.TrackSelect;
type TrackRow = Prisma.TrackGetPayload<{ select: typeof trackSelect }>;

/** Klip faylini almashtirish elementi: eski va yangi fayl nomi (moderator farqni ko'radi). */
function replacedFileRow(snapshot: unknown) {
  const s = (snapshot ?? {}) as { fileName?: string | null; previousFileName?: string | null };
  return { field: 'videoFile', before: s.previousFileName ?? null, after: s.fileName ?? '—' };
}

/**
 * Moderatsiya navbati: ro'yxat, qulflash (claim), qaror (tasdiq / rad / o'zgartirish so'rash), reviziyalarni qo'llash,
 * ISRC to'qnashuvi va tasdiqdan keyingi ishlar (qidiruv indeksi, obunachilarga bildirishnoma).
 * Status qoidalari `ReleaseService` da (reliz → treklar), bu yerda faqat admin oqimi.
 */
@Injectable()
export class ModerationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly releases: ReleaseService,
    private readonly media: MediaService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly jobs: JobQueueService,
    private readonly view: AdminViewHelper,
    private readonly videoFiles: VideoReplacementService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  // ------------------------------------------------------------------ ro'yxat

  async list(q: ModerationQueueQuery, viewer: AuthUser): Promise<AdminModerationItem[]> {
    const statusWhere: Prisma.ModerationItemWhereInput =
      q.status === 'open'
        ? { status: { in: OPEN } }
        : q.status === 'resolved'
          ? { status: { in: ['approved', 'rejected', 'cancelled'] } }
          : { status: q.status };
    const rows = await this.prisma.moderationItem.findMany({
      where: {
        ...statusWhere,
        ...(q.type
          ? { targetType: q.type }
          : { targetType: { notIn: ['partner_application', 'ad_creative'] } }),
        ...(q.priority
          ? q.priority === 'high'
            ? { priority: { gt: 0 } }
            : { priority: { lte: 0 } }
          : {}),
        ...(q.mine ? { assignedToId: viewer.id } : {}),
      },
      orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }],
      take: q.limit,
      skip: q.offset,
    });
    return this.toViews(rows);
  }

  async get(id: string): Promise<AdminModerationItem> {
    const row = await this.prisma.moderationItem.findUnique({ where: { id } });
    if (!row) throw Errors.notFound('Moderatsiya elementi topilmadi');
    return (await this.toViews([row]))[0]!;
  }

  private async toViews(rows: ModerationItem[]): Promise<AdminModerationItem[]> {
    const ids = (t: ModerationTargetType[]) =>
      rows.filter((r) => t.includes(r.targetType)).map((r) => r.targetId);
    const [
      albums,
      tracks,
      videos,
      comments,
      artists,
      labels,
      trackRevs,
      albumRevs,
      lyricsRows,
      ringtones,
    ] = await Promise.all([
      this.prisma.album.findMany({
        where: { id: { in: ids(['album']) } },
        select: {
          id: true,
          title: true,
          type: true,
          explicit: true,
          coverAssetId: true,
          ownerArtistId: true,
          ownerLabelId: true,
          cover: { select: { width: true, height: true } },
          artists: { select: { artist: { select: { name: true } } }, orderBy: { position: 'asc' } },
          releaseTracks: {
            select: { track: { select: trackSelect } },
            orderBy: [{ discNumber: 'asc' }, { position: 'asc' }],
          },
        },
      }),
      this.prisma.track.findMany({ where: { id: { in: ids(['track']) } }, select: trackSelect }),
      this.prisma.video.findMany({
        where: { id: { in: ids(['video']) } },
        select: {
          id: true,
          title: true,
          explicit: true,
          youtubeVideoId: true,
          originalAssetId: true,
          durationMs: true,
          thumbnailAssetId: true,
          ownerArtist: { select: { name: true } },
        },
      }),
      this.prisma.comment.findMany({
        where: { id: { in: ids(['comment']) } },
        select: {
          id: true,
          body: true,
          user: { select: { displayName: true } },
          track: { select: { title: true } },
        },
      }),
      this.prisma.artist.findMany({
        where: { id: { in: ids(['artist']) } },
        select: { id: true, name: true, bio: true, autoApprove: true },
      }),
      this.prisma.label.findMany({
        where: { id: { in: ids(['label']) } },
        select: { id: true, name: true, description: true, autoApprove: true },
      }),
      this.prisma.trackRevision.findMany({
        where: { id: { in: ids(['track_revision']) } },
        include: { track: { select: trackSelect } },
      }),
      this.prisma.albumRevision.findMany({
        where: { id: { in: ids(['album_revision']) } },
        include: {
          album: {
            select: {
              id: true,
              title: true,
              type: true,
              description: true,
              explicit: true,
              genreId: true,
              language: true,
              copyrightLine: true,
              phonographicLine: true,
              upc: true,
              coverAssetId: true,
            },
          },
        },
      }),
      this.prisma.lyrics.findMany({
        where: { id: { in: ids(['lyrics']) } },
        select: {
          id: true,
          language: true,
          plainText: true,
          syncedLrc: true,
          track: {
            select: {
              title: true,
              explicit: true,
              artists: {
                select: { artist: { select: { name: true } } },
                orderBy: { position: 'asc' },
              },
            },
          },
        },
      }),
      this.prisma.ringtone.findMany({
        where: { id: { in: ids(['ringtone']) } },
        select: {
          id: true,
          title: true,
          durationMs: true,
          audioAssetId: true,
          artist: { select: { name: true } },
        },
      }),
    ]);
    const owners = await this.prisma.artist.findMany({
      where: {
        id: {
          in: [...new Set(rows.map((r) => r.artistId).filter((x): x is string => Boolean(x)))],
        },
      },
      select: { id: true, autoApprove: true, name: true },
    });
    const labelOwners = await this.prisma.label.findMany({
      where: {
        id: { in: [...new Set(rows.map((r) => r.labelId).filter((x): x is string => Boolean(x)))] },
      },
      select: { id: true, autoApprove: true, name: true },
    });
    const ownerName = new Map([...owners, ...labelOwners].map((o) => [o.id, o.name]));
    const submitters = await this.prisma.user.findMany({
      where: {
        id: {
          in: [...new Set(rows.map((r) => r.submittedById).filter((x): x is string => Boolean(x)))],
        },
      },
      select: { id: true, displayName: true, username: true },
    });
    // Moderatorga PII (telefon/email) ko'rsatilmaydi — ism va @username.
    // Standart ism ("Tinglovchi", auth.service) hech narsa demaydi — username bo'lmasa ko'rsatilmaydi.
    const submitterLabel = new Map(
      submitters.flatMap((u) =>
        u.username
          ? [[u.id, `${u.displayName} · @${u.username}`] as const]
          : u.displayName !== DEFAULT_DISPLAY_NAME
            ? [[u.id, u.displayName] as const]
            : [],
      ),
    );
    const featuredOf = await this.featuredResolver(rows, albums, tracks, trackRevs);
    const auto = new Map([...owners, ...labelOwners].map((o) => [o.id, o.autoApprove]));
    const coverIds = [
      ...albums.map((a) => a.coverAssetId),
      ...tracks.map((t) => t.coverAssetId),
      ...videos.map((v) => v.thumbnailAssetId),
      ...trackRevs.map((r) => r.coverAssetId ?? r.track.coverAssetId),
      ...albumRevs.map((r) => r.coverAssetId ?? r.album.coverAssetId),
    ];
    const urls = await this.view.assetUrls(coverIds);
    const names = await this.view.userNames(rows.flatMap((r) => [r.submittedById, r.assignedToId]));
    const locks = rows.length ? await this.redis.mget(...rows.map((r) => lockKey(r.id))) : [];
    const lockTtls = await Promise.all(
      rows.map((r, i) => (locks[i] ? this.redis.pttl(lockKey(r.id)) : Promise.resolve(-2))),
    );

    const out: AdminModerationItem[] = [];
    for (const [i, r] of rows.entries()) {
      const checks = (r.autoChecks ?? {}) as AutoChecks;
      const conflicts = checks.isrcConflict ?? [];
      const base = {
        id: r.id,
        targetType: r.targetType,
        targetId: r.targetId,
        type: UI_TYPE[r.targetType] ?? 'profile',
        status: r.status,
        // I-10: "Yuborgan: Tinglovchi" (standart ism) o'rniga artist/leybl nomi; foydalanuvchi alohida (ism · @username).
        submittedBy:
          (r.artistId && ownerName.get(r.artistId)) ||
          (r.labelId && ownerName.get(r.labelId)) ||
          (r.submittedById && submitterLabel.get(r.submittedById)) ||
          '—',
        submittedByUser: (r.submittedById && submitterLabel.get(r.submittedById)) || null,
        releaseType: null as AdminModerationItem['releaseType'],
        submittedAt: r.updatedAt.toISOString(),
        priority: (r.priority > 0 ? 'high' : 'normal') as 'high' | 'normal',
        revision: r.revision,
        assignedTo: (r.assignedToId && names.get(r.assignedToId)) || null,
        lockedUntil:
          locks[i] && lockTtls[i]! > 0 ? new Date(Date.now() + lockTtls[i]!).toISOString() : null,
        isrcConflicts: conflicts,
        coverUrl: null as string | null,
        audioUrl: null as string | null,
        durationSec: null as number | null,
        explicit: false,
        body: null as string | null,
        diff: [] as AdminModerationItem['diff'],
        tracks: [] as AdminModerationItem['tracks'],
        checks: [] as AdminModerationItem['checks'],
        autoApproveEligible: false,
        title: '—',
        subtitle: '',
      };
      const ownerAuto = Boolean(
        (r.artistId && auto.get(r.artistId)) || (r.labelId && auto.get(r.labelId)),
      );
      if (r.targetType === 'album') {
        const a = albums.find((x) => x.id === r.targetId);
        if (a) {
          const ts = a.releaseTracks.map((rt) => rt.track);
          Object.assign(base, {
            releaseType: a.type,
            title: a.title,
            subtitle: a.artists.map((x) => x.artist.name).join(', '),
            coverUrl: (a.coverAssetId && urls.get(a.coverAssetId)) || null,
            explicit: a.explicit || ts.some((t) => t.explicit),
            durationSec: Math.round(ts.reduce((s, t) => s + t.durationMs, 0) / 1000),
            tracks: ts.map((t) => ({ ...this.trackLite(t), featuredArtists: featuredOf(r, t) })),
            audioUrl: await this.previewFor(ts[0]?.audioAssetId ?? null),
            checks: buildChecks({
              tracks: ts.map((t) => this.checkInput(t, checks)),
              cover:
                a.cover ??
                (checks.cover
                  ? { width: checks.cover.width ?? null, height: checks.cover.height ?? null }
                  : null),
              isrcConflicts: conflicts.length,
              needsAudio: true,
              needsCover: true,
            }),
          });
        }
      } else if (r.targetType === 'track') {
        const t = tracks.find((x) => x.id === r.targetId);
        if (t)
          Object.assign(base, this.trackView(t, checks, urls, conflicts.length), {
            tracks: [{ ...this.trackLite(t), featuredArtists: featuredOf(r, t) }],
            audioUrl: await this.previewFor(t.audioAssetId),
          });
      } else if (r.targetType === 'track_revision') {
        const rev = trackRevs.find((x) => x.id === r.targetId);
        if (rev) {
          const payload = (rev.payload ?? {}) as Record<string, unknown>;
          // Reviziyada ishtirokchilar o'zgarsa — taklif qilingan (yangi) ro'yxat ko'rsatiladi.
          const proposed = proposedFeatured(payload);
          const featured = featuredOf(r, rev.track, proposed);
          Object.assign(base, this.trackView(rev.track, checks, urls, conflicts.length), {
            tracks: [{ ...this.trackLite(rev.track), featuredArtists: featured }],
            audioUrl: await this.previewFor(rev.audioAssetId ?? rev.track.audioAssetId),
            coverUrl:
              (rev.coverAssetId && urls.get(rev.coverAssetId)) ||
              (rev.track.coverAssetId && urls.get(rev.track.coverAssetId)) ||
              null,
            diff: [
              ...this.diffRows(
                rev.track as unknown as Record<string, unknown>,
                payload,
                TRACK_REVISION_FIELDS,
                { audio: rev.audioAssetId, cover: rev.coverAssetId },
              ),
              ...(proposed
                ? [
                    {
                      field: 'featuredArtists',
                      before:
                        rev.track.artists
                          .filter((x) => x.role === 'featured')
                          .map((x) => x.artist.name)
                          .join(', ') || null,
                      after: featured.map((x) => x.name).join(', ') || null,
                    },
                  ]
                : []),
            ],
          });
        }
      } else if (r.targetType === 'album_revision') {
        const rev = albumRevs.find((x) => x.id === r.targetId);
        if (rev) {
          Object.assign(base, {
            releaseType: rev.album.type,
            title: rev.album.title,
            subtitle: `rev ${rev.revision}`,
            coverUrl:
              (rev.coverAssetId && urls.get(rev.coverAssetId)) ||
              (rev.album.coverAssetId && urls.get(rev.album.coverAssetId)) ||
              null,
            explicit: rev.album.explicit,
            diff: this.diffRows(
              rev.album as unknown as Record<string, unknown>,
              (rev.payload ?? {}) as Record<string, unknown>,
              ALBUM_REVISION_FIELDS,
              { cover: rev.coverAssetId },
            ),
          });
        }
      } else if (r.targetType === 'video') {
        const v = videos.find((x) => x.id === r.targetId);
        if (v)
          Object.assign(base, {
            title: v.title,
            subtitle: v.ownerArtist?.name ?? '',
            explicit: v.explicit,
            durationSec: v.durationMs ? Math.round(v.durationMs / 1000) : null,
            coverUrl:
              (v.thumbnailAssetId && urls.get(v.thumbnailAssetId)) ||
              (v.youtubeVideoId
                ? `https://i.ytimg.com/vi/${v.youtubeVideoId}/hqdefault.jpg`
                : null),
            body: v.youtubeVideoId ? `https://www.youtube.com/watch?v=${v.youtubeVideoId}` : null,
            ...(v.youtubeVideoId && !replacementAssetOf(r)
              ? {}
              : {
                  videoUrl: await this.media.signVideoMaster(
                    replacementAssetOf(r) ?? v.originalAssetId,
                    await this.settings.get('moderation_preview_ttl_sec'),
                  ),
                }),
            ...(replacementAssetOf(r) ? { diff: [replacedFileRow(r.snapshot)] } : {}),
          });
      } else if (r.targetType === 'comment') {
        const c = comments.find((x) => x.id === r.targetId);
        if (c)
          Object.assign(base, {
            title: c.user.displayName,
            subtitle: c.track?.title ?? '',
            body: c.body,
          });
      } else if (r.targetType === 'artist' || r.targetType === 'label') {
        const p =
          r.targetType === 'artist'
            ? artists.find((x) => x.id === r.targetId)
            : labels.find((x) => x.id === r.targetId);
        if (p) {
          const prop = profileProposal(r.snapshot);
          const bio = 'bio' in p ? p.bio : p.description;
          const diff: AdminModerationItem['diff'] = [];
          if (prop.name !== undefined)
            diff.push({ field: 'name', before: p.name, after: prop.name });
          if (prop.bio !== undefined)
            diff.push({ field: 'bio', before: bio ?? null, after: prop.bio });
          if (prop.avatarAssetId) diff.push({ field: 'avatar', before: null, after: 'yangi fayl' });
          if (prop.bannerAssetId) diff.push({ field: 'banner', before: null, after: 'yangi fayl' });
          Object.assign(base, {
            title: p.name,
            subtitle: r.targetType,
            body: prop.bio !== undefined ? prop.bio : (bio ?? null),
            diff,
          });
        }
      } else if (r.targetType === 'lyrics') {
        const l = lyricsRows.find((x) => x.id === r.targetId);
        if (l)
          Object.assign(base, {
            title: l.track.title,
            subtitle: `${l.track.artists.map((x) => x.artist.name).join(', ')} · ${l.language}`,
            explicit: l.track.explicit,
            body: l.plainText ?? l.syncedLrc ?? null,
          });
      } else if (r.targetType === 'ringtone') {
        const rt = ringtones.find((x) => x.id === r.targetId);
        if (rt)
          Object.assign(base, {
            title: rt.title,
            subtitle: rt.artist?.name ?? '',
            durationSec: Math.round(rt.durationMs / 1000),
            audioUrl: await this.previewFor(rt.audioAssetId),
          });
      }
      // Birovning nomi ishtirokchi qilib qo'shilgan bo'lsa, moderator o'zi ko'radi — "avto-tasdiqqa mos" belgisi qo'yilmaydi.
      base.autoApproveEligible =
        ownerAuto &&
        !base.checks.some((c) => c.status === 'fail') &&
        !base.tracks.some((t) => t.featuredArtists?.some((x) => !x.managed));
      out.push(base as AdminModerationItem);
    }
    return out;
  }

  /**
   * Trekdagi ishtirokchi artistlar. `managed` — yuboruvchi shu artist sahifasi a'zosi yoki yuborgan leybl bilan artist
   * faol bog'langan; qolganlari rozilik tekshirilishi kerak bo'lgan begona nomlar.
   */
  private async featuredResolver(
    rows: ModerationItem[],
    albums: { releaseTracks: { track: TrackRow }[] }[],
    tracks: TrackRow[],
    revs: { payload: unknown; track: TrackRow }[],
  ) {
    const all = [
      ...albums.flatMap((a) => a.releaseTracks.map((rt) => rt.track)),
      ...tracks,
      ...revs.map((r) => r.track),
    ];
    const proposed = [...new Set(revs.flatMap((r) => proposedFeatured(r.payload) ?? []))];
    const ids = [
      ...new Set([
        ...proposed,
        ...all.flatMap((t) =>
          t.artists.filter((a) => a.role === 'featured').map((a) => a.artistId),
        ),
      ]),
    ];
    const userIds = rows.map((r) => r.submittedById).filter((x): x is string => Boolean(x));
    const labelIds = rows.map((r) => r.labelId).filter((x): x is string => Boolean(x));
    const [members, links, extra] = ids.length
      ? await Promise.all([
          this.prisma.artistMember.findMany({
            where: { artistId: { in: ids }, userId: { in: userIds } },
            select: { artistId: true, userId: true },
          }),
          this.prisma.labelArtist.findMany({
            where: { artistId: { in: ids }, labelId: { in: labelIds }, status: 'active' },
            select: { artistId: true, labelId: true },
          }),
          this.prisma.artist.findMany({
            where: { id: { in: proposed }, deletedAt: null },
            select: { id: true, name: true, verifiedAt: true },
          }),
        ])
      : [[], [], []];
    const own = new Set([
      ...members.map((m) => `${m.userId}:${m.artistId}`),
      ...links.map((l) => `${l.labelId}:${l.artistId}`),
    ]);
    const extraById = new Map(extra.map((a) => [a.id, a]));
    return (r: ModerationItem, t: TrackRow, next?: string[] | null) => {
      const list = next
        ? next.map((id) => ({ id, a: extraById.get(id) }))
        : t.artists
            .filter((x) => x.role === 'featured')
            .map((x) => ({ id: x.artistId, a: x.artist }));
      return list.map(({ id, a }) => ({
        id,
        name: a?.name ?? '—',
        verified: Boolean(a?.verifiedAt),
        managed: own.has(`${r.submittedById}:${id}`) || own.has(`${r.labelId}:${id}`),
      }));
    };
  }

  private trackLite(t: TrackRow) {
    return {
      id: t.id,
      title: t.title,
      isrc: t.isrc,
      durationSec: Math.round(t.durationMs / 1000),
      explicit: t.explicit,
    };
  }

  private checkInput(t: TrackRow, checks: AutoChecks): TrackCheckInput {
    const fromAuto = checks.loudness?.byTrack?.[t.id]?.lufs ?? null;
    const lufs =
      t.audio?.loudnessLufs != null
        ? Number(t.audio.loudnessLufs)
        : (fromAuto ?? checks.loudness?.lufs ?? null);
    const scores = [
      ...(t.audio?.fingerprintMatches ?? [])
        .filter((m) => m.verdict !== 'dismissed')
        .map((m) => Number(m.score)),
      ...(checks.fingerprint?.matches ?? [])
        .filter((m) => !m.trackId || m.trackId === t.id)
        .map((m) => m.score),
    ];
    const explicitDetected =
      checks.explicitLyrics?.byTrack?.[t.id] ?? checks.explicitLyrics?.detected ?? null;
    return {
      id: t.id,
      title: t.title,
      explicit: t.explicit,
      lufs,
      fingerprintScores: scores,
      explicitDetected,
    };
  }

  private trackView(t: TrackRow, checks: AutoChecks, urls: Map<string, string>, conflicts: number) {
    return {
      title: t.title,
      subtitle: t.artists.map((x) => x.artist.name).join(', '),
      coverUrl: (t.coverAssetId && urls.get(t.coverAssetId)) || null,
      explicit: t.explicit,
      durationSec: Math.round(t.durationMs / 1000),
      tracks: [this.trackLite(t)],
      checks: buildChecks({
        tracks: [this.checkInput(t, checks)],
        cover:
          t.cover ??
          (checks.cover
            ? { width: checks.cover.width ?? null, height: checks.cover.height ?? null }
            : null),
        isrcConflicts: conflicts,
        needsAudio: true,
        needsCover: true,
      }),
    };
  }

  private diffRows(
    before: Record<string, unknown>,
    payload: Record<string, unknown>,
    fields: readonly string[],
    assets: Record<string, string | null | undefined>,
  ) {
    const s = (v: unknown) => (v === null || v === undefined ? null : String(v));
    const rows = fields
      .filter((f) => f in payload)
      .map((f) => ({ field: f, before: s(before[f]), after: s(payload[f]) }));
    for (const [k, v] of Object.entries(assets))
      if (v) rows.push({ field: k, before: null, after: 'yangi fayl' });
    return rows;
  }

  /** Qisqa muddatli imzolangan audio havolasi: preview → stream (normal) varianti. */
  private async previewFor(audioAssetId: string | null): Promise<string | null> {
    if (!audioAssetId) return null;
    const variants = await this.prisma.mediaAsset.findMany({
      where: {
        parentId: audioAssetId,
        kind: { in: ['audio_preview', 'audio_stream'] },
        status: 'ready',
        deletedAt: null,
      },
      select: { kind: true, storageKey: true, audioQuality: true },
    });
    const pick =
      variants.find((v) => v.kind === 'audio_preview') ??
      variants.find((v) => v.audioQuality === 'normal') ??
      variants[0];
    if (!pick) return null;
    return this.media.signCdnUrl(
      pick.storageKey,
      await this.settings.get('moderation_preview_ttl_sec'),
    );
  }

  async previewUrl(itemId: string, trackId?: string): Promise<{ url: string; expiresAt: string }> {
    const item = await this.get(itemId);
    if (item.targetType === 'video') {
      if (!item.videoUrl) throw Errors.notFound('Video hali tayyor emas', 'VIDEO_NOT_READY');
      const ttl = await this.settings.get('moderation_preview_ttl_sec');
      return { url: item.videoUrl, expiresAt: new Date(Date.now() + ttl * 1000).toISOString() };
    }
    const tid = trackId ?? item.tracks[0]?.id;
    if (!tid || !item.tracks.some((t) => t.id === tid)) throw Errors.notFound('Trek topilmadi');
    let audioId: string | null = null;
    if (item.targetType === 'track_revision') {
      const rev = await this.prisma.trackRevision.findUnique({
        where: { id: item.targetId },
        select: { audioAssetId: true },
      });
      audioId = rev?.audioAssetId ?? null;
    }
    audioId ??=
      (await this.prisma.track.findUnique({ where: { id: tid }, select: { audioAssetId: true } }))
        ?.audioAssetId ?? null;
    const url = await this.previewFor(audioId);
    if (!url) throw Errors.notFound('Audio hali tayyor emas', 'AUDIO_NOT_READY');
    const ttl = await this.settings.get('moderation_preview_ttl_sec');
    return { url, expiresAt: new Date(Date.now() + ttl * 1000).toISOString() };
  }

  // ------------------------------------------------------------------ qulflash

  /** Elementni o'ziga olish: Redis qulfi (TTL — `moderation_lock_minutes`), DB'da assignedTo + in_review. */
  async claim(id: string, user: AuthUser): Promise<AdminModerationItem> {
    const item = await this.prisma.moderationItem.findUnique({ where: { id } });
    if (!item) throw Errors.notFound('Moderatsiya elementi topilmadi');
    if (!OPEN.includes(item.status))
      throw Errors.conflict('MODERATION_NOT_OPEN', 'Element allaqachon hal qilingan');
    const ttlMs = (await this.settings.get('moderation_lock_minutes')) * 60_000;
    const ok = await this.redis.set(lockKey(id), user.id, 'PX', ttlMs, 'NX');
    if (!ok) {
      const holder = await this.redis.get(lockKey(id));
      if (holder !== user.id)
        throw Errors.conflict(
          'MODERATION_LOCKED',
          "Element boshqa moderator tomonidan ko'rib chiqilmoqda",
        );
      await this.redis.pexpire(lockKey(id), ttlMs);
    }
    await this.prisma.$transaction([
      this.prisma.moderationItem.update({
        where: { id },
        data: {
          assignedToId: user.id,
          status: item.status === 'pending' ? 'in_review' : item.status,
        },
      }),
      this.prisma.moderationDecision.create({
        data: {
          itemId: id,
          moderatorId: user.id,
          action: 'assign',
          fromStatus: item.status,
          toStatus: item.status === 'pending' ? 'in_review' : item.status,
        },
      }),
    ]);
    return this.get(id);
  }

  async release(id: string, user: AuthUser): Promise<void> {
    const holder = await this.redis.get(lockKey(id));
    if (holder && holder !== user.id)
      throw Errors.conflict('MODERATION_LOCKED', 'Element boshqa moderator qulfida');
    await this.redis.del(lockKey(id));
    await this.prisma.moderationItem.updateMany({
      where: { id, assignedToId: user.id, status: 'in_review' },
      data: { assignedToId: null, status: 'pending' },
    });
  }

  private async assertNotLockedByOther(id: string, user: AuthUser) {
    const holder = await this.redis.get(lockKey(id));
    if (holder && holder !== user.id)
      throw Errors.conflict(
        'MODERATION_LOCKED',
        "Element boshqa moderator tomonidan ko'rib chiqilmoqda",
      );
  }

  // ------------------------------------------------------------------ qarorlar

  async decide(body: ModerationDecide, user: AuthUser): Promise<ModerationDecideResult> {
    if (
      (body.decision === 'reject' || body.decision === 'request_changes') &&
      !body.reason &&
      !body.note
    ) {
      throw Errors.badRequest(
        'REASON_REQUIRED',
        "Rad etish yoki o'zgartirish so'rash uchun sabab kerak",
      );
    }
    const reasonId = body.reason
      ? ((
          await this.prisma.moderationReason.findUnique({
            where: { code: body.reason },
            select: { id: true },
          })
        )?.id ?? null)
      : null;
    const note =
      [body.reason && !reasonId ? `[${body.reason}]` : null, body.note].filter(Boolean).join(' ') ||
      undefined;
    const results: ModerationDecideResult['results'] = [];
    for (const itemId of body.itemIds) {
      try {
        await this.assertNotLockedByOther(itemId, user);
        const status = await this.decideOne(itemId, body, user, reasonId, note);
        await this.redis.del(lockKey(itemId));
        results.push({ itemId, ok: true, status });
      } catch (err) {
        if (err instanceof AppException) {
          const r = err.getResponse() as { code: string; message: string };
          results.push({ itemId, ok: false, code: r.code, message: r.message });
        } else throw err;
      }
    }
    return { results };
  }

  private async decideOne(
    itemId: string,
    body: ModerationDecide,
    user: AuthUser,
    reasonId: string | null,
    note?: string,
  ): Promise<string> {
    const item = await this.prisma.moderationItem.findUnique({ where: { id: itemId } });
    if (!item) throw Errors.notFound('Moderatsiya elementi topilmadi');
    if (!OPEN.includes(item.status))
      throw Errors.conflict('MODERATION_NOT_OPEN', 'Element allaqachon hal qilingan');
    const d = body.decision;
    let resultStatus: string;

    if (item.targetType === 'album') {
      if (d === 'approve') {
        if (body.isrcResolution === 'clear_new') await this.clearConflictingIsrc(item, user);
        resultStatus = await this.releases.approveRelease(user.id, item.targetId, note);
        await this.afterPublish(item.targetId, null, resultStatus as ContentStatus);
      } else if (d === 'reject') {
        await this.releases.rejectRelease(user.id, item.targetId, reasonId ?? undefined, note);
        resultStatus = 'rejected';
      } else {
        await this.requestChangesAlbum(item, user.id, reasonId, note);
        resultStatus = 'changes_requested';
      }
    } else if (item.targetType === 'track') {
      resultStatus = await this.decideTrack(item, d, user, reasonId, note, body.isrcResolution);
    } else if (item.targetType === 'track_revision' || item.targetType === 'album_revision') {
      resultStatus = await this.decideRevision(item, d, user.id, reasonId, note);
    } else if (item.targetType === 'video') {
      resultStatus = await this.prisma.$transaction(async (tx) => {
        // Jonli klipning yangi fayli: klip holati o'zgarmaydi. "O'zgartirish so'rash" ham faylni rad etadi (eskisi
        // qoladi, izoh yuboruvchiga boradi) — tahrir uchun qoralama yo'q, yangi fayl qayta yuklanadi.
        if (replacementAssetOf(item))
          return this.videoFiles.decide(tx, item, d === 'approve', () =>
            this.resolve(tx, item, user.id, d === 'approve' ? d : 'reject', reasonId, note),
          );
        await lockVideo(tx, item.targetId);
        const v = await tx.video.findFirst({ where: { id: item.targetId, deletedAt: null } });
        if (!v) throw Errors.notFound('Video topilmadi');
        const now = new Date();
        let status: ContentStatus = d === 'reject' ? 'rejected' : 'draft';
        if (d === 'approve') {
          // Fayl hali tayyorlanmoqda — `scheduled`: tayyor bo'lgach (va premyera vaqti kelgach) worker e'lon qiladi.
          status = await statusOnPublish(tx, v);
          if (v.releaseAt && v.releaseAt > now) status = 'scheduled';
        }
        await tx.video.update({
          where: { id: v.id },
          data: {
            status,
            ...(status === 'published' ? { publishedAt: v.publishedAt ?? now } : {}),
          },
        });
        await this.resolve(tx, item, user.id, d, reasonId, note);
        return status;
      });
      // Har qanday qarorda qayta o'qiladi: tasdiq — indeksga, rad/o'zgartirish — (ilgari e'lon qilingan bo'lsa) indeksdan chiqadi.
      await this.jobs.searchIndex({
        op: 'upsert',
        entityType: 'video',
        entityIds: [item.targetId],
        reason: 'moderation',
      });
    } else if (item.targetType === 'lyrics') {
      const decided = await this.prisma.$transaction(async (tx) => {
        const l = await tx.lyrics.findFirst({
          where: { id: item.targetId, deletedAt: null },
          select: { id: true, trackId: true },
        });
        if (!l) throw Errors.notFound("Qo'shiq matni topilmadi");
        // Tasdiq — matn tinglovchilarga ko'rinadi; rad — rejected; o'zgartirish so'rash — egasi tahrirlashi uchun draft.
        const status: ContentStatus =
          d === 'approve' ? 'published' : d === 'reject' ? 'rejected' : 'draft';
        await tx.lyrics.update({ where: { id: l.id }, data: { status } });
        await this.resolve(tx, item, user.id, d, reasonId, note);
        return { status, trackId: l.trackId };
      });
      resultStatus = decided.status;
      // Trek sahifasi va `lyrics:<trackId>` keshi + qidiruv (matn bo'yicha qidiruv) yangilanadi.
      await this.jobs.searchIndex({
        op: 'upsert',
        entityType: 'track',
        entityIds: [decided.trackId],
        reason: 'moderation',
      });
    } else if (item.targetType === 'ringtone') {
      resultStatus = await this.prisma.$transaction(async (tx) => {
        const rt = await tx.ringtone.findFirst({
          where: { id: item.targetId, deletedAt: null },
          select: { id: true },
        });
        if (!rt) throw Errors.notFound('Ringtone topilmadi');
        const status: ContentStatus =
          d === 'approve' ? 'published' : d === 'reject' ? 'rejected' : 'draft';
        await tx.ringtone.update({ where: { id: rt.id }, data: { status } });
        await this.resolve(tx, item, user.id, d, reasonId, note);
        return status;
      });
    } else if (item.targetType === 'comment') {
      resultStatus = await this.prisma.$transaction(async (tx) => {
        const status = d === 'approve' ? 'published' : 'removed';
        const c = await tx.comment.findFirst({
          where: { id: item.targetId },
          select: { id: true },
        });
        if (!c) throw Errors.notFound('Izoh topilmadi');
        await tx.comment.update({ where: { id: item.targetId }, data: { status } });
        await this.resolve(
          tx,
          item,
          user.id,
          d === 'request_changes' ? 'reject' : d,
          reasonId,
          note,
        );
        return status;
      });
    } else if (item.targetType === 'artist' || item.targetType === 'label') {
      resultStatus = await this.prisma.$transaction(async (tx) => {
        if (d === 'approve') {
          const prop = profileProposal(item.snapshot);
          const isArtist = item.targetType === 'artist';
          const current = isArtist
            ? await tx.artist.findFirst({
                where: { id: item.targetId, deletedAt: null },
                select: { status: true },
              })
            : await tx.label.findFirst({
                where: { id: item.targetId, deletedAt: null },
                select: { status: true },
              });
          if (!current) throw Errors.notFound(isArtist ? 'Artist topilmadi' : 'Leybl topilmadi');
          const data: Record<string, unknown> = {};
          // Faqat kutilayotgan (yangi) profil faollashadi — to'xtatilgan profilni taklifni tasdiqlash qayta yoqmaydi.
          if (current.status === 'pending') data.status = 'active';
          if (prop.name !== undefined) data.name = prop.name;
          if (prop.bio !== undefined) data[isArtist ? 'bio' : 'description'] = prop.bio;
          if (isArtist) {
            // Studio taklifidagi rasm: yuklash id'si = media_assets.id (faqat mavjud bo'lsa ulanadi).
            const assetIds = [prop.avatarAssetId, prop.bannerAssetId].filter((x): x is string =>
              Boolean(x),
            );
            const found = assetIds.length
              ? new Set(
                  (
                    await tx.mediaAsset.findMany({
                      where: { id: { in: assetIds }, deletedAt: null },
                      select: { id: true },
                    })
                  ).map((a) => a.id),
                )
              : new Set<string>();
            if (prop.avatarAssetId && found.has(prop.avatarAssetId))
              data.avatarAssetId = prop.avatarAssetId;
            if (prop.bannerAssetId && found.has(prop.bannerAssetId))
              data.bannerAssetId = prop.bannerAssetId;
          }
          if (Object.keys(data).length) {
            if (isArtist) await tx.artist.update({ where: { id: item.targetId }, data });
            else await tx.label.update({ where: { id: item.targetId }, data });
          }
        }
        await this.resolve(tx, item, user.id, d, reasonId, note);
        return d === 'approve' ? 'active' : d;
      });
      if (d === 'approve' && item.targetType === 'artist')
        await this.jobs.searchIndex({
          op: 'upsert',
          entityType: 'artist',
          entityIds: [item.targetId],
          reason: 'moderation',
        });
    } else {
      resultStatus = await this.prisma.$transaction(async (tx) => {
        await this.resolve(tx, item, user.id, d, reasonId, note);
        return d;
      });
    }

    await this.jobs.notify({
      kind: 'moderation.decided',
      moderationItemId: item.id,
      userId: item.submittedById,
      decision: d,
      targetType: item.targetType,
      targetId: item.targetId,
    });
    await this.audit.log({
      actorUserId: user.id,
      action: `moderation.${d}`,
      entityType: item.targetType,
      entityId: item.targetId,
      meta: { itemId: item.id, reason: body.reason, resultStatus },
    });
    return resultStatus;
  }

  private async decideTrack(
    item: ModerationItem,
    d: ModerationDecide['decision'],
    user: AuthUser,
    reasonId: string | null,
    note?: string,
    isrcResolution?: 'clear_new',
  ): Promise<string> {
    if (d === 'approve' && isrcResolution === 'clear_new')
      await this.clearConflictingIsrc(item, user);
    try {
      const status = await this.prisma.$transaction(async (tx) => {
        const t = await tx.track.findFirst({
          where: { id: item.targetId, deletedAt: null, status: 'in_review' },
          include: { audio: { select: { status: true } } },
        });
        if (!t) throw Errors.notFound("Ko'rib chiqilayotgan trek topilmadi");
        if (d === 'approve' && (t.durationMs <= 0 || (t.audio && t.audio.status !== 'ready')))
          throw Errors.conflict('AUDIO_NOT_READY', 'Audio hali tayyor emas');
        const now = new Date();
        const st: ContentStatus =
          d === 'approve'
            ? t.releaseAt && t.releaseAt > now
              ? 'scheduled'
              : 'published'
            : d === 'reject'
              ? 'rejected'
              : 'draft';
        await tx.track.update({
          where: { id: t.id },
          data: { status: st, ...(d === 'approve' ? { publishedAt: t.publishedAt ?? now } : {}) },
        });
        await this.resolve(tx, item, user.id, d, reasonId, note);
        return st;
      });
      if (d === 'approve') await this.afterPublish(null, [item.targetId], status);
      return status;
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

  /** O'zgartirish so'rash: reliz va faqat shu reliz tufayli in_review treklar → draft (egasi tahrirlab qayta yuboradi). */
  private async requestChangesAlbum(
    item: ModerationItem,
    moderatorId: string,
    reasonId: string | null,
    note?: string,
  ) {
    await this.prisma.$transaction(async (tx) => {
      const album = await tx.album.findFirst({
        where: { id: item.targetId, deletedAt: null, status: 'in_review' },
      });
      if (!album) throw Errors.notFound("Ko'rib chiqilayotgan reliz topilmadi");
      await tx.album.update({ where: { id: album.id }, data: { status: 'draft' } });
      await tx.track.updateMany({
        where: {
          releaseTracks: { some: { albumId: album.id } },
          status: 'in_review',
          NOT: {
            releaseTracks: { some: { albumId: { not: album.id }, album: { status: 'in_review' } } },
          },
        },
        data: { status: 'draft' },
      });
      await this.resolve(tx, item, moderatorId, 'request_changes', reasonId, note);
    });
  }

  private async decideRevision(
    item: ModerationItem,
    d: ModerationDecide['decision'],
    moderatorId: string,
    reasonId: string | null,
    note?: string,
  ): Promise<string> {
    const isTrack = item.targetType === 'track_revision';
    const changes = await this.prisma.$transaction(async (tx) => {
      const rev = isTrack
        ? await tx.trackRevision.findUnique({ where: { id: item.targetId } })
        : await tx.albumRevision.findUnique({ where: { id: item.targetId } });
      if (!rev || rev.status !== 'pending_review')
        throw Errors.conflict('REVISION_NOT_PENDING', "Reviziya ko'rib chiqishda emas");
      let diff: Record<string, { from: unknown; to: unknown }> = {};
      let featured: string[] = [];
      if (d === 'approve') {
        const payload = (rev.payload ?? {}) as Record<string, unknown>;
        const fields = isTrack ? TRACK_REVISION_FIELDS : ALBUM_REVISION_FIELDS;
        const data: Record<string, unknown> = Object.fromEntries(
          fields.filter((f) => f in payload).map((f) => [f, payload[f]]),
        );
        if (rev.coverAssetId) data.coverAssetId = rev.coverAssetId;
        if (isTrack && (rev as unknown as { audioAssetId: string | null }).audioAssetId)
          data.audioAssetId = (rev as unknown as { audioAssetId: string | null }).audioAssetId;
        const before = isTrack
          ? await tx.track.findUniqueOrThrow({ where: { id: rev.entityId } })
          : await tx.album.findUniqueOrThrow({ where: { id: rev.entityId } });
        for (const [k, v] of Object.entries(data)) {
          const from = (before as unknown as Record<string, unknown>)[k];
          if (JSON.stringify(from) !== JSON.stringify(v)) diff[k] = { from, to: v };
        }
        if (isTrack) await tx.track.update({ where: { id: rev.entityId }, data });
        else await tx.album.update({ where: { id: rev.entityId }, data });
        const nextFeatured = isTrack ? proposedFeatured(payload) : null;
        if (nextFeatured) {
          // Yuborilganda tekshirilgan; bu yerda faqat o'chirilgan artist to'xtatiladi.
          const ch = await replaceFeaturedArtists(tx, rev.entityId, nextFeatured, async () => true);
          if (ch) {
            diff.featuredArtists = { from: ch.from, to: ch.to };
            featured = ch.touched;
          }
        }
        const upd = { status: 'applied' as const, appliedAt: new Date() };
        if (isTrack) await tx.trackRevision.update({ where: { id: rev.id }, data: upd });
        else await tx.albumRevision.update({ where: { id: rev.id }, data: upd });
      } else {
        const upd = { status: (d === 'reject' ? 'rejected' : 'draft') as 'rejected' | 'draft' };
        if (isTrack) await tx.trackRevision.update({ where: { id: rev.id }, data: upd });
        else await tx.albumRevision.update({ where: { id: rev.id }, data: upd });
        diff = {};
      }
      await this.resolve(tx, item, moderatorId, d, reasonId, note);
      return { entityId: rev.entityId, diff, featured };
    });
    if (d === 'approve' && Object.keys(changes.diff).length) {
      await this.audit.recordChange({
        entityType: isTrack ? 'track' : 'album',
        entityId: changes.entityId,
        diff: changes.diff,
        actorUserId: moderatorId,
        source: 'moderation',
      });
      await this.jobs.searchIndex({
        op: 'upsert',
        entityType: isTrack ? 'track' : 'album',
        entityIds: [changes.entityId],
        reason: 'revision',
      });
      // Qo'shilgan/olingan ishtirokchilarning sahifasi ("Ishtirok") ham yangilanadi.
      if (changes.featured.length)
        await this.jobs.searchIndex({
          op: 'upsert',
          entityType: 'artist',
          entityIds: changes.featured,
          reason: 'revision',
        });
    }
    return d === 'approve' ? 'applied' : d === 'reject' ? 'rejected' : 'changes_requested';
  }

  /**
   * ISRC to'qnashuvi yo'li: moderator yangi treklardagi band ISRC'ni olib tashlab tasdiqlaydi (egasi keyin to'g'risini kiritadi).
   * Har bir o'zgarish entity_changes'ga yoziladi.
   */
  private async clearConflictingIsrc(item: ModerationItem, user: AuthUser) {
    const trackIds =
      item.targetType === 'album'
        ? (
            await this.prisma.releaseTrack.findMany({
              where: { albumId: item.targetId },
              select: { trackId: true },
            })
          ).map((r) => r.trackId)
        : [item.targetId];
    const conflicts = await this.releases.findIsrcConflicts(trackIds);
    for (const c of conflicts) {
      const t = await this.prisma.track.findUnique({
        where: { id: c.trackId },
        select: { status: true },
      });
      if (t && LIVE.includes(t.status)) continue; // jonli trekka tegmaymiz
      await this.prisma.track.update({ where: { id: c.trackId }, data: { isrc: null } });
      await this.audit.recordChange({
        entityType: 'track',
        entityId: c.trackId,
        diff: { isrc: { from: c.isrc, to: null } },
        actorUserId: user.id,
        source: 'moderation.isrc_conflict',
      });
    }
    await this.prisma.moderationItem.update({
      where: { id: item.id },
      data: {
        autoChecks: {
          ...((item.autoChecks ?? {}) as object),
          isrcConflict: null,
        } as Prisma.InputJsonValue,
      },
    });
  }

  /** E'londan keyin: qidiruv indeksi va obunachilarga bildirishnoma (rejalashtirilgan bo'lsa — reliz vaqtida). */
  private async afterPublish(
    albumId: string | null,
    trackIds: string[] | null,
    status: ContentStatus,
  ) {
    const tracks =
      trackIds ??
      (
        await this.prisma.releaseTrack.findMany({
          where: { albumId: albumId!, track: { status: { in: LIVE } } },
          select: { trackId: true },
        })
      ).map((r) => r.trackId);
    const artistRows = await this.prisma.trackArtist.findMany({
      where: { trackId: { in: tracks }, role: 'primary' },
      select: { artistId: true },
    });
    const artistIds = [...new Set(artistRows.map((a) => a.artistId))];
    if (albumId)
      await this.jobs.searchIndex({
        op: 'upsert',
        entityType: 'album',
        entityIds: [albumId],
        reason: 'publish',
      });
    if (tracks.length)
      await this.jobs.searchIndex({
        op: 'upsert',
        entityType: 'track',
        entityIds: tracks,
        reason: 'publish',
      });
    if (artistIds.length)
      await this.jobs.searchIndex({
        op: 'upsert',
        entityType: 'artist',
        entityIds: artistIds,
        reason: 'publish',
      });
    let delay = 0;
    if (status === 'scheduled') {
      const at = albumId
        ? (
            await this.prisma.album.findUnique({
              where: { id: albumId },
              select: { releaseAt: true },
            })
          )?.releaseAt
        : (
            await this.prisma.track.findUnique({
              where: { id: tracks[0]! },
              select: { releaseAt: true },
            })
          )?.releaseAt;
      delay = at ? Math.max(0, at.getTime() - Date.now()) : 0;
    }
    await this.jobs.notify(
      { kind: 'release.published', albumId, trackIds: tracks, artistIds },
      { delay, jobId: `release-published-${albumId ?? tracks[0]}` },
    );
  }

  private async resolve(
    tx: Prisma.TransactionClient,
    item: ModerationItem,
    moderatorId: string,
    d: ModerationDecide['decision'],
    reasonId: string | null,
    note?: string,
  ) {
    const toStatus: ModerationStatus =
      d === 'approve' ? 'approved' : d === 'reject' ? 'rejected' : 'changes_requested';
    const res = await tx.moderationItem.updateMany({
      where: { id: item.id, status: { in: OPEN } },
      data: {
        status: toStatus,
        resolvedAt: d === 'request_changes' ? null : new Date(),
        assignedToId: moderatorId,
      },
    });
    if (res.count !== 1)
      throw Errors.conflict('MODERATION_NOT_OPEN', 'Element allaqachon hal qilingan');
    await tx.moderationDecision.create({
      data: {
        itemId: item.id,
        moderatorId,
        action: d,
        fromStatus: item.status,
        toStatus,
        note: note ?? null,
        reasonId,
      },
    });
  }

  /** Element qarorlari tarixi. */
  async history(id: string) {
    const rows = await this.prisma.moderationDecision.findMany({
      where: { itemId: id },
      orderBy: { createdAt: 'asc' },
      include: { reason: { select: { code: true } } },
    });
    const names = await this.view.userNames(rows.map((r) => r.moderatorId));
    return rows.map((r) => ({
      id: r.id,
      action: r.action,
      fromStatus: r.fromStatus,
      toStatus: r.toStatus,
      reason: r.reason?.code ?? null,
      note: r.note,
      moderator: (r.moderatorId && names.get(r.moderatorId)) || null,
      at: iso(r.createdAt),
    }));
  }
}
