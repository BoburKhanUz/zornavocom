import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PLAYABLE_VIDEO_WHERE } from './video-lifecycle';
import {
  RINGTONE_FORMATS,
  type RingtoneDownload,
  type RingtoneFormat,
  type RingtoneQuota,
  type RingtoneSummary,
  type VideoDetail,
  type VideoList,
  type VideoListQuery,
  type VideoPlayback,
  type VideoSummary,
  type VideoViewResult,
} from '@zornavo/shared';
import Redis from 'ioredis';
import { Errors } from '../common/errors/app-exception';
import type { AuthUser } from '../common/security/auth-user';
import { AppConfig } from '../config/app-config.service';
import { AdsService, type AdClientCtx } from '../ads/ads.service';
import {
  activeWindow,
  ARTIST_SELECT,
  CatalogReadService,
  UUID_RE,
} from '../discovery/common/catalog-read.service';
import type { Viewer } from '../discovery/common/viewer';
import { EntitlementService } from '../media/entitlement.service';
import { MediaService } from '../media/media.service';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS } from '../redis/redis.module';
import { SettingsService } from '../settings/settings.service';

export const VIDEO_SELECT = {
  id: true,
  slug: true,
  title: true,
  type: true,
  source: true,
  youtubeVideoId: true,
  durationMs: true,
  explicit: true,
  viewCount: true,
  publishedAt: true,
  trackId: true,
  albumId: true,
  thumbnail: { select: { storageKey: true, bucket: true, status: true } },
  artists: { orderBy: { position: 'asc' }, select: { artist: { select: ARTIST_SELECT } } },
} satisfies Prisma.VideoSelect;
type VideoRow = Prisma.VideoGetPayload<{ select: typeof VIDEO_SELECT }>;

const RINGTONE_SELECT = {
  id: true,
  title: true,
  durationMs: true,
  downloadCount: true,
  trackId: true,
  artist: { select: ARTIST_SELECT },
  track: { select: { cover: { select: { storageKey: true } } } },
} satisfies Prisma.RingtoneSelect;
type RingtoneRow = Prisma.RingtoneGetPayload<{ select: typeof RINGTONE_SELECT }>;

const FORMAT_MIME: Record<RingtoneFormat, string> = {
  mp3: 'audio/mpeg',
  m4r: 'audio/mp4',
  ogg: 'audio/ogg',
};
const viewKey = (videoId: string, userId: string) => `video:view:${videoId}:${userId}`;

/**
 * Tinglovchi uchun klip/videolar va ringtonlar. Ko'rinish: `published`, o'chirilmagan, reliz vaqti kelgan,
 * `hideExplicit` hisobga olinadi. Video ijrosi — imzolangan HLS (CDN, `MediaService.signCdnUrl`) yoki YouTube embed;
 * rington yuklab olish — huquq (`EntitlementService`, pleyer bilan bir xil) va bepul limit (`ringtone_free_*` sozlamalari).
 */
