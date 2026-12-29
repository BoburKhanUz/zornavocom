import { Injectable } from '@nestjs/common';
import { Prisma, type SlugEntityType, type Video } from '@prisma/client';
import {
  IMPORT_CSV_COLUMNS,
  RELEASE_LANGUAGES,
  type BulkImportReport,
  type BulkImportRequest,
  type MergeRequest,
} from '@zornavo/shared';
import type { z } from 'zod';
import type { historyQuerySchema } from '@zornavo/shared';
import { AuditService } from '../../audit/audit.service';
import { Errors } from '../../common/errors/app-exception';
import type { AuthUser } from '../../common/security/auth-user';
import { statusOnPublish } from '../../media-extras/video-lifecycle';
import { PrismaService } from '../../prisma/prisma.service';
import { AdminViewHelper } from '../common/admin-view.util';
import { JobQueueService } from '../common/job-queue.service';
import { parseCsv } from './csv';

/** Qaytarish (revert) mumkin bo'lgan maydonlar — boshqalari (masalan, egalik) tarixdan qaytarilmaydi. */
const REVERTABLE: Record<string, readonly string[]> = {
  artist: [
    'name',
    'slug',
    'bio',
    'autoApprove',
    'isClaimable',
    'verifiedAt',
    'isAi',
    'status',
    'city',
    'avatarAssetId',
    'bannerAssetId',
  ],
  album: [
    'title',
    'slug',
    'type',
    'explicit',
    'upc',
    'releaseAt',
    'releaseDate',
    'genreId',
    'language',
    'copyrightLine',
    'coverAssetId',
    'status',
    'takenDownAt',
    'takedownReason',
  ],
  track: [
    'title',
    'slug',
    'version',
    'isrc',
    'explicit',
    'isAi',
    'genreId',
    'language',
    'commentsEnabled',
    'status',
    'takenDownAt',
    'takedownReason',
  ],
  video: ['title', 'explicit', 'trackId', 'status'],
  genre: ['slug', 'nameI18n', 'isActive'],
};
const DATE_FIELDS = new Set([
  'verifiedAt',
  'releaseAt',
  'releaseDate',
  'takenDownAt',
  'publishedAt',
]);

const trackRowSelect = {
  id: true,
  title: true,
  durationMs: true,
  playCount: true,
  explicit: true,
  isrc: true,
  status: true,
  genre: { select: { slug: true } },
  artists: { select: { artist: { select: { name: true } } } },
  releaseTracks: { select: { album: { select: { title: true } } }, take: 1 },
} satisfies Prisma.TrackSelect;

/**
 * Katalog operatsiyalari: tahrir tarixi va qaytarish, dublikatlar va birlashtirish (EntityMerge), ommaviy import.
 */
