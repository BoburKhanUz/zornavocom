import { Injectable } from '@nestjs/common';
import { Prisma, type FeaturedItem, type HomeLayoutSection } from '@prisma/client';
import {
  LOCALES,
  type bannerPatchSchema,
  type bannerUpsertSchema,
  type cmsPagePatchSchema,
  type cmsPageUpsertSchema,
  type editorialPlaylistPatchSchema,
  type editorialPlaylistUpsertSchema,
  type homePublishSchema,
  type homeSectionPatchSchema,
  type homeSectionUpsertSchema,
  type Locale,
  type premierePatchSchema,
  type premiereUpsertSchema,
  type translationPatchSchema,
} from '@zornavo/shared';
import { randomBytes } from 'node:crypto';
import type { z } from 'zod';
import { AuditService } from '../../audit/audit.service';
import { Errors } from '../../common/errors/app-exception';
import type { AuthUser } from '../../common/security/auth-user';
import { PrismaService } from '../../prisma/prisma.service';
import { AdminViewHelper } from '../common/admin-view.util';
import { JobQueueService } from '../common/job-queue.service';

type Localized = Partial<Record<Locale, string>>;
interface SectionConfig {
  locales?: Locale[];
  order?: Partial<Record<Locale, number>>;
  publishedAt?: Partial<Record<Locale, string>>;
  [k: string]: unknown;
}

/** Foydalanuvchi matnida xom HTML taqiqlanadi (sahifalar markdown/oddiy matn sifatida xavfsiz render qilinadi). */
const HTML_TAG = /<\s*\/?\s*[a-z!?][^>]*>/i;
const full = (l: Localized) =>
  Object.fromEntries(LOCALES.map((k) => [k, l[k] ?? ''])) as Record<Locale, string>;
const rank = (i: number) => `a${String(i).padStart(6, '0')}`;

/**
 * Muharrirlik: bosh sahifa tartibi (har til uchun, ko'rinish oynalari), bannerlar va premyeralar (featured_items),
 * muharrir pleylistlari, statik sahifalar (4 tilda), tarjima ustidan yozishlar.
 */