@Injectable()
export class VideosReadService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly read: CatalogReadService,
    private readonly media: MediaService,
    private readonly entitlements: EntitlementService,
    private readonly settings: SettingsService,
    private readonly config: AppConfig,
    private readonly ads: AdsService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  /**
   * Ko'rinish: e'lon qilingan, o'chirilmagan, reliz vaqti kelgan, `hideExplicit`. `country` berilsa — hudud ham (W34):
   * bog'langan trek/albom shu hududda yopiq bo'lsa (release_availability: exclude / include ro'yxatida yo'q) video ham
   * ko'rinmaydi — huquq trek bilan bir xil.
   */
  visibleVideoWhere(
    v: Pick<Viewer, 'hideExplicit'> & Partial<Pick<Viewer, 'country'>>,
    now = new Date(),
  ): Prisma.VideoWhereInput {
    const base: Prisma.VideoWhereInput = {
      status: 'published',
      deletedAt: null,
      OR: [{ releaseAt: null }, { releaseAt: { lte: now } }],
      // Fayli hali tayyor bo'lmagan klip hech qayerda ko'rinmaydi.
      AND: [PLAYABLE_VIDEO_WHERE],
      ...(v.hideExplicit ? { explicit: false } : {}),
    };
    if (!v.country) return base;
    const open = {
      availability: {
        none: { mode: 'exclude' as const, territories: { has: v.country }, ...activeWindow(now) },
      },
      OR: [
        { availability: { none: { mode: 'include' as const, ...activeWindow(now) } } },
        {
          availability: {
            some: {
              mode: 'include' as const,
              territories: { has: v.country },
              ...activeWindow(now),
            },
          },
        },
      ],
    };
    return {
      AND: [
        base,
        { OR: [{ trackId: null }, { track: open }] },
        { OR: [{ albumId: null }, { album: open }] },
      ],
    };
  }

  /** Qidiruv natijalari: berilgan tartibda, faqat ko'rinadiganlari (hudud, explicit, reliz vaqti DB'dan qayta tekshiriladi). */
  async byIds(ids: string[], v: Viewer): Promise<VideoSummary[]> {
    if (!ids.length) return [];
    const rows = await this.prisma.video.findMany({
      where: { AND: [this.visibleVideoWhere(v), { id: { in: ids } }] },
      select: VIDEO_SELECT,
    });
    const byId = new Map(rows.map((r) => [r.id, this.toSummary(r)]));
    return ids.flatMap((id) => byId.get(id) ?? []);
  }

  /** Muqova: faqat CDN'dagi tayyor rasm; YouTube — API orqali (tinglovchi qurilmasi Google'ga murojaat qilmasin). */
  thumbnailUrl(row: Pick<VideoRow, 'id' | 'thumbnail' | 'youtubeVideoId'>): string | null {
    const t = row.thumbnail;
    if (t && t.status === 'ready' && t.bucket === this.config.get('S3_BUCKET_MEDIA'))
      return this.read.url(t.storageKey);
    if (!row.youtubeVideoId) return null;
    const api = this.config.get('API_PUBLIC_URL').replace(/\/+$/, '');
    return `${api}/videos/${row.id}/thumbnail`;
  }

  /** Ko'rinadigan klipning YouTube ID'si (muqova proksisi uchun). Rasm hammaga bir xil — foydalanuvchi hisobga olinmaydi. */
  async youtubeIdOf(id: string): Promise<string> {
    const row = await this.prisma.video.findFirst({
      where: { AND: [this.visibleVideoWhere({ hideExplicit: false }), { id }] },
      select: { youtubeVideoId: true },
    });
    if (!row?.youtubeVideoId) throw Errors.notFound('Video topilmadi');
    return row.youtubeVideoId;
  }

  toSummary(r: VideoRow): VideoSummary {
    return {
      id: r.id,
      slug: r.slug,
      title: r.title,
      type: r.type,
      source: r.source,
      thumbnailUrl: this.thumbnailUrl(r),
      durationSec: r.durationMs ? Math.round(r.durationMs / 1000) : null,
      explicit: r.explicit,
      viewCount: Number(r.viewCount),
      publishedAt: r.publishedAt?.toISOString() ?? null,
      artists: r.artists.map((a) => this.read.toArtist(a.artist)),
      trackId: r.trackId,
      albumId: r.albumId,
    };
  }

  async videos(
    where: Prisma.VideoWhereInput,
    v: Viewer,
    take: number,
    skip = 0,
  ): Promise<VideoSummary[]> {
    const rows = await this.prisma.video.findMany({
      where: { AND: [this.visibleVideoWhere(v), where] },
      orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }],
      take,
      skip,
      select: VIDEO_SELECT,
    });
    return rows.map((r) => this.toSummary(r));
  }

  async list(q: VideoListQuery, v: Viewer): Promise<VideoList> {
    const where: Prisma.VideoWhereInput = {
      AND: [this.visibleVideoWhere(v), q.type ? { type: q.type } : {}],
    };
    const [items, total] = await Promise.all([
      this.videos(where, v, q.limit, q.offset),
      this.prisma.video.count({ where }),
    ]);
    return { items, total };
  }

  /** Bosh sahifa "Kliplar" bo'limi: berilgan ID'lar (admin tanlagan) yoki eng yangi e'lon qilinganlar. */
  async forHome(v: Viewer, limit: number, ids?: string[]): Promise<VideoSummary[]> {
    if (ids?.length) {
      const rows = await this.videos({ id: { in: ids } }, v, ids.length);
      const byId = new Map(rows.map((r) => [r.id, r]));
      return ids.flatMap((id) => byId.get(id) ?? []).slice(0, limit);
    }
    return this.videos({}, v, limit);
  }

  private async resolveVideo(idOrSlug: string, v: Viewer) {
    const where = UUID_RE.test(idOrSlug)
      ? { id: idOrSlug }
      : { slug: idOrSlug.toLowerCase().slice(0, 160) };
    const row = await this.prisma.video.findFirst({
      where: { AND: [this.visibleVideoWhere(v), where] },
      select: {
        ...VIDEO_SELECT,
        description: true,
        likeCount: true,
        ownerArtistId: true,
        originalAssetId: true,
      },
    });
    if (!row) throw Errors.notFound('Video topilmadi');
    return row;
  }

  async detail(idOrSlug: string, v: Viewer): Promise<VideoDetail> {
    const row = await this.resolveVideo(idOrSlug, v);
    const artistIds = row.artists.map((a) => a.artist.id);
    const [track, more] = await Promise.all([
      row.trackId
        ? this.read.tracksByIds([row.trackId], v).then((t) => t[0] ?? null)
        : Promise.resolve(null),
      artistIds.length
        ? this.videos(
            { id: { not: row.id }, artists: { some: { artistId: { in: artistIds } } } },
            v,
            8,
          )
        : Promise.resolve([]),
    ]);
    return {
      ...this.toSummary(row),
      description: row.description,
      likeCount: row.likeCount,
      track,
      more,
    };
  }

  async forTrack(trackIdOrSlug: string, v: Viewer): Promise<VideoSummary[]> {
    const where: Prisma.TrackWhereInput = UUID_RE.test(trackIdOrSlug)
      ? { id: trackIdOrSlug }
      : { slug: trackIdOrSlug.toLowerCase().slice(0, 160) };
    return this.videos({ track: where }, v, 20);
  }

  async forArtist(artistIdOrSlug: string, v: Viewer): Promise<VideoSummary[]> {
    const where: Prisma.ArtistWhereInput = UUID_RE.test(artistIdOrSlug)
      ? { id: artistIdOrSlug }
      : { slug: artistIdOrSlug.toLowerCase().slice(0, 160) };
    return this.videos(
      { OR: [{ artists: { some: { artist: where } } }, { ownerArtist: where }] },
      v,
      50,
    );
  }

  /**
   * Ijro: kirgan foydalanuvchiga. Yuklangan video — HLS master (imzolangan, qisqa muddatli), YouTube — embed.
   * Pre-roll reklama (W34) — faqat o'zimizda joylashgan (HLS) videolarda: YouTube embed o'z monetizatsiyasiga ega va
   * YouTube API qoidalari pleyer atrofida/oldidan uchinchi tomon reklamasini sotishni taqiqlaydi. Qaror va chastota —
   * `AdsService.videoPreroll` (premium / `all_free_mode` / `ads_enabled=false` — reklama yo'q).
   */
  async playback(
    user: AuthUser,
    idOrSlug: string,
    v: Viewer,
    ctx?: AdClientCtx,
  ): Promise<VideoPlayback> {
    const row = await this.resolveVideo(idOrSlug, v);
    // Pleyer va reklama bilan bir xil manba (`users.premium_until` + "hamma bepul" rejimi).
    const premium = await this.entitlements.isPremium(user.id);
    const flags = { adFree: premium, backgroundPlay: premium };
    if (row.source === 'youtube' && row.youtubeVideoId) {
      return {
        kind: 'youtube',
        youtubeVideoId: row.youtubeVideoId,
        embedUrl: `https://www.youtube-nocookie.com/embed/${row.youtubeVideoId}`,
        ...flags,
        ad: null,
      };
    }
    const asset = row.originalAssetId
      ? await this.prisma.mediaAsset.findFirst({
          where: { id: row.originalAssetId, status: 'ready', deletedAt: null },
          select: { metadata: true },
        })
      : null;
    const master = (asset?.metadata as { hlsMaster?: string } | null)?.hlsMaster;
    if (!master) throw Errors.notFound('Video hali tayyor emas', 'VIDEO_NOT_READY');
    const ttl = this.config.get('MEDIA_URL_TTL_SEC');
    const ad = premium
      ? null
      : (await this.ads.videoPreroll(user.id, ctx ?? { country: v.country, deviceInstallId: null }))
          .ad;
    return {
      kind: 'hls',
      url: this.media.signCdnUrl(master, ttl),
      expiresAt: new Date(Date.now() + ttl * 1000).toISOString(),
      ...flags,
      ad,
    };
  }

  /**
   * Ko'rish hisobi (SPEC: tinglash 30 s dan keyin hisoblanadi — video uchun ham `min_play_seconds`; qisqa videoda
   * yarmi). Bitta foydalanuvchi — bitta video uchun soatiga bitta ko'rish (Redis NX), firibgarlikka qarshi.
   */
  async recordView(
    user: AuthUser,
    idOrSlug: string,
    watchedSec: number,
    v: Viewer,
  ): Promise<VideoViewResult> {
    const row = await this.resolveVideo(idOrSlug, v);
    const min = await this.settings.get('min_play_seconds');
    const threshold = row.durationMs
      ? Math.min(min, Math.max(1, Math.floor(row.durationMs / 2000)))
      : min;
    if (watchedSec < threshold) return { counted: false };
    const fresh = await this.redis.set(viewKey(row.id, user.id), '1', 'EX', 3600, 'NX');
    if (!fresh) return { counted: false };
    await this.prisma.video.update({
      where: { id: row.id },
      data: { viewCount: { increment: 1 } },
    });
    return { counted: true };
  }

  // ------------------------------------------------------------------ ringtonlar

  private async formatsFor(ids: string[]): Promise<Map<string, Map<RingtoneFormat, string>>> {
    const out = new Map<string, Map<RingtoneFormat, string>>();
    if (!ids.length) return out;
    const rows = await this.prisma.mediaAsset.findMany({
      where: {
        kind: 'audio_ringtone',
        status: 'ready',
        deletedAt: null,
        ownerEntityType: 'ringtone',
        ownerEntityId: { in: ids },
      },
      select: { ownerEntityId: true, container: true, storageKey: true },
    });
    for (const r of rows) {
      if (!r.ownerEntityId || !(RINGTONE_FORMATS as readonly string[]).includes(r.container ?? ''))
        continue;
      const m = out.get(r.ownerEntityId) ?? new Map<RingtoneFormat, string>();
      m.set(r.container as RingtoneFormat, r.storageKey);
      out.set(r.ownerEntityId, m);
    }
    return out;
  }

  private toRingtone(
    r: RingtoneRow,
    formats: Map<RingtoneFormat, string> | undefined,
  ): RingtoneSummary {
    return {
      id: r.id,
      title: r.title,
      durationSec: Math.round(r.durationMs / 1000),
      artist: r.artist ? this.read.toArtist(r.artist) : null,
      trackId: r.trackId,
      coverUrl:
        this.read.url(r.track?.cover?.storageKey) ?? this.read.url(r.artist?.avatar?.storageKey),
      downloadCount: r.downloadCount,
      formats: RINGTONE_FORMATS.filter((f) => formats?.has(f)),
    };
  }

  private async ringtones(where: Prisma.RingtoneWhereInput): Promise<RingtoneSummary[]> {
    const rows = await this.prisma.ringtone.findMany({
      where: { status: 'published', deletedAt: null, ...where },
      orderBy: [{ downloadCount: 'desc' }, { createdAt: 'desc' }],
      take: 50,
      select: RINGTONE_SELECT,
    });
    const formats = await this.formatsFor(rows.map((r) => r.id));
    // Fayli hali tayyor bo'lmagan ringtonlar ko'rsatilmaydi.
    return rows
      .map((r) => this.toRingtone(r, formats.get(r.id)))
      .filter((r) => r.formats.length > 0);
  }

  ringtonesForTrack(trackIdOrSlug: string, v: Viewer): Promise<RingtoneSummary[]> {
    const where: Prisma.TrackWhereInput = UUID_RE.test(trackIdOrSlug)
      ? { id: trackIdOrSlug }
      : { slug: trackIdOrSlug.toLowerCase().slice(0, 160) };
    return this.ringtones({ track: { AND: [where, this.read.visibleTrackWhere(v)] } });
  }

  ringtonesForArtist(artistIdOrSlug: string): Promise<RingtoneSummary[]> {
    const where: Prisma.ArtistWhereInput = UUID_RE.test(artistIdOrSlug)
      ? { id: artistIdOrSlug }
      : { slug: artistIdOrSlug.toLowerCase().slice(0, 160) };
    return this.ringtones({
      artist: where,
      OR: [{ trackId: null }, { track: { status: 'published', deletedAt: null } }],
    });
  }

  private async quotaFor(
    tx: Prisma.TransactionClient,
    userId: string,
  ): Promise<RingtoneQuota & { since: Date }> {
    const [premium, limit, periodDays] = await Promise.all([
      this.entitlements.isPremium(userId),
      this.settings.get('ringtone_free_downloads'),
      this.settings.get('ringtone_free_period_days'),
    ]);
    const since = new Date(Date.now() - periodDays * 86_400_000);
    // Bitta ringtonni davr ichida qayta yuklash limitni kamaytirmaydi.
    const used = (
      await tx.ringtoneDownload.groupBy({
        by: ['ringtoneId'],
        where: { userId, createdAt: { gte: since } },
      })
    ).length;
    if (premium) return { unlimited: true, limit: null, used, remaining: null, periodDays, since };
    return {
      unlimited: false,
      limit,
      used,
      remaining: Math.max(0, limit - used),
      periodDays,
      since,
    };
  }

  async quota(user: AuthUser): Promise<RingtoneQuota> {
    const { since: _since, ...q } = await this.quotaFor(this.prisma, user.id);
    return q;
  }

  /** Yuklab olish: limit tekshiruvi va yozuv bitta tranzaksiyada (foydalanuvchi bo'yicha qulf — parallel so'rovlar limitni aylanib o'tmaydi). */
  async download(
    user: AuthUser,
    ringtoneId: string,
    format: RingtoneFormat,
  ): Promise<RingtoneDownload> {
    const r = await this.prisma.ringtone.findFirst({
      where: { id: ringtoneId, status: 'published', deletedAt: null },
      select: { id: true, title: true },
    });
    if (!r) throw Errors.notFound('Rington topilmadi');
    const file = (await this.formatsFor([r.id])).get(r.id)?.get(format);
    if (!file) throw Errors.notFound('Rington fayli hali tayyor emas', 'RINGTONE_NOT_READY');
    const quota = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`ringtone-dl:${user.id}`}))`;
      const q = await this.quotaFor(tx, user.id);
      const already =
        (await tx.ringtoneDownload.count({
          where: { userId: user.id, ringtoneId: r.id, createdAt: { gte: q.since } },
        })) > 0;
      if (!q.unlimited && !already && (q.remaining ?? 0) <= 0) {
        throw Errors.forbidden(
          'Ringtonlarni yuklab olish limiti tugadi. Premium bilan cheksiz',
          'RINGTONE_QUOTA_EXCEEDED',
        );
      }
      await tx.ringtoneDownload.create({ data: { ringtoneId: r.id, userId: user.id } });
      if (!already)
        await tx.ringtone.update({
          where: { id: r.id },
          data: { downloadCount: { increment: 1 } },
        });
      const used = already ? q.used : q.used + 1;
      const { since: _since, ...rest } = q;
      return {
        ...rest,
        used,
        remaining: rest.unlimited ? null : Math.max(0, (rest.limit ?? 0) - used),
      };
    });
    const ttl = this.config.get('MEDIA_URL_TTL_SEC');
    const base =
      r.title
        .normalize('NFKD')
        .replace(/[^\w.-]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 80) || 'ringtone';
    return {
      url: this.media.signCdnUrl(file, ttl),
      format,
      mimeType: FORMAT_MIME[format],
      fileName: `${base}.${format}`,
      expiresAt: new Date(Date.now() + ttl * 1000).toISOString(),
      quota,
    };
  }
}