@Injectable()
export class CatalogOpsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly view: AdminViewHelper,
    private readonly jobs: JobQueueService,
    private readonly audit: AuditService,
  ) {}

  // ------------------------------------------------------------------ tarix

  async history(q: z.infer<typeof historyQuerySchema>) {
    const rows = await this.prisma.entityChange.findMany({
      where: {
        entityType: q.entityType ? q.entityType : { in: Object.keys(REVERTABLE) },
        ...(q.entityId ? { entityId: q.entityId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: q.limit,
      skip: q.offset,
    });
    const names = await this.view.userNames(rows.map((r) => r.actorUserId));
    const titles = await this.titles(rows.map((r) => ({ type: r.entityType, id: r.entityId })));
    const s = (v: unknown) =>
      v === null || v === undefined ? null : typeof v === 'object' ? JSON.stringify(v) : String(v);
    return rows.map((r) => ({
      id: r.id,
      entityType: r.entityType,
      entityId: r.entityId,
      entityTitle: titles.get(r.entityId) ?? '—',
      actor: (r.actorUserId && names.get(r.actorUserId)) || r.source,
      at: r.createdAt.toISOString(),
      source: r.source,
      reverted: Boolean(r.revertedById),
      revertOfId: r.revertOfId,
      diff: Object.entries((r.diff ?? {}) as Record<string, { from: unknown; to: unknown }>).map(
        ([field, v]) => ({ field, before: s(v?.from), after: s(v?.to) }),
      ),
    }));
  }

  private async titles(refs: { type: string; id: string }[]): Promise<Map<string, string>> {
    const by = (t: string) => [...new Set(refs.filter((r) => r.type === t).map((r) => r.id))];
    const [a, al, t, v, g] = await Promise.all([
      this.prisma.artist.findMany({
        where: { id: { in: by('artist') } },
        select: { id: true, name: true },
      }),
      this.prisma.album.findMany({
        where: { id: { in: by('album') } },
        select: { id: true, title: true },
      }),
      this.prisma.track.findMany({
        where: { id: { in: by('track') } },
        select: { id: true, title: true },
      }),
      this.prisma.video.findMany({
        where: { id: { in: by('video') } },
        select: { id: true, title: true },
      }),
      this.prisma.genre.findMany({
        where: { id: { in: by('genre') } },
        select: { id: true, slug: true },
      }),
    ]);
    return new Map<string, string>([
      ...a.map((x) => [x.id, x.name] as const),
      ...al.map((x) => [x.id, x.title] as const),
      ...t.map((x) => [x.id, x.title] as const),
      ...v.map((x) => [x.id, x.title] as const),
      ...g.map((x) => [x.id, x.slug] as const),
    ]);
  }

  /**
   * O'zgarishni qaytarish: maydonlar `from` qiymatiga qaytadi, agar keyin yana o'zgarmagan bo'lsa (aks holda 409 REVERT_STALE).
   * Yangi entity_changes yozuvi (revert_of_id) va asl yozuvda reverted_by_id.
   */
  async revert(changeId: string, user: AuthUser) {
    const ch = await this.prisma.entityChange.findUnique({ where: { id: changeId } });
    if (!ch) throw Errors.notFound("O'zgarish topilmadi");
    const allowed = REVERTABLE[ch.entityType];
    if (!allowed)
      throw Errors.badRequest('REVERT_UNSUPPORTED', "Bu turdagi o'zgarishni qaytarib bo'lmaydi");
    if (ch.revertedById) throw Errors.conflict('ALREADY_REVERTED', 'Allaqachon qaytarilgan');
    const diff = (ch.diff ?? {}) as Record<string, { from: unknown; to: unknown }>;
    const fields = Object.keys(diff).filter((f) => allowed.includes(f));
    if (!fields.length) throw Errors.badRequest('REVERT_UNSUPPORTED', "Qaytariladigan maydon yo'q");
    const delegate = (tx: Prisma.TransactionClient) =>
      ({ artist: tx.artist, album: tx.album, track: tx.track, video: tx.video, genre: tx.genre })[
        ch.entityType as 'artist'
      ] as unknown as {
        findUnique(a: unknown): Promise<Record<string, unknown> | null>;
        update(a: unknown): Promise<unknown>;
      };
    const norm = (v: unknown) =>
      v instanceof Date ? v.toISOString() : typeof v === 'bigint' ? v.toString() : v;
    const out = await this.prisma
      .$transaction(async (tx) => {
        const current = await delegate(tx).findUnique({ where: { id: ch.entityId } });
        if (!current) throw Errors.notFound("Ob'ekt topilmadi");
        const stale = fields.filter(
          (f) => JSON.stringify(norm(current[f])) !== JSON.stringify(diff[f]!.to),
        );
        if (stale.length) throw new (class extends Error {})('stale:' + stale.join(','));
        const data = Object.fromEntries(
          fields.map((f) => [
            f,
            DATE_FIELDS.has(f) && diff[f]!.from
              ? new Date(String(diff[f]!.from))
              : (diff[f]!.from ?? null),
          ]),
        );
        // Fayli tayyor bo'lmagan klip qaytarish orqali ham ochilib qolmasin.
        if (ch.entityType === 'video' && data.status === 'published')
          data.status = await statusOnPublish(tx, current as unknown as Video);
        if (ch.entityType !== 'genre' && 'slug' in data && typeof current.slug === 'string') {
          await tx.slugRedirect.upsert({
            where: {
              entityType_oldSlug: {
                entityType: ch.entityType as SlugEntityType,
                oldSlug: current.slug,
              },
            },
            create: {
              entityType: ch.entityType as SlugEntityType,
              oldSlug: current.slug,
              entityId: ch.entityId,
            },
            update: { entityId: ch.entityId },
          });
          // Qaytarilayotgan slug redirect bo'lib qolmasin
          await tx.slugRedirect.deleteMany({
            where: { entityType: ch.entityType as SlugEntityType, oldSlug: String(data.slug) },
          });
        }
        await delegate(tx).update({ where: { id: ch.entityId }, data });
        const revDiff = Object.fromEntries(
          fields.map((f) => [
            f,
            { from: diff[f]!.to, to: f === 'status' ? data.status : diff[f]!.from },
          ]),
        );
        const rec = await tx.entityChange.create({
          data: {
            entityType: ch.entityType,
            entityId: ch.entityId,
            diff: revDiff as Prisma.InputJsonValue,
            actorUserId: user.id,
            source: 'revert',
            revertOfId: ch.id,
          },
        });
        await tx.entityChange.update({ where: { id: ch.id }, data: { revertedById: user.id } });
        return rec;
      })
      .catch((err: Error) => {
        if (err.message?.startsWith('stale:'))
          throw Errors.conflict(
            'REVERT_STALE',
            `Maydon keyin yana o'zgargan: ${err.message.slice(6)}`,
          );
        throw err;
      });
    if (['artist', 'album', 'track', 'video'].includes(ch.entityType))
      await this.jobs.searchIndex({
        op: 'upsert',
        entityType: ch.entityType as 'track',
        entityIds: [ch.entityId],
        reason: 'revert',
      });
    return { id: out.id, revertOfId: ch.id };
  }

  // ------------------------------------------------------------------ dublikatlar

  /**
   * Dublikat juftliklari: (1) audio fingerprint mosligi (worker, verdict yo'q), (2) bir xil ISRC, (3) bir xil nom + asosiy artist.
   * ID: fingerprint uchun match UUID, boshqalari `meta-<trackA>-<trackB>` (dismiss holati entity_changes'da).
   */
  async duplicates(limit = 100) {
    const pairs: {
      id: string;
      a: string;
      b: string;
      similarity: number;
      reason: 'fingerprint' | 'metadata';
    }[] = [];
    const fps = await this.prisma.audioFingerprintMatch.findMany({
      where: { verdict: null, score: { gte: 0.8 } },
      orderBy: { score: 'desc' },
      take: limit,
    });
    for (const m of fps) {
      const [ta, tb] = await Promise.all([
        this.prisma.track.findFirst({
          where: { audioAssetId: m.assetId, deletedAt: null },
          select: { id: true },
        }),
        this.prisma.track.findFirst({
          where: { audioAssetId: m.matchedAssetId, deletedAt: null },
          select: { id: true },
        }),
      ]);
      if (ta && tb && ta.id !== tb.id)
        pairs.push({
          id: m.id,
          a: ta.id,
          b: tb.id,
          similarity: Number(m.score),
          reason: 'fingerprint',
        });
    }
    const meta = await this.prisma.$queryRaw<{ a: string; b: string; kind: string }[]>`
      SELECT t1.id::text AS a, t2.id::text AS b, CASE WHEN t1.isrc IS NOT NULL AND t1.isrc = t2.isrc THEN 'isrc' ELSE 'title' END AS kind
      FROM tracks t1
      JOIN tracks t2 ON t1.id < t2.id AND t2.deleted_at IS NULL
      JOIN track_artists a1 ON a1.track_id = t1.id AND a1.role = 'primary'
      JOIN track_artists a2 ON a2.track_id = t2.id AND a2.role = 'primary' AND a2.artist_id = a1.artist_id
      WHERE t1.deleted_at IS NULL
        AND ((t1.isrc IS NOT NULL AND t1.isrc = t2.isrc) OR (lower(t1.title) = lower(t2.title) AND coalesce(t1.version, '') = coalesce(t2.version, '')))
      LIMIT ${limit}`;
    const dismissed = new Set(
      (
        await this.prisma.entityChange.findMany({
          where: { entityType: 'duplicate_pair', source: 'dismiss' },
          select: { diff: true },
          take: 5000,
        })
      ).map((d) => String((d.diff as { pair?: { to?: string } }).pair?.to ?? '')),
    );
    for (const m of meta) {
      const id = `meta-${m.a}-${m.b}`;
      if (
        !dismissed.has(id) &&
        !pairs.some((p) => (p.a === m.a && p.b === m.b) || (p.a === m.b && p.b === m.a))
      )
        pairs.push({
          id,
          a: m.a,
          b: m.b,
          similarity: m.kind === 'isrc' ? 0.99 : 0.85,
          reason: 'metadata',
        });
    }
    const ids = [...new Set(pairs.flatMap((p) => [p.a, p.b]))];
    const tracks = new Map(
      (
        await this.prisma.track.findMany({ where: { id: { in: ids } }, select: trackRowSelect })
      ).map((t) => [t.id, t]),
    );
    const row = (id: string) => {
      const t = tracks.get(id)!;
      return {
        id: t.id,
        title: t.title,
        artist: t.artists.map((x) => x.artist.name).join(', '),
        album: t.releaseTracks[0]?.album.title ?? '',
        genre: t.genre?.slug ?? '',
        durationSec: Math.round(t.durationMs / 1000),
        streams: Number(t.playCount),
        explicit: t.explicit,
        isrc: t.isrc ?? '',
        status: t.status,
      };
    };
    return pairs
      .filter((p) => tracks.has(p.a) && tracks.has(p.b))
      .slice(0, limit)
      .map((p) => ({
        id: p.id,
        similarity: p.similarity,
        reason: p.reason,
        a: row(p.a),
        b: row(p.b),
      }));
  }

  private async resolvePair(
    pairId: string,
  ): Promise<{ a: string; b: string; fingerprintId?: string }> {
    const m = /^meta-([0-9a-f-]{36})-([0-9a-f-]{36})$/.exec(pairId);
    if (m) return { a: m[1]!, b: m[2]! };
    if (!/^[0-9a-f-]{36}$/.test(pairId))
      throw Errors.badRequest('VALIDATION_ERROR', "Juftlik ID noto'g'ri");
    const fp = await this.prisma.audioFingerprintMatch.findUnique({ where: { id: pairId } });
    if (!fp) throw Errors.notFound('Juftlik topilmadi');
    const [ta, tb] = await Promise.all([
      this.prisma.track.findFirst({
        where: { audioAssetId: fp.assetId, deletedAt: null },
        select: { id: true },
      }),
      this.prisma.track.findFirst({
        where: { audioAssetId: fp.matchedAssetId, deletedAt: null },
        select: { id: true },
      }),
    ]);
    if (!ta || !tb) throw Errors.notFound('Juftlik treklari topilmadi');
    return { a: ta.id, b: tb.id, fingerprintId: fp.id };
  }

  async dismissDuplicate(pairId: string, user: AuthUser) {
    const p = await this.resolvePair(pairId);
    if (p.fingerprintId)
      await this.prisma.audioFingerprintMatch.update({
        where: { id: p.fingerprintId },
        data: { verdict: 'dismissed', reviewedById: user.id },
      });
    await this.prisma.entityChange.create({
      data: {
        entityType: 'duplicate_pair',
        entityId: p.a,
        diff: { pair: { from: null, to: pairId } },
        actorUserId: user.id,
        source: 'dismiss',
      },
    });
  }

  async mergeDuplicate(pairId: string, primary: 'a' | 'b', user: AuthUser) {
    const p = await this.resolvePair(pairId);
    const [target, source] = primary === 'a' ? [p.a, p.b] : [p.b, p.a];
    const res = await this.merge(
      { entityType: 'track', targetId: target, sourceIds: [source] },
      user,
    );
    if (p.fingerprintId)
      await this.prisma.audioFingerprintMatch.update({
        where: { id: p.fingerprintId },
        data: { verdict: 'duplicate_merged', reviewedById: user.id },
      });
    return res;
  }

  // ------------------------------------------------------------------ birlashtirish

  /**
   * Birlashtirish: manbalar (sourceIds) maqsadga (targetId) qo'shiladi — bog'liqliklar (relizlar, pleylistlar, layklar,
   * izohlar, kreditlar, obunachilar, egalik) ko'chiriladi, manba yumshoq o'chiriladi, eski slug → maqsad redirect.
   * Hammasi bitta tranzaksiyada; `entity_merges` ga snapshot yoziladi. Tinglash tarixi (play_events) ko'chirilmaydi —
   * royalti davrlari buzilmasligi uchun; statistikalar worker'da manba → maqsad xaritasi orqali birlashtiriladi.
   */
  async merge(body: MergeRequest, user: AuthUser) {
    if (body.sourceIds.includes(body.targetId))
      throw Errors.badRequest('MERGE_SELF', "Maqsad manbalar ichida bo'lmasin");
    const t = body.targetId;
    const src = body.sourceIds;
    const result = await this.prisma.$transaction(
      async (tx) => {
        if (body.entityType === 'track') {
          const target = await tx.track.findFirst({ where: { id: t, deletedAt: null } });
          const sources = await tx.track.findMany({ where: { id: { in: src }, deletedAt: null } });
          if (!target || sources.length !== src.length) throw Errors.notFound('Trek topilmadi');
          await tx.$executeRaw`INSERT INTO release_tracks (album_id, track_id, disc_number, position, created_at)
            SELECT album_id, ${t}::uuid, disc_number, position, created_at FROM release_tracks rt WHERE track_id = ANY(${src}::uuid[])
            AND NOT EXISTS (SELECT 1 FROM release_tracks x WHERE x.album_id = rt.album_id AND x.track_id = ${t}::uuid)
            ON CONFLICT DO NOTHING`;
          await tx.$executeRaw`DELETE FROM release_tracks WHERE track_id = ANY(${src}::uuid[])`;
          await tx.$executeRaw`UPDATE playlist_tracks SET track_id = ${t}::uuid WHERE track_id = ANY(${src}::uuid[])`;
          await tx.$executeRaw`INSERT INTO track_likes (user_id, track_id, created_at) SELECT user_id, ${t}::uuid, created_at FROM track_likes WHERE track_id = ANY(${src}::uuid[]) ON CONFLICT DO NOTHING`;
          await tx.$executeRaw`DELETE FROM track_likes WHERE track_id = ANY(${src}::uuid[])`;
          await tx.$executeRaw`UPDATE comments SET track_id = ${t}::uuid WHERE track_id = ANY(${src}::uuid[])`;
          await tx.$executeRaw`UPDATE videos SET track_id = ${t}::uuid WHERE track_id = ANY(${src}::uuid[])`;
          await tx.$executeRaw`UPDATE ringtones SET track_id = ${t}::uuid WHERE track_id = ANY(${src}::uuid[])`;
          await tx.$executeRaw`INSERT INTO track_artists (track_id, artist_id, role, position) SELECT ${t}::uuid, artist_id, role, position FROM track_artists WHERE track_id = ANY(${src}::uuid[]) ON CONFLICT DO NOTHING`;
          // Kreditlar: maqsadda yo'q (rol + ism) bo'lganlari ko'chiriladi
          await tx.$executeRaw`UPDATE track_credits c SET track_id = ${t}::uuid WHERE track_id = ANY(${src}::uuid[])
            AND NOT EXISTS (SELECT 1 FROM track_credits x WHERE x.track_id = ${t}::uuid AND x.role = c.role AND lower(x.name) = lower(c.name))`;
          await tx.track.updateMany({
            where: { id: { in: src } },
            data: {
              deletedAt: new Date(),
              status: 'taken_down',
              takenDownAt: new Date(),
              takedownReason: 'other',
              isrc: null,
            },
          });
          for (const s of sources) await this.redirectTx(tx, 'track', s.slug, t);
          return {
            snapshot: sources.map((s) => ({
              id: s.id,
              title: s.title,
              slug: s.slug,
              isrc: s.isrc,
            })),
          };
        }
        if (body.entityType === 'album') {
          const target = await tx.album.findFirst({ where: { id: t, deletedAt: null } });
          const sources = await tx.album.findMany({ where: { id: { in: src }, deletedAt: null } });
          if (!target || sources.length !== src.length) throw Errors.notFound('Albom topilmadi');
          const max =
            (await tx.releaseTrack.aggregate({ where: { albumId: t }, _max: { position: true } }))
              ._max.position ?? 0;
          await tx.$executeRaw`INSERT INTO release_tracks (album_id, track_id, disc_number, position, created_at)
            SELECT ${t}::uuid, track_id, 1, ${max}::int + row_number() OVER (ORDER BY disc_number, position), now() FROM release_tracks rt
            WHERE album_id = ANY(${src}::uuid[]) AND NOT EXISTS (SELECT 1 FROM release_tracks x WHERE x.album_id = ${t}::uuid AND x.track_id = rt.track_id)`;
          await tx.$executeRaw`DELETE FROM release_tracks WHERE album_id = ANY(${src}::uuid[])`;
          await tx.$executeRaw`INSERT INTO album_likes (user_id, album_id, created_at) SELECT user_id, ${t}::uuid, created_at FROM album_likes WHERE album_id = ANY(${src}::uuid[]) ON CONFLICT DO NOTHING`;
          await tx.$executeRaw`DELETE FROM album_likes WHERE album_id = ANY(${src}::uuid[])`;
          await tx.album.updateMany({
            where: { id: { in: src } },
            data: {
              deletedAt: new Date(),
              status: 'taken_down',
              takenDownAt: new Date(),
              takedownReason: 'other',
            },
          });
          await tx.album.update({
            where: { id: t },
            data: { trackCount: await tx.releaseTrack.count({ where: { albumId: t } }) },
          });
          for (const s of sources) await this.redirectTx(tx, 'album', s.slug, t);
          return { snapshot: sources.map((s) => ({ id: s.id, title: s.title, slug: s.slug })) };
        }
        const target = await tx.artist.findFirst({ where: { id: t, deletedAt: null } });
        const sources = await tx.artist.findMany({ where: { id: { in: src }, deletedAt: null } });
        if (!target || sources.length !== src.length) throw Errors.notFound('Artist topilmadi');
        for (const table of ['track_artists', 'album_artists', 'video_artists'] as const) {
          const key =
            table === 'track_artists'
              ? 'track_id'
              : table === 'album_artists'
                ? 'album_id'
                : 'video_id';
          await tx.$executeRawUnsafe(
            `INSERT INTO ${table} (${key}, artist_id, role, position) SELECT ${key}, $1::uuid, role, position FROM ${table} WHERE artist_id = ANY($2::uuid[]) ON CONFLICT DO NOTHING`,
            t,
            src,
          );
          await tx.$executeRawUnsafe(`DELETE FROM ${table} WHERE artist_id = ANY($1::uuid[])`, src);
        }
        await tx.$executeRaw`UPDATE track_credits SET artist_id = ${t}::uuid WHERE artist_id = ANY(${src}::uuid[])`;
        await tx.$executeRaw`UPDATE tracks SET owner_artist_id = ${t}::uuid WHERE owner_artist_id = ANY(${src}::uuid[])`;
        await tx.$executeRaw`UPDATE albums SET owner_artist_id = ${t}::uuid WHERE owner_artist_id = ANY(${src}::uuid[])`;
        await tx.$executeRaw`UPDATE videos SET owner_artist_id = ${t}::uuid WHERE owner_artist_id = ANY(${src}::uuid[])`;
        await tx.$executeRaw`UPDATE ringtones SET artist_id = ${t}::uuid WHERE artist_id = ANY(${src}::uuid[])`;
        await tx.$executeRaw`INSERT INTO artist_follows (user_id, artist_id, created_at) SELECT user_id, ${t}::uuid, created_at FROM artist_follows WHERE artist_id = ANY(${src}::uuid[]) ON CONFLICT DO NOTHING`;
        await tx.$executeRaw`DELETE FROM artist_follows WHERE artist_id = ANY(${src}::uuid[])`;
        await tx.$executeRaw`INSERT INTO artist_members (id, artist_id, user_id, role, created_at, updated_at) SELECT gen_random_uuid(), ${t}::uuid, user_id, role, created_at, now() FROM artist_members WHERE artist_id = ANY(${src}::uuid[]) ON CONFLICT DO NOTHING`;
        await tx.$executeRaw`DELETE FROM artist_members WHERE artist_id = ANY(${src}::uuid[])`;
        await tx.$executeRaw`UPDATE label_artists SET artist_id = ${t}::uuid WHERE artist_id = ANY(${src}::uuid[]) AND status = 'active'
          AND NOT EXISTS (SELECT 1 FROM label_artists x WHERE x.artist_id = ${t}::uuid AND x.label_id = label_artists.label_id AND x.status = 'active')`;
        await tx.$executeRaw`UPDATE label_artists SET status = 'ended', ended_at = now(), ended_reason = 'artist_merged' WHERE artist_id = ANY(${src}::uuid[]) AND status = 'active'`;
        await tx.artist.update({
          where: { id: t },
          data: {
            aliases: [
              ...new Set([
                ...target.aliases,
                ...sources.map((s) => s.name),
                ...sources.flatMap((s) => s.aliases),
              ]),
            ].slice(0, 50),
            followerCount: await tx.artistFollow.count({ where: { artistId: t } }),
          },
        });
        await tx.artist.updateMany({
          where: { id: { in: src } },
          data: { deletedAt: new Date(), status: 'suspended' },
        });
        for (const s of sources) await this.redirectTx(tx, 'artist', s.slug, t);
        return { snapshot: sources.map((s) => ({ id: s.id, name: s.name, slug: s.slug })) };
      },
      { timeout: 30_000 },
    );
    const m = await this.prisma.entityMerge.create({
      data: {
        entityType: body.entityType,
        targetId: t,
        sourceIds: src,
        snapshot: result.snapshot as Prisma.InputJsonValue,
        summary: { sources: src.length },
        actorUserId: user.id,
      },
    });
    await this.prisma.entityChange.create({
      data: {
        entityType: body.entityType,
        entityId: t,
        diff: { merged: { from: src, to: t } },
        actorUserId: user.id,
        source: 'merge',
      },
    });
    await this.jobs.searchIndex({
      op: 'delete',
      entityType: body.entityType,
      entityIds: src,
      reason: 'merge',
    });
    await this.jobs.searchIndex({
      op: 'upsert',
      entityType: body.entityType,
      entityIds: [t],
      reason: 'merge',
    });
    return { mergeId: m.id, targetId: t, sourceIds: src };
  }

  private async redirectTx(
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

  // ------------------------------------------------------------------ ommaviy import

  /**
   * CSV importini tekshirish: majburiy ustunlar, ISRC formati va jonli to'qnashuv, artist, janr, til, sana, tanlangan
   * fayllar. Hech narsa yaratmaydi — hisobot saqlanadi (bulk_import_rows), relizlarni klient fayllari bilan birma-bir
   * `POST /admin/catalog/releases` orqali yaratadi (audio va muqovasiz trek katalogga tushmaydi).
   */
  async importCsv(body: BulkImportRequest, user: AuthUser): Promise<BulkImportReport> {
    const table = parseCsv(body.csv);
    if (!table.length) throw Errors.badRequest('IMPORT_EMPTY', "CSV bo'sh");
    // Admin UI shabloni bilan moslik: track_title → title, release_title → album
    const ALIASES: Record<string, string> = { track_title: 'title', release_title: 'album' };
    const header = table[0]!
      .map((h) => h.trim().toLowerCase())
      .map((h, _i, all) => (ALIASES[h] && !all.includes(ALIASES[h]!) ? ALIASES[h]! : h));
    const missing = ['title', 'artist'].filter((c) => !header.includes(c));
    if (missing.length)
      throw Errors.badRequest('IMPORT_BAD_HEADER', "Majburiy ustunlar yo'q", {
        missing,
        expected: IMPORT_CSV_COLUMNS,
      });
    const dataRows = table.slice(1).filter((r) => r.some((c) => c.trim()));
    if (dataRows.length > 5000)
      throw Errors.badRequest('IMPORT_TOO_LARGE', 'Bir importda 5000 satrgacha');
    const files = body.fileNames && new Set(body.fileNames.map((e) => e.toLowerCase()));
    const genres = new Map(
      (
        await this.prisma.genre.findMany({ select: { id: true, slug: true, nameI18n: true } })
      ).flatMap((g) => [
        [g.slug, g.id] as const,
        ...Object.values((g.nameI18n ?? {}) as Record<string, string>).map(
          (n) => [n.toLowerCase(), g.id] as const,
        ),
      ]),
    );
    const artistNames = [
      ...new Set(dataRows.map((r) => (r[header.indexOf('artist')] ?? '').trim()).filter(Boolean)),
    ];
    const artists = new Map<string, string[]>();
    for (const a of await this.prisma.artist.findMany({
      where: { deletedAt: null, name: { in: artistNames, mode: 'insensitive' } },
      select: { id: true, name: true },
    }))
      artists.set(a.name.toLowerCase(), [...(artists.get(a.name.toLowerCase()) ?? []), a.id]);
    const normIsrc = (v: string) => v.replace(/[\s-]/g, '').toUpperCase();
    const isrcs = dataRows.map((r) => normIsrc(r[header.indexOf('isrc')] ?? '')).filter(Boolean);
    const liveIsrc = new Set(
      (
        await this.prisma.track.findMany({
          where: {
            isrc: { in: isrcs },
            deletedAt: null,
            status: { in: ['published', 'scheduled'] },
          },
          select: { isrc: true },
        })
      ).map((t) => t.isrc!),
    );
    const seenIsrc = new Set<string>();
    const existing = await this.existingReleases(
      dataRows.map((r) => {
        const get = (c: string) => (r[header.indexOf(c)] ?? '').trim();
        const found = artists.get(get('artist').toLowerCase()) ?? [];
        return {
          artistId: found.length === 1 ? found[0]! : null,
          album: get('album'),
          title: get('title'),
        };
      }),
    );

    const job = await this.prisma.bulkImportJob.create({
      data: {
        type: 'tracks',
        status: 'running',
        dryRun: true,
        totalRows: dataRows.length,
        createdById: user.id,
        startedAt: new Date(),
        options: { columns: header },
      },
    });
    const report: BulkImportReport['rows'] = [];
    const seenAudio = new Set<string>();
    for (const [i, cells] of dataRows.entries()) {
      const get = (c: string) =>
        header.includes(c) ? (cells[header.indexOf(c)] ?? '').trim() : '';
      const errors: string[] = [];
      const title = get('title');
      const artistName = get('artist');
      const isrc = normIsrc(get('isrc'));
      if (!title) errors.push("title: bo'sh");
      if (title.length > 255) errors.push('title: juda uzun');
      if (!artistName) errors.push("artist: bo'sh");
      const found = artists.get(artistName.toLowerCase()) ?? [];
      const artistId = found.length === 1 ? found[0]! : null;
      if (artistName && !found.length && !body.allowNewArtists)
        errors.push(`artist: "${artistName}" katalogda topilmadi`);
      if (found.length > 1) errors.push(`artist: "${artistName}" nomli bir nechta artist bor`);
      if (isrc) {
        if (!/^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(isrc))
          errors.push("isrc: format noto'g'ri (CCXXXYYNNNNN)");
        else if (liveIsrc.has(isrc)) errors.push('isrc: jonli trekda band');
        else if (seenIsrc.has(isrc)) errors.push('isrc: faylda takrorlangan');
        seenIsrc.add(isrc);
      }
      const genre = get('genre');
      const genreId = genre ? genres.get(genre.toLowerCase()) : undefined;
      if (!genre) errors.push("genre: bo'sh");
      if (genre && !genreId) errors.push(`genre: "${genre}" topilmadi`);
      const language = get('language').toLowerCase();
      if (!(RELEASE_LANGUAGES as readonly string[]).includes(language))
        errors.push(`language: ${RELEASE_LANGUAGES.join('/')}`);
      const explicitRaw = get('explicit').toLowerCase();
      if (
        explicitRaw &&
        !['true', 'false', '1', '0', 'yes', 'no', 'ha', "yo'q"].includes(explicitRaw)
      )
        errors.push('explicit: true/false');
      const rd = get('release_date');
      if (rd && (!/^\d{4}-\d{2}-\d{2}$/.test(rd) || Number.isNaN(Date.parse(rd))))
        errors.push('release_date: YYYY-MM-DD');
      const audio = get('audio_file').toLowerCase();
      if (!audio) errors.push("audio_file: bo'sh");
      else if (!/\.(wav|flac|mp3)$/.test(audio)) errors.push('audio_file: wav/flac/mp3');
      else if (seenAudio.has(audio)) errors.push('audio_file: faylda takrorlangan');
      if (audio) seenAudio.add(audio);
      for (const c of ['audio_file', 'cover_file']) {
        const f = get(c);
        if (f && files && !files.has(f.toLowerCase())) errors.push(`${c}: "${f}" tanlanmagan`);
      }
      const existingReleaseId = existing[i] ?? null;
      report.push({
        row: i + 2,
        status: existingReleaseId ? 'skipped' : errors.length ? 'failed' : 'pending',
        errors: existingReleaseId ? [] : errors,
        existingReleaseId,
        entityId: null,
        artistId,
        genreId: genreId ?? null,
      });
    }
    await this.prisma.bulkImportRow.createMany({
      data: report.map((r, i) => ({
        jobId: job.id,
        rowNumber: r.row,
        status: r.status,
        errors: r.errors,
        entityType: r.entityId ? 'track' : null,
        entityId: r.entityId,
        input: Object.fromEntries(header.map((h, j) => [h, (dataRows[i]![j] ?? '').slice(0, 500)])),
      })),
    });
    const failed = report.filter((r) => r.status === 'failed').length;
    const skipped = report.filter((r) => r.status === 'skipped').length;
    await this.audit.log({
      actorUserId: user.id,
      action: 'catalog.import',
      entityType: 'bulk_import_job',
      entityId: job.id,
      meta: { dryRun: true, rows: report.length, failed, skipped },
    });
    await this.prisma.bulkImportJob.update({
      where: { id: job.id },
      data: {
        status: 'completed',
        processedRows: report.length,
        successRows: report.length - failed - skipped,
        failedRows: failed,
        finishedAt: new Date(),
      },
    });
    return {
      jobId: job.id,
      dryRun: true,
      status: 'completed',
      totalRows: report.length,
      validRows: report.length - failed - skipped,
      failedRows: failed,
      createdTracks: 0,
      rows: report,
    };
  }

  /**
   * Har qator uchun — katalogda allaqachon bor reliz id'si: artist, reliz nomi va treklar ro'yxati bir xil bo'lsa.
   * Uzilib qolgan importni xuddi shu CSV bilan davom ettirganda nusxa yaratilmasligi uchun.
   */
  private async existingReleases(
    rows: { artistId: string | null; album: string; title: string }[],
  ): Promise<(string | null)[]> {
    const norm = (v: string) => v.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
    const signature = (titles: string[]) => JSON.stringify(titles.map(norm).sort());
    const key = (r: { artistId: string | null; album: string }) => `${r.artistId}|${norm(r.album)}`;
    const groups = new Map<string, string[]>();
    for (const r of rows)
      if (r.artistId && r.album) groups.set(key(r), [...(groups.get(key(r)) ?? []), r.title]);
    if (!groups.size) return rows.map(() => null);
    const artistIds = [...new Set(rows.flatMap((r) => (r.artistId ? [r.artistId] : [])))];
    const albums = await this.prisma.album.findMany({
      where: {
        deletedAt: null,
        status: { notIn: ['draft', 'rejected'] },
        artists: { some: { artistId: { in: artistIds }, role: 'primary' } },
      },
      select: {
        id: true,
        title: true,
        artists: { where: { role: 'primary' }, select: { artistId: true } },
        releaseTracks: {
          where: { track: { deletedAt: null } },
          select: { track: { select: { title: true } } },
        },
      },
    });
    const found = new Map<string, string>();
    for (const a of albums)
      for (const { artistId } of a.artists) {
        const k = key({ artistId, album: a.title });
        const titles = groups.get(k);
        if (titles && signature(titles) === signature(a.releaseTracks.map((t) => t.track.title)))
          found.set(k, a.id);
      }
    return rows.map((r) => (r.artistId && r.album ? (found.get(key(r)) ?? null) : null));
  }

  async importJob(jobId: string, user: AuthUser): Promise<BulkImportReport> {
    const job = await this.prisma.bulkImportJob.findUnique({
      where: { id: jobId },
      include: { rows: { orderBy: { rowNumber: 'asc' }, take: 5000 } },
    });
    if (!job) throw Errors.notFound('Import topilmadi');
    void user;
    return {
      jobId: job.id,
      dryRun: job.dryRun,
      status: job.status,
      totalRows: job.totalRows,
      validRows: job.successRows,
      failedRows: job.failedRows,
      createdTracks: job.rows.filter((r) => r.entityId).length,
      rows: job.rows.map((r) => ({
        row: r.rowNumber,
        status: r.status,
        errors: (r.errors ?? []) as string[],
        entityId: r.entityId,
      })),
    };
  }
}