@Injectable()
export class EditorialService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly view: AdminViewHelper,
    private readonly jobs: JobQueueService,
  ) {}

  // ------------------------------------------------------------------ bosh sahifa

  private sectionView(s: HomeLayoutSection) {
    const cfg = (s.config ?? {}) as SectionConfig;
    return {
      id: s.id,
      type: s.type,
      title: full((s.titleI18n ?? {}) as Localized),
      locales: cfg.locales ?? (s.locale ? [s.locale as Locale] : [...LOCALES]),
      visible: s.isActive,
      startsAt: s.startsAt?.toISOString() ?? null,
      endsAt: s.endsAt?.toISOString() ?? null,
      position: s.position,
      order: cfg.order ?? {},
      publishedAt: cfg.publishedAt ?? {},
    };
  }

  async listSections(locale?: Locale) {
    const rows = await this.prisma.homeLayoutSection.findMany({
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
      take: 200,
    });
    const views = rows.map((r) => this.sectionView(r));
    if (!locale) return views;
    return views
      .filter((v) => v.locales.includes(locale))
      .sort((a, b) => (a.order[locale] ?? a.position) - (b.order[locale] ?? b.position));
  }

  private window(startsAt?: string | null, endsAt?: string | null) {
    const s = startsAt ? new Date(startsAt) : null;
    const e = endsAt ? new Date(endsAt) : null;
    if (s && e && e <= s)
      throw Errors.badRequest('INVALID_WINDOW', "Tugash vaqti boshlanishdan keyin bo'lishi kerak");
    return { startsAt: s, endsAt: e };
  }

  async createSection(body: z.infer<typeof homeSectionUpsertSchema>, user: AuthUser) {
    const max =
      (await this.prisma.homeLayoutSection.aggregate({ _max: { position: true } }))._max.position ??
      -1;
    const row = await this.prisma.homeLayoutSection.create({
      data: {
        type: body.type,
        titleI18n: body.title,
        position: max + 1,
        isActive: body.visible,
        ...this.window(body.startsAt, body.endsAt),
        config: { ...(body.config ?? {}), locales: body.locales } as Prisma.InputJsonValue,
        createdById: user.id,
      },
    });
    return this.sectionView(row);
  }

  async patchSection(id: string, body: z.infer<typeof homeSectionPatchSchema>, user: AuthUser) {
    const s = await this.prisma.homeLayoutSection.findUnique({ where: { id } });
    if (!s) throw Errors.notFound("Bo'lim topilmadi");
    const cfg = (s.config ?? {}) as SectionConfig;
    const data: Prisma.HomeLayoutSectionUpdateInput = {};
    if (body.type !== undefined) data.type = body.type;
    if (body.title !== undefined)
      data.titleI18n = { ...((s.titleI18n ?? {}) as object), ...body.title };
    if (body.visible !== undefined) data.isActive = body.visible;
    if (body.startsAt !== undefined || body.endsAt !== undefined) {
      Object.assign(
        data,
        this.window(
          body.startsAt !== undefined ? body.startsAt : s.startsAt?.toISOString(),
          body.endsAt !== undefined ? body.endsAt : s.endsAt?.toISOString(),
        ),
      );
    }
    if (body.locales !== undefined || body.config !== undefined)
      data.config = {
        ...cfg,
        ...(body.config ?? {}),
        ...(body.locales ? { locales: body.locales } : {}),
      } as Prisma.InputJsonValue;
    const row = await this.prisma.homeLayoutSection.update({ where: { id }, data });
    await this.audit.recordChange({
      entityType: 'home_section',
      entityId: id,
      diff: { patch: { from: null, to: body } },
      actorUserId: user.id,
      source: 'admin',
    });
    return this.sectionView(row);
  }

  async deleteSection(id: string) {
    const res = await this.prisma.homeLayoutSection.deleteMany({ where: { id } });
    if (!res.count) throw Errors.notFound("Bo'lim topilmadi");
  }

  /** Tanlangan til uchun tartibni e'lon qilish: `order` — shu tilda ko'rinadigan bo'limlar ketma-ketligi. */
  async publishHome(body: z.infer<typeof homePublishSchema>, user: AuthUser) {
    const rows = await this.prisma.homeLayoutSection.findMany({
      where: { id: { in: body.order } },
    });
    if (rows.length !== new Set(body.order).size)
      throw Errors.badRequest('UNKNOWN_SECTION', "Noma'lum bo'lim");
    const now = new Date().toISOString();
    await this.prisma.$transaction(
      body.order.map((id, i) => {
        const s = rows.find((r) => r.id === id)!;
        const cfg = (s.config ?? {}) as SectionConfig;
        return this.prisma.homeLayoutSection.update({
          where: { id },
          data: {
            config: {
              ...cfg,
              order: { ...(cfg.order ?? {}), [body.locale]: i },
              publishedAt: { ...(cfg.publishedAt ?? {}), [body.locale]: now },
            } as Prisma.InputJsonValue,
          },
        });
      }),
    );
    await this.audit.log({
      actorUserId: user.id,
      action: 'editorial.home.publish',
      entityType: 'home_layout',
      entityId: null,
      meta: { locale: body.locale, order: body.order },
    });
    return this.listSections(body.locale);
  }

  // ------------------------------------------------------------------ bannerlar va premyeralar (featured_items)

  private async bannerView(rows: FeaturedItem[]) {
    const urls = await this.view.assetUrls(rows.map((r) => r.imageAssetId));
    const now = Date.now();
    return rows.map((r) => {
      const title = (r.titleI18n ?? {}) as Localized;
      return {
        id: r.id,
        title: full(title),
        imageUrl: (r.imageAssetId && urls.get(r.imageAssetId)) || null,
        imageAssetId: r.imageAssetId,
        targetType: r.targetType,
        targetId: r.targetId,
        targetUrl: `zornavo://${r.targetType}/${r.targetId}`,
        startsAt: r.startsAt.toISOString(),
        endsAt: r.endsAt?.toISOString() ?? null,
        // Banner faqat sarlavhasi bor tillarda ko'rsatiladi
        locales: LOCALES.filter((l) => Boolean(title[l])),
        active: r.startsAt.getTime() <= now ? !r.endsAt || r.endsAt.getTime() > now : true,
        position: r.position,
      };
    });
  }

  async listBanners() {
    return this.bannerView(
      await this.prisma.featuredItem.findMany({
        where: { slot: 'banner' },
        orderBy: [{ position: 'asc' }, { startsAt: 'desc' }],
        take: 200,
      }),
    );
  }

  private async assertTarget(type: string, id: string) {
    const where = { id, deletedAt: null };
    const found =
      type === 'track'
        ? await this.prisma.track.findFirst({ where, select: { id: true } })
        : type === 'album'
          ? await this.prisma.album.findFirst({ where, select: { id: true } })
          : type === 'video'
            ? await this.prisma.video.findFirst({ where, select: { id: true } })
            : type === 'artist'
              ? await this.prisma.artist.findFirst({ where, select: { id: true } })
              : await this.prisma.playlist.findFirst({ where, select: { id: true } });
    if (!found) throw Errors.badRequest('TARGET_NOT_FOUND', "Bog'langan kontent topilmadi");
  }

  private bannerTarget(body: { targetType?: string; targetId?: string; targetUrl?: string }) {
    if (body.targetId && body.targetType)
      return { targetType: body.targetType, targetId: body.targetId };
    const m = body.targetUrl
      ? /^zornavo:\/\/(track|album|video|playlist|artist)\/([0-9a-f-]{36})$/.exec(body.targetUrl)
      : null;
    if (!m)
      throw Errors.badRequest(
        'INVALID_TARGET',
        'Banner manzili: zornavo://<tur>/<id> yoki targetType + targetId',
      );
    return { targetType: m[1]!, targetId: m[2]! };
  }

  async createBanner(body: z.infer<typeof bannerUpsertSchema>, user: AuthUser) {
    const t = this.bannerTarget(body);
    await this.assertTarget(t.targetType, t.targetId);
    const title = Object.fromEntries(
      Object.entries(body.title).filter(([l]) => body.locales.includes(l as Locale)),
    );
    const w = this.window(body.startsAt, body.endsAt);
    const row = await this.prisma.featuredItem.create({
      data: {
        slot: 'banner',
        targetType: t.targetType as never,
        targetId: t.targetId,
        titleI18n: title,
        imageAssetId: body.imageAssetId ?? null,
        startsAt: w.startsAt!,
        endsAt: body.active ? w.endsAt : new Date(),
        createdById: user.id,
      },
    });
    return (await this.bannerView([row]))[0];
  }

  async patchBanner(id: string, body: z.infer<typeof bannerPatchSchema>, user: AuthUser) {
    const b = await this.prisma.featuredItem.findFirst({ where: { id, slot: 'banner' } });
    if (!b) throw Errors.notFound('Banner topilmadi');
    const data: Prisma.FeaturedItemUpdateInput = {};
    if (body.targetId || body.targetUrl) {
      const t = this.bannerTarget({
        targetType: body.targetType ?? b.targetType,
        targetId: body.targetId,
        targetUrl: body.targetUrl,
      });
      await this.assertTarget(t.targetType, t.targetId);
      Object.assign(data, { targetType: t.targetType, targetId: t.targetId });
    }
    if (body.title !== undefined || body.locales !== undefined) {
      const merged = { ...((b.titleI18n ?? {}) as Localized), ...(body.title ?? {}) };
      const locales = body.locales ?? LOCALES.filter((l) => Boolean(merged[l]));
      data.titleI18n = Object.fromEntries(
        Object.entries(merged).filter(([l]) => locales.includes(l as Locale)),
      );
    }
    if (body.imageAssetId !== undefined)
      (data as Record<string, unknown>).imageAssetId = body.imageAssetId;
    if (body.startsAt !== undefined || body.endsAt !== undefined)
      Object.assign(
        data,
        this.window(
          body.startsAt ?? b.startsAt.toISOString(),
          body.endsAt !== undefined ? body.endsAt : b.endsAt?.toISOString(),
        ),
      );
    if (body.active === false) data.endsAt = new Date();
    if (body.active === true && b.endsAt && b.endsAt.getTime() <= Date.now()) data.endsAt = null;
    const row = await this.prisma.featuredItem.update({
      where: { id },
      data: data as Prisma.FeaturedItemUncheckedUpdateInput,
    });
    await this.audit.recordChange({
      entityType: 'banner',
      entityId: id,
      diff: { patch: { from: null, to: body } },
      actorUserId: user.id,
      source: 'admin',
    });
    return (await this.bannerView([row]))[0];
  }

  async deleteFeatured(id: string, slots: string[]) {
    const res = await this.prisma.featuredItem.deleteMany({ where: { id, slot: { in: slots } } });
    if (!res.count) throw Errors.notFound('Topilmadi');
  }

  async listPremieres() {
    const rows = await this.prisma.featuredItem.findMany({
      where: { slot: { in: ['premiere', 'featured'] } },
      orderBy: { startsAt: 'desc' },
      take: 200,
    });
    const tracks = await this.prisma.track.findMany({
      where: { id: { in: rows.filter((r) => r.targetType === 'track').map((r) => r.targetId) } },
      select: {
        id: true,
        title: true,
        artists: { select: { artist: { select: { name: true } } } },
      },
    });
    const albums = await this.prisma.album.findMany({
      where: { id: { in: rows.filter((r) => r.targetType === 'album').map((r) => r.targetId) } },
      select: {
        id: true,
        title: true,
        artists: { select: { artist: { select: { name: true } } } },
      },
    });
    const videos = await this.prisma.video.findMany({
      where: { id: { in: rows.filter((r) => r.targetType === 'video').map((r) => r.targetId) } },
      select: { id: true, title: true, ownerArtist: { select: { name: true } } },
    });
    const now = Date.now();
    return rows.map((r) => {
      const t = tracks.find((x) => x.id === r.targetId) ?? albums.find((x) => x.id === r.targetId);
      const v = videos.find((x) => x.id === r.targetId);
      return {
        id: r.id,
        title: t?.title ?? v?.title ?? '—',
        artist: t ? t.artists.map((a) => a.artist.name).join(', ') : (v?.ownerArtist?.name ?? ''),
        kind: r.slot as 'premiere' | 'featured',
        targetType: r.targetType,
        targetId: r.targetId,
        startsAt: r.startsAt.toISOString(),
        endsAt: r.endsAt?.toISOString() ?? r.startsAt.toISOString(),
        slot: r.position,
        locale: r.locale,
        status:
          r.startsAt.getTime() > now
            ? 'scheduled'
            : r.endsAt && r.endsAt.getTime() <= now
              ? 'ended'
              : 'active',
      };
    });
  }

  async createPremiere(body: z.infer<typeof premiereUpsertSchema>, user: AuthUser) {
    await this.assertTarget(body.targetType, body.targetId);
    const w = this.window(body.startsAt, body.endsAt);
    const row = await this.prisma.featuredItem.create({
      data: {
        slot: body.kind,
        targetType: body.targetType,
        targetId: body.targetId,
        position: body.slot,
        locale: body.locale,
        startsAt: w.startsAt!,
        endsAt: w.endsAt,
        createdById: user.id,
      },
    });
    return (await this.listPremieres()).find((p) => p.id === row.id);
  }

  async patchPremiere(id: string, body: z.infer<typeof premierePatchSchema>) {
    const p = await this.prisma.featuredItem.findFirst({
      where: { id, slot: { in: ['premiere', 'featured'] } },
    });
    if (!p) throw Errors.notFound('Premyera topilmadi');
    if (body.targetId) await this.assertTarget(body.targetType ?? p.targetType, body.targetId);
    const w = this.window(
      body.startsAt ?? p.startsAt.toISOString(),
      body.endsAt ?? p.endsAt?.toISOString(),
    );
    await this.prisma.featuredItem.update({
      where: { id },
      data: {
        ...(body.kind ? { slot: body.kind } : {}),
        ...(body.targetType ? { targetType: body.targetType } : {}),
        ...(body.targetId ? { targetId: body.targetId } : {}),
        ...(body.slot !== undefined ? { position: body.slot } : {}),
        ...(body.locale !== undefined ? { locale: body.locale } : {}),
        startsAt: w.startsAt!,
        endsAt: w.endsAt,
      },
    });
    return (await this.listPremieres()).find((x) => x.id === id);
  }

  // ------------------------------------------------------------------ muharrir pleylistlari

  async listPlaylists() {
    const rows = await this.prisma.playlist.findMany({
      where: { kind: 'editorial', deletedAt: null },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
      take: 200,
      include: { tracks: { orderBy: { rank: 'asc' }, select: { trackId: true } } },
    });
    return rows.map((p) => ({
      id: p.id,
      name: p.title,
      description: p.description ?? '',
      trackIds: p.tracks.map((t) => t.trackId),
      status: (p.editorialStatus === 'archived' ? 'draft' : (p.editorialStatus ?? 'draft')) as
        'draft' | 'scheduled' | 'published',
      publishAt: p.publishAt?.toISOString() ?? null,
      followers: p.likeCount,
    }));
  }

  private async playlistTracks(
    tx: Prisma.TransactionClient,
    playlistId: string,
    trackIds: string[],
    userId: string,
  ) {
    const uniq = [...new Set(trackIds)];
    if (uniq.length !== trackIds.length)
      throw Errors.badRequest('DUPLICATE_TRACKS', 'Trek takrorlangan');
    const found = await tx.track.findMany({
      where: { id: { in: uniq }, deletedAt: null, status: { in: ['published', 'scheduled'] } },
      select: { id: true, durationMs: true },
    });
    if (found.length !== uniq.length)
      throw Errors.badRequest(
        'TRACK_NOT_AVAILABLE',
        "Ba'zi treklar e'lon qilinmagan yoki topilmadi",
        { missing: uniq.filter((id) => !found.some((f) => f.id === id)) },
      );
    await tx.playlistTrack.deleteMany({ where: { playlistId } });
    await tx.playlistTrack.createMany({
      data: uniq.map((trackId, i) => ({
        playlistId,
        trackId,
        rank: rank(i),
        addedByUserId: userId,
      })),
    });
    return {
      trackCount: uniq.length,
      durationSec: Math.round(found.reduce((s, t) => s + t.durationMs, 0) / 1000),
    };
  }

  private editorialStatus(status: 'draft' | 'scheduled' | 'published', publishAt: string | null) {
    if (status === 'scheduled' && (!publishAt || new Date(publishAt).getTime() <= Date.now()))
      throw Errors.badRequest('INVALID_SCHEDULE', "Rejalashtirish vaqti kelajakda bo'lishi kerak");
    return {
      editorialStatus: status,
      publishAt: status === 'published' ? new Date() : publishAt ? new Date(publishAt) : null,
      visibility: (status === 'published' ? 'public' : 'private') as 'public' | 'private',
    };
  }

  async createPlaylist(body: z.infer<typeof editorialPlaylistUpsertSchema>, user: AuthUser) {
    const id = await this.prisma.$transaction(async (tx) => {
      const p = await tx.playlist.create({
        data: {
          kind: 'editorial',
          title: body.name,
          description: body.description,
          shareToken: randomBytes(12).toString('base64url'),
          ...this.editorialStatus(body.status, body.publishAt),
        },
      });
      const stats = await this.playlistTracks(tx, p.id, body.trackIds, user.id);
      await tx.playlist.update({ where: { id: p.id }, data: stats });
      return p.id;
    });
    if (body.status === 'published')
      await this.jobs.searchIndex({
        op: 'upsert',
        entityType: 'playlist',
        entityIds: [id],
        reason: 'editorial',
      });
    return (await this.listPlaylists()).find((p) => p.id === id);
  }

  async patchPlaylist(
    id: string,
    body: z.infer<typeof editorialPlaylistPatchSchema>,
    user: AuthUser,
  ) {
    const p = await this.prisma.playlist.findFirst({
      where: { id, kind: 'editorial', deletedAt: null },
    });
    if (!p) throw Errors.notFound('Pleylist topilmadi');
    await this.prisma.$transaction(async (tx) => {
      const data: Prisma.PlaylistUpdateInput = {};
      if (body.name !== undefined) data.title = body.name;
      if (body.description !== undefined) data.description = body.description;
      if (body.status !== undefined)
        Object.assign(
          data,
          this.editorialStatus(body.status, body.publishAt ?? p.publishAt?.toISOString() ?? null),
        );
      else if (body.publishAt !== undefined)
        data.publishAt = body.publishAt ? new Date(body.publishAt) : null;
      if (body.trackIds !== undefined)
        Object.assign(data, await this.playlistTracks(tx, id, body.trackIds, user.id));
      await tx.playlist.update({ where: { id }, data });
    });
    await this.audit.recordChange({
      entityType: 'playlist',
      entityId: id,
      diff: { patch: { from: null, to: { ...body, trackIds: body.trackIds?.length } } },
      actorUserId: user.id,
      source: 'admin',
    });
    await this.jobs.searchIndex({
      op: body.status && body.status !== 'published' ? 'delete' : 'upsert',
      entityType: 'playlist',
      entityIds: [id],
      reason: 'editorial',
    });
    return (await this.listPlaylists()).find((x) => x.id === id);
  }

  // ------------------------------------------------------------------ statik sahifalar

  private checkNoHtml(texts: Localized) {
    for (const [l, v] of Object.entries(texts))
      if (v && HTML_TAG.test(v))
        throw Errors.badRequest(
          'HTML_NOT_ALLOWED',
          'HTML teglar qabul qilinmaydi — markdown yoki oddiy matn',
          { locale: l },
        );
  }

  async listPages() {
    const rows = await this.prisma.cmsPage.findMany({
      orderBy: { slug: 'asc' },
      take: 200,
      include: { contents: true },
    });
    return rows.map((p) => ({
      id: p.id,
      slug: p.slug,
      title: full(Object.fromEntries(p.contents.map((c) => [c.locale, c.title]))),
      body: full(Object.fromEntries(p.contents.map((c) => [c.locale, c.body]))),
      status: p.status === 'published' ? ('published' as const) : ('draft' as const),
      updatedAt: [p.updatedAt, ...p.contents.map((c) => c.updatedAt)]
        .sort((a, b) => b.getTime() - a.getTime())[0]!
        .toISOString(),
    }));
  }

  private async upsertContents(
    tx: Prisma.TransactionClient,
    pageId: string,
    title: Localized,
    body: Localized,
  ) {
    for (const l of LOCALES) {
      if (title[l] === undefined && body[l] === undefined) continue;
      await tx.cmsPageContent.upsert({
        where: { pageId_locale: { pageId, locale: l } },
        create: { pageId, locale: l, title: title[l] ?? '', body: body[l] ?? '' },
        update: {
          ...(title[l] !== undefined ? { title: title[l] } : {}),
          ...(body[l] !== undefined ? { body: body[l] } : {}),
        },
      });
    }
  }

  async createPage(body: z.infer<typeof cmsPageUpsertSchema>, user: AuthUser) {
    this.checkNoHtml(body.title);
    this.checkNoHtml(body.body);
    if (body.status === 'published' && !body.title['uz-Latn'])
      throw Errors.badRequest('MISSING_DEFAULT_LOCALE', 'Asosiy til (uz-Latn) sarlavhasi majburiy');
    try {
      const id = await this.prisma.$transaction(async (tx) => {
        const p = await tx.cmsPage.create({
          data: {
            slug: body.slug,
            status: body.status,
            publishedAt: body.status === 'published' ? new Date() : null,
            updatedById: user.id,
          },
        });
        await this.upsertContents(tx, p.id, body.title, body.body);
        return p.id;
      });
      return (await this.listPages()).find((p) => p.id === id);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')
        throw Errors.conflict('SLUG_TAKEN', 'Bu slug band');
      throw err;
    }
  }

  async patchPage(id: string, body: z.infer<typeof cmsPagePatchSchema>, user: AuthUser) {
    const page = await this.prisma.cmsPage.findUnique({
      where: { id },
      include: { contents: true },
    });
    if (!page) throw Errors.notFound('Sahifa topilmadi');
    if (body.title) this.checkNoHtml(body.title);
    if (body.body) this.checkNoHtml(body.body);
    const write = async (tx: Prisma.TransactionClient) => {
      await tx.cmsPage.update({
        where: { id },
        data: {
          ...(body.slug ? { slug: body.slug } : {}),
          ...(body.status
            ? {
                status: body.status,
                publishedAt:
                  body.status === 'published' ? (page.publishedAt ?? new Date()) : page.publishedAt,
              }
            : {}),
          updatedById: user.id,
        },
      });
      await this.upsertContents(tx, id, body.title ?? {}, body.body ?? {});
    };
    try {
      await this.prisma.$transaction(write);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')
        throw Errors.conflict('SLUG_TAKEN', 'Bu slug band');
      throw err;
    }
    await this.audit.recordChange({
      entityType: 'cms_page',
      entityId: id,
      diff: { fields: { from: null, to: Object.keys(body) } },
      actorUserId: user.id,
      source: 'admin',
    });
    return (await this.listPages()).find((p) => p.id === id);
  }

  // ------------------------------------------------------------------ tarjimalar

  async listTranslations(q?: string) {
    const rows = await this.prisma.translationOverride.findMany({
      where: q
        ? {
            OR: [
              { key: { contains: q, mode: 'insensitive' } },
              { value: { contains: q, mode: 'insensitive' } },
            ],
          }
        : {},
      orderBy: { key: 'asc' },
      take: 5000,
    });
    const by = new Map<string, Record<string, string>>();
    for (const r of rows) {
      const k = r.namespace === 'all' ? r.key : `${r.namespace}:${r.key}`;
      by.set(k, { ...(by.get(k) ?? {}), [r.locale]: r.value });
    }
    return [...by.entries()].map(([key, v]) => ({ key, ...full(v) }));
  }

  async patchTranslation(
    rawKey: string,
    body: z.infer<typeof translationPatchSchema>,
    user: AuthUser,
  ) {
    if (!/^([a-z]{2,32}:)?[A-Za-z0-9_.-]{1,255}$/.test(rawKey))
      throw Errors.badRequest('INVALID_KEY', "Kalit formati noto'g'ri");
    const [namespace, key] = rawKey.includes(':')
      ? (rawKey.split(':', 2) as [string, string])
      : ['all', rawKey];
    this.checkNoHtml(body);
    for (const [locale, value] of Object.entries(body)) {
      if (value === undefined) continue;
      if (value === '')
        await this.prisma.translationOverride.deleteMany({ where: { namespace, key, locale } });
      else
        await this.prisma.translationOverride.upsert({
          where: { namespace_key_locale: { namespace, key, locale } },
          create: { namespace, key, locale, value, updatedById: user.id },
          update: { value, updatedById: user.id },
        });
    }
    const rows = await this.prisma.translationOverride.findMany({ where: { namespace, key } });
    return { key: rawKey, ...full(Object.fromEntries(rows.map((r) => [r.locale, r.value]))) };
  }
}
